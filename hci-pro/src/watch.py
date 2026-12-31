"""MPU-6050 watch input: BLE frames, gesture recording, and gyroscope recognition."""

from __future__ import annotations

import asyncio
import csv
import json
import math
import statistics
import struct
import threading
import time
import uuid
import urllib.error
import urllib.request
from collections import deque
from pathlib import Path

from bleak import BleakClient, BleakScanner

import punch


WATCH_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
WATCH_BOOT_BUTTON = "6e400005-b5a3-f393-e0a9-e50e24dcca9e"
WATCH_TELEMETRY = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"
WATCH_NAME = "ESP32-C3 IMU"
FRAME = struct.Struct("<BBHI6h")
GYRO_SCALE = {0xA1: 131.0, 0xA2: 65.5}
FEATURE_POINTS = 36
MAX_EXAMPLES = 6
MAX_GESTURES = 16
MAX_RAW_FRAMES = 240
WATCH_MODES = ("music", "video", "ppt", "shortcut")
MIN_PEAK_GYRO = 90.0
MIN_ANGULAR_TRAVEL = 45.0
MIN_DIRECTION_CHANGES = 1
MIN_PEAK_ACCEL_CHANGE = 0.6
MIN_CORE_DURATION = 0.35
SEGMENT_QUIET_S = 0.16
FAST_SETTLE_S = 0.06
FAST_SETTLE_SCORE_BONUS = 0.10
FAST_SETTLE_MARGIN = 0.08
RECORD_QUIET_S = 0.30
MIN_ACCEPT_MARGIN = 0.04
PUNCH_IDLE_S = 180.0
PUNCH_SETTLE_S = 2.5      # 打出成绩后再保持 2.5 秒不回手势，避免挥拳的尾巴触发指令
EARLY_CHECK_EVERY = 2
EARLY_MIN_FRAMES = 20
EARLY_MIN_SCORE = 0.50
EARLY_SCORE_BONUS = 0.20
EARLY_MIN_MARGIN = 0.30
EARLY_FEATURE_POINTS = 18
DEFAULT_GESTURES = (
    {"id": "left", "name": "手掌向左滑"},
    {"id": "right", "name": "手掌向右滑"},
    {"id": "up", "name": "手掌向上滑"},
    {"id": "down", "name": "手掌向下滑"},
    {"id": "rotate_cw", "name": "顺时针旋转"},
    {"id": "rotate_ccw", "name": "逆时针旋转"},
)


DIRECTION_GESTURES = {
    "left": ("ArrowLeft", "手掌朝下，向左快拨一下，然后停住。"),
    "right": ("ArrowRight", "手掌朝下，向右快拨一下，然后停住。"),
    "up": ("ArrowUp", "把手掌翻向上，向上撩一下，然后停住。"),
    "down": ("ArrowDown", "把手掌翻向下，向下压一下，然后停住。"),
}


def _new_default_gesture(default: dict) -> dict:
    actions = dict.fromkeys(WATCH_MODES, "none")
    direction = DIRECTION_GESTURES.get(default["id"])
    if direction:
        actions["shortcut"] = "keys:" + direction[0]
    return {**default, "actions": actions, "examples": []}


def _finite_vector(value, size=3) -> bool:
    return (
        isinstance(value, list)
        and len(value) == size
        and all(isinstance(item, (int, float)) and math.isfinite(item) for item in value)
    )


def _number(value, default, low, high) -> float:
    try:
        value = float(value)
    except (TypeError, ValueError):
        value = default
    return max(low, min(high, value))


def _legacy_actions(action: str) -> dict:
    if action.startswith("video_"):
        mode = "video"
    elif action.startswith("ppt_"):
        mode = "ppt"
    elif action.startswith(("app:", "keys:", "cycle")) or action in (
        "next", "prev", "play_pause", "vol_up", "vol_down", "mute"
    ):
        mode = "shortcut" if action.startswith(("app:", "keys:", "cycle")) else "music"
    else:
        return {name: "none" for name in WATCH_MODES}
    return {name: action if name == mode else "none" for name in WATCH_MODES}


def _clean_sensor_frames(raw) -> list[dict]:
    frames = []
    if not isinstance(raw, list):
        return frames
    for frame in raw[-MAX_RAW_FRAMES:]:
        if not isinstance(frame, dict):
            continue
        if not _finite_vector(frame.get("acceleration")) or not _finite_vector(frame.get("gyroscope")):
            continue
        cleaned = {
            "timestamp": _number(frame.get("timestamp"), 0.0, 0.0, 1e12),
            "device_ms": frame.get("device_ms") if isinstance(frame.get("device_ms"), int) else None,
            "sequence": frame.get("sequence") if isinstance(frame.get("sequence"), int) else None,
            "acceleration": [float(value) for value in frame["acceleration"]],
            "gyroscope": [float(value) for value in frame["gyroscope"]],
            "raw_acceleration": (
                [int(value) for value in frame["raw_acceleration"]]
                if _finite_vector(frame.get("raw_acceleration")) else None
            ),
            "raw_gyroscope": (
                [int(value) for value in frame["raw_gyroscope"]]
                if _finite_vector(frame.get("raw_gyroscope")) else None
            ),
        }
        frames.append(cleaned)
    return frames


def _core_frames(frames: list[dict]) -> list[dict]:
    """The motion itself: strip the still lead-in and settle-out at both ends.

    Live segments and recorded samples are padded differently (the segmenter keeps a
    couple of hundred milliseconds of stillness on either side, a cropped sample may
    have none), so cutting by a percentage of the duration made the same gesture look
    different depending on how it was captured. Cutting at the first and last moving
    frame keeps both sides comparable."""
    if len(frames) < 8:
        return frames
    def moving(frame: dict) -> bool:
        return math.sqrt(sum(value * value for value in frame["gyroscope"])) >= 10
    start = 0
    while start < len(frames) - 8 and not moving(frames[start]):
        start += 1
    end = len(frames)
    while end - start > 8 and not moving(frames[end - 1]):
        end -= 1
    core = frames[start:end]
    return core if len(core) >= 8 else frames


def _frame_times(frames: list[dict]) -> list[float]:
    times = [0.0]
    for previous, current in zip(frames, frames[1:]):
        left, right = previous.get("device_ms"), current.get("device_ms")
        if isinstance(left, int) and isinstance(right, int):
            delta = ((right - left) & 0xFFFFFFFF) / 1000
        else:
            delta = current["timestamp"] - previous["timestamp"]
        if not 0 < delta < 0.25:
            delta = 0.02
        times.append(times[-1] + delta)
    return times


def motion_stats(frames: list[dict]) -> dict:
    if len(frames) < 2:
        return {}
    core = _core_frames(frames)
    times = _frame_times(core)
    speeds = [math.sqrt(sum(value * value for value in frame["gyroscope"])) for frame in core]
    travel = 0.0
    for previous_time, current_time, speed in zip(times, times[1:], speeds[1:]):
        travel += speed * max(0.0, current_time - previous_time)
    changes = 0
    for axis in range(3):
        previous = 0
        for frame in core:
            value = frame["gyroscope"][axis]
            if abs(value) < 12:
                continue
            sign = 1 if value > 0 else -1
            if previous and sign != previous:
                changes += 1
            previous = sign
    magnitudes = [math.sqrt(sum(value * value for value in frame["acceleration"])) for frame in core]
    return {
        "duration": round(times[-1] - times[0], 3),
        "peak_gyro": round(max(speeds, default=0.0), 1),
        "mean_gyro": round(sum(speeds) / max(1, len(speeds)), 1),
        "angular_travel": round(travel, 1),
        "direction_changes": changes,
        "peak_accel_change": round(max((abs(value - 1.0) for value in magnitudes), default=0.0), 3),
        "frames": len(core),
    }


def moving_enough(frames: list[dict]) -> tuple[bool, dict]:
    stats = motion_stats(frames)
    if not stats:
        return False, stats
    ok = (
        stats["duration"] >= MIN_CORE_DURATION
        and stats["peak_gyro"] >= MIN_PEAK_GYRO
        and stats["angular_travel"] >= MIN_ANGULAR_TRAVEL
        and stats["direction_changes"] >= MIN_DIRECTION_CHANGES
        and stats["peak_accel_change"] >= MIN_PEAK_ACCEL_CHANGE
    )
    return ok, stats


RING_MOTION_WINDOW_S = 0.45
RING_MOTION_MAX_GAP_S = 0.16


def ring_motion_quality(frames: list[dict], received_at: float) -> bool | None:
    """True for a deliberate wrist motion, None when the stream cannot corroborate it."""
    if len(frames) < 3 or received_at - frames[-1]["received_at"] > RING_MOTION_MAX_GAP_S:
        return None
    span = frames[-1]["received_at"] - frames[0]["received_at"]
    if span < 0.12:
        return None
    times = _frame_times([
        {"timestamp": frame["received_at"], "device_ms": frame["device_ms"]} for frame in frames
    ])
    dt = [right - left for left, right in zip(times, times[1:])]
    if max(dt) > RING_MOTION_MAX_GAP_S or any(
        right["received_at"] - left["received_at"] > RING_MOTION_MAX_GAP_S
        for left, right in zip(frames, frames[1:])
    ):
        return None

    rates = [frame["gyro"] for frame in frames]
    speeds = [math.sqrt(sum(rate * rate for rate in vector)) for vector in rates]
    peak = max(speeds)
    travel = sum((left + right) * step / 2 for left, right, step in zip(speeds, speeds[1:], dt))
    if peak < 55 or travel < 12 or sum(speed >= 35 for speed in speeds) < 2:
        return False

    # Give both halves of a turn credit only when they have sustained angular travel.
    for axis in range(3):
        positive = negative = 0.0
        for left, right, step in zip(rates, rates[1:], dt):
            rate = (left[axis] + right[axis]) / 2
            if rate >= 18:
                positive += rate * step
            elif rate <= -18:
                negative -= rate * step
        if min(positive, negative) >= 3:
            return True

    # A deliberate single flick can also qualify; a steady lift has a much flatter profile.
    return peak >= 120 and peak * times[-1] >= 2.4 * travel


BOOT_PRESS_TYPES = ("short", "double", "hold")


def _clean_boot_actions(raw: dict) -> dict:
    bindings = raw.get("boot_actions")
    if not isinstance(bindings, dict):
        bindings = {"short": raw.get("boot_action")}
    return {
        press: bindings[press] if isinstance(bindings.get(press), str) else ("keys:Fn" if press == "hold" else "none")
        for press in BOOT_PRESS_TYPES
    }


def clean_settings(raw) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    source = raw.get("gestures")
    if not isinstance(source, list):
        source = list(DEFAULT_GESTURES)
        old_slots = raw.get("slots") if isinstance(raw.get("slots"), dict) else {}
        for number, entry in old_slots.items():
            examples = entry.get("examples") if isinstance(entry, dict) else None
            if examples:
                source.append({
                    "id": f"legacy_{number}",
                    "name": f"旧手势 {number}",
                    "action": "none",
                    "examples": examples,
                })
    clean_gestures = []
    seen = set()
    for item in source[:MAX_GESTURES + len(DIRECTION_GESTURES)]:
        if not isinstance(item, dict):
            continue
        gesture_id = item.get("id")
        if not isinstance(gesture_id, str) or not gesture_id.strip():
            gesture_id = uuid.uuid4().hex[:10]
        gesture_id = "".join(ch for ch in gesture_id if ch.isalnum() or ch in "_-")[:32]
        if not gesture_id or gesture_id in seen:
            gesture_id = uuid.uuid4().hex[:10]
        seen.add(gesture_id)
        name = item.get("name")
        name = name.strip()[:20] if isinstance(name, str) and name.strip() else "未命名手势"
        legacy = item.get("action")
        given_actions = item.get("actions") if isinstance(item.get("actions"), dict) else None
        actions = (
            {mode: given_actions.get(mode) if isinstance(given_actions.get(mode), str) else "none"
             for mode in WATCH_MODES}
            if given_actions is not None else _legacy_actions(legacy if isinstance(legacy, str) else "none")
        )
        direction = DIRECTION_GESTURES.get(gesture_id)
        if direction and actions["shortcut"] == "none" and (
            raw.get("schema", 1) < 3 or not given_actions or "shortcut" not in given_actions
        ):
            actions["shortcut"] = "keys:" + direction[0]
        examples = item.get("examples", [])
        kept = []
        for example in examples if isinstance(examples, list) else []:
            features = example.get("features") if isinstance(example, dict) else None
            raw_frames = _clean_sensor_frames(example.get("frames")) if isinstance(example, dict) else []
            if len(raw_frames) >= 8:
                features = gesture_features(raw_frames)
            elif isinstance(features, list):
                features = _resample_features(features)
            if (
                isinstance(features, list)
                and len(features) == FEATURE_POINTS
                and all(_finite_vector(point, 3) for point in features)
            ):
                if any(gesture_score(features, other["features"]) >= 0.999 for other in kept):
                    continue  # 同一段动作被存了多次，只留一条：重复样本占位置又让分数看起来一样
                kept.append({
                    "features": features,
                    "frames": raw_frames,
                    "stats": example.get("stats") if isinstance(example.get("stats"), dict) else {},
                    "recorded_at": example.get("recorded_at", 0),
                })
        clean_gestures.append({"id": gesture_id, "name": name, "actions": actions, "examples": kept[-MAX_EXAMPLES:]})
    threshold = _number(raw.get("threshold"), 0.12, 0.05, 0.92)
    if raw.get("schema", 1) < 2 and abs(threshold - 0.62) < 0.005:
        threshold = 0.12
    if not clean_gestures:
        clean_gestures = [_new_default_gesture(default) for default in DEFAULT_GESTURES]
    else:
        clean_gestures.extend(
            _new_default_gesture(default) for default in DEFAULT_GESTURES
            if default["id"] in DIRECTION_GESTURES and default["id"] not in seen
        )
    guards = raw.get("guards") if isinstance(raw.get("guards"), dict) else {}
    return {
        "name": WATCH_NAME,
        "schema": 3,
        "backend": raw.get("backend") if raw.get("backend") in ("studio", "direct") else "studio",
        "enabled": bool(raw.get("enabled", True)),
        "boot_actions": _clean_boot_actions(raw),
        "mode": raw.get("mode") if raw.get("mode") in WATCH_MODES else "music",
        "threshold": round(max(0.05, min(0.92, threshold)), 2),
        "gestures": clean_gestures,
        "guards": {
            "locked": bool(guards.get("locked", True)),
            "typing": bool(guards.get("typing", True)),
            "typing_quiet_s": _number(guards.get("typing_quiet_s"), 0.5, 0.0, 10.0),
            "pointer": bool(guards.get("pointer", False)),
            "pointer_quiet_s": _number(guards.get("pointer_quiet_s"), 0.5, 0.0, 10.0),
            "looking_away": bool(guards.get("looking_away", False)),
            "looking_down": bool(guards.get("looking_down", False)),
            "airpods_down": bool(guards.get("airpods_down", False)),
            "only_while_playing": bool(guards.get("only_while_playing", False)),
        },
    }


def decode_notification(payload: bytes, timestamp: float | None = None) -> dict | None:
    if len(payload) == FRAME.size and payload[0] in GYRO_SCALE:
        version, status, sequence, sample_ms, *axes = FRAME.unpack(payload)
        failures = status & 0x7F
        if failures:
            return None
        accel_raw, gyro_raw = axes[:3], axes[3:]
        scale = GYRO_SCALE[version]
        return {
            "timestamp": timestamp if timestamp is not None else time.monotonic(),
            "device_ms": sample_ms,
            "sequence": sequence,
            "acceleration": [value / 16384 for value in accel_raw],
            "gyroscope": [value / scale for value in gyro_raw],
            "raw_acceleration": accel_raw,
            "raw_gyroscope": gyro_raw,
        }
    try:
        fields = {}
        for pair in payload.decode("utf-8").strip().split(","):
            key, value = pair.split("=", 1)
            fields[key] = float(value)
        if int(fields.get("ok", 1)) != 1:
            return None
        return {
            "timestamp": timestamp if timestamp is not None else time.monotonic(),
            "device_ms": None,
            "sequence": None,
            "acceleration": [fields["x"], fields["y"], fields["z"]],
            "gyroscope": [fields["gx"], fields["gy"], fields["gz"]],
            "raw_acceleration": None,
            "raw_gyroscope": None,
        }
    except (KeyError, TypeError, ValueError, UnicodeDecodeError):
        return None


def gesture_features(frames: list[dict], samples: int = FEATURE_POINTS) -> list[list[float]]:
    """Gyroscope-only trajectory, resampled to a fixed number of points.

    The accelerometer measures gravity plus vibration, so its first-frame-relative
    values are orientation- and noise-sensitive: on real recordings they cut the gap
    between a gesture and its own samples roughly in half. The gyro (rotation rate) is
    what actually separates left/right/up/down and clockwise/anticlockwise, so features
    are built from it alone."""
    frames = _core_frames(frames)
    if len(frames) < 8:
        return []
    times = _frame_times(frames)
    total = times[-1] - times[0]
    if total <= 0:
        return []
    cursor = 0
    out = []
    for index in range(samples):
        target = total * index / (samples - 1)
        while cursor < len(frames) - 2 and times[cursor + 1] < target:
            cursor += 1
        before, after = frames[cursor], frames[cursor + 1]
        span = max(1e-9, times[cursor + 1] - times[cursor])
        weight = max(0.0, min(1.0, (target - times[cursor]) / span))
        out.append([
            (before["gyroscope"][axis] + (after["gyroscope"][axis] - before["gyroscope"][axis]) * weight) / 130
            for axis in range(3)
        ])
    return out


def _resample_features(features: list[list[float]], samples: int = FEATURE_POINTS) -> list[list[float]]:
    """Stretch an older template (18 points) onto the current point count."""
    if len(features) == samples or len(features) < 2:
        return features
    out = []
    for index in range(samples):
        position = (len(features) - 1) * index / (samples - 1)
        before = int(position)
        after = min(len(features) - 1, before + 1)
        weight = position - before
        out.append([
            left + (right - left) * weight
            for left, right in zip(features[before], features[after])
        ])
    return out


def _gyro_shape(features: list[list[float]]) -> list[list[float]]:
    rms = math.sqrt(sum(x*x + y*y + z*z for x, y, z in features) / len(features))
    scale = math.sqrt(max(0.35, rms))
    return [[x / scale, y / scale, z / scale] for x, y, z in features]


def gesture_score(left: list[list[float]], right: list[list[float]]) -> float:
    if not left or not right:
        return 0.0
    width = len(right)
    band = max(3, width // 5)
    previous = [math.inf] * (width + 1)
    previous[0] = 0.0
    for i, (x, y, z) in enumerate(left, 1):
        current = [math.inf] * (width + 1)
        start = max(1, i - band)
        end = min(width, i + band)
        for j in range(start, end + 1):
            tx, ty, tz = right[j - 1]
            dx, dy, dz = x - tx, y - ty, z - tz
            distance = (dx*dx + dy*dy + dz*dz) / 3
            current[j] = distance + min(previous[j], current[j - 1], previous[j - 1])
        previous = current
    if not math.isfinite(previous[width]):
        return 0.0
    return math.exp(-2.9 * math.sqrt(previous[width] / max(len(left), len(right))))


def gesture_prefix_score(partial: list[list[float]], template: list[list[float]]) -> float:
    """How well a still-growing motion matches the beginning of a template.

    Open-end DTW: the partial sequence must match the template from its start, but may
    stop anywhere inside it, so an unfinished gesture is not stretched over the whole
    template (which would make every prefix look alike)."""
    if not partial or not template:
        return 0.0
    width = len(template)
    previous = [math.inf] * (width + 1)
    previous[0] = 0.0
    for x, y, z in partial:
        current = [math.inf] * (width + 1)
        for j in range(1, width + 1):
            tx, ty, tz = template[j - 1]
            dx, dy, dz = x - tx, y - ty, z - tz
            distance = (dx*dx + dy*dy + dz*dz) / 3
            current[j] = distance + min(previous[j], current[j - 1], previous[j - 1])
        previous = current
    best = min((value for value in previous[1:] if math.isfinite(value)), default=math.inf)
    if not math.isfinite(best):
        return 0.0
    return math.exp(-2.9 * math.sqrt(best / len(partial)))


def _wave(frames: list[dict]) -> list[dict]:
    """Relative-time six-axis series for drawing a waveform in the UI."""
    times = _frame_times(frames)
    return [
        {
            "t": round(t, 3),
            "gyro": [round(value, 1) for value in frame["gyroscope"]],
            "accel": [round(value, 3) for value in frame["acceleration"]],
        }
        for frame, t in zip(frames, times)
    ]


class MotionSegmenter:
    """Split a continuous gyro stream into one deliberate wrist motion."""

    def __init__(self):
        self.before = deque(maxlen=14)
        self.active: list[dict] = []
        self.started = 0.0
        self.last_motion = 0.0
        self.waiting_for_quiet = False

    @staticmethod
    def speed(frame: dict) -> float:
        return math.sqrt(sum(value * value for value in frame["gyroscope"]))

    def push(self, frame: dict, quiet_s: float = SEGMENT_QUIET_S) -> list[dict] | None:
        now = frame["timestamp"]
        speed = self.speed(frame)
        if self.waiting_for_quiet:
            if speed >= 12:
                self.last_motion = now
            elif now - self.last_motion >= quiet_s:
                self.waiting_for_quiet = False
                self.before.append(frame)
            return None
        if not self.active:
            self.before.append(frame)
            if speed >= 28:
                self.active = list(self.before)
                self.started = now
                self.last_motion = now
            return None

        self.active.append(frame)
        if speed >= 12:
            self.last_motion = now
        if now - self.last_motion < quiet_s and now - self.started < 5.0:
            return None
        segment, self.active = self.active, []
        self.before.clear()
        self.before.append(frame)
        if now - self.started < 0.12 or len(segment) < 8:
            return None
        return segment

    def abort(self):
        """Ignore the tail of an early match until the wrist settles."""
        self.waiting_for_quiet = True
        self.active = []
        self.before.clear()

    def reset(self):
        self.before.clear()
        self.active = []
        self.waiting_for_quiet = False


class WatchService:
    def __init__(self, settings: dict, on_trigger, on_save, log=print, on_punch=None, on_boot=None):
        self.settings = clean_settings(settings)
        self.on_trigger = on_trigger
        self.on_boot = on_boot or (lambda _event: None)
        self._boot_alive_at = None
        self.on_save = on_save
        self.on_punch = on_punch or (lambda hit: None)
        self.log = log
        self._enabled = threading.Event()
        self._motion_only = False
        self._stop = threading.Event()
        self._reconnect = threading.Event()
        self._record_lock = threading.Lock()
        self._record_id: str | None = None
        self._record_hint = ""
        self._record_done = threading.Event()
        self._record_result = {"ok": False, "error": "还没有录入"}
        self._thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._lock = threading.RLock()
        self._segmenter = MotionSegmenter()
        self._early_checked = 0
        self._early_templates = {}
        self._shape_templates = {}
        self._settle_checked_at = None
        # 拳击小游戏：armed 时只认拳、不做手势匹配，避免一拳顺带触发指令。
        self._punch = punch.PunchDetector()
        self._punch_armed = False     # 一轮挑战进行中（期间不做手势匹配）
        self._punch_done = False      # 这一轮已经出过拳，不再接受第二拳
        self._punch_hits = 0
        self._punch_at = 0.0
        self._punch_settle_until = 0.0
        self._gyro_bias = [0.0, 0.0, 0.0]
        self._bias_samples: deque[list[float]] = deque(maxlen=50)
        self._frames: deque[dict] = deque(maxlen=600)
        self._rate_started = time.monotonic()
        self._rate_samples = 0
        self._last_frame_at = 0.0
        self._last_error = ""
        self._last_error_at = 0.0
        self._studio_device_ms: int | None = None
        self._studio_clock = time.monotonic()
        self.status = {
            "active": False,
            "connected": False,
            "connecting": False,
            "target": None,
            "name": WATCH_NAME,
            "error": None,
            "sample_hz": 0.0,
            "sensor_hz": 50.0,
            "gyro": None,
            "accel": None,
            "last_event": None,
            "scores": [],
            "margin": None,
            "recording": None,
            "record_hint": "",
            "record_ready": False,
            "punch_armed": False,
            "punch_done": False,
            "punch_hits": 0,
        }

    @property
    def threshold(self) -> float:
        return self.settings["threshold"]

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._thread_main, name="watch-ble", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()
        self._enabled.clear()
        self._dispatch_boot(4)

    def set_enabled(self, enabled: bool, *, motion_only: bool = False):
        enabled = bool(enabled)
        with self._lock:
            if self.status["active"] == enabled and self._motion_only == motion_only:
                return
            self._motion_only = motion_only
            self.status["active"] = enabled
            self._segmenter.reset()
            self._frames.clear()
            self._studio_device_ms = None
            if not enabled:
                self.status.update(connected=False, connecting=False, error=None)
            if not enabled or motion_only:
                self._punch_armed = False
                self._punch_done = False
                self._punch.reset()
                self.status["punch_armed"] = False
                self.status["punch_done"] = False
        if enabled:
            self._enabled.set()
        else:
            self._enabled.clear()
            self._dispatch_boot(4)
            if self.settings.get("backend", "studio") == "studio":
                threading.Thread(target=self._studio_disconnect, name="watch-disconnect", daemon=True).start()
        self._reconnect.set()

    def reconnect(self):
        if self._enabled.is_set():
            self._reconnect.set()

    def set_threshold(self, value) -> float:
        try:
            value = float(value)
        except (TypeError, ValueError):
            value = self.settings["threshold"]
        self.settings["threshold"] = round(max(0.05, min(0.92, value)), 2)
        self.on_save(self.settings)
        return self.settings["threshold"]

    def set_punch_armed(self, on: bool) -> dict:
        """进入 / 退出拳击小游戏。进入后这一段时间里不做手势匹配，只记拳。"""
        with self._lock:
            self._punch_armed = bool(on)
            self._punch_done = False
            self._punch_settle_until = 0.0
            self._punch.reset()
            self._punch_hits = 0
            self._punch_at = time.time()
            self.status["punch_armed"] = self._punch_armed
            self.status["punch_done"] = False
            self.status["punch_hits"] = 0
            self._segmenter.reset()
            self._early_checked = 0
        return {"armed": self._punch_armed}

    def punch_live(self) -> dict:
        with self._lock:
            return {
                "armed": self._punch_armed,
                "done": self._punch_done,
                "hits": self._punch_hits,
                "gyro": list(self.status.get("gyro") or [0.0, 0.0, 0.0]),
                "accel": list(self.status.get("accel") or [0.0, 0.0, 0.0]),
                "connected": bool(self.status.get("connected")),
                "sample_hz": round(float(self.status.get("sample_hz") or 0.0), 1),
                "age": round(time.monotonic() - self._last_frame_at, 2) if self._last_frame_at else None,
            }

    @property
    def punch_armed(self) -> bool:
        return self._punch_armed

    def _gesture(self, gesture_id: str) -> dict | None:
        return next((gesture for gesture in self.settings["gestures"] if gesture["id"] == gesture_id), None)

    def gesture(self, gesture_id: str) -> dict | None:
        with self._lock:
            found = self._gesture(str(gesture_id))
            return dict(found) if found else None

    def set_boot_action(self, press: str, action: str):
        with self._lock:
            self.settings["boot_actions"][press] = action
            self.on_save(self.settings)

    def _dispatch_boot(self, event: int):
        if event != 4 and (not self._enabled.is_set() or self._stop.is_set()):
            return
        if event == 4:
            self._boot_alive_at = None
        elif event == 3 or (event == 5 and self._boot_alive_at is not None):
            self._boot_alive_at = time.monotonic()
        if event == 5:
            return
        try:
            self.on_boot(event)
        except Exception as exc:
            self.log(f"手表 BOOT 键执行失败：{exc}")

    def _expire_boot_hold(self, now: float):
        if self._boot_alive_at is not None and now - self._boot_alive_at >= 0.65:
            self._dispatch_boot(4)

    def set_gesture_enabled(self, enabled: bool) -> bool:
        with self._lock:
            self.settings["enabled"] = bool(enabled)
            self.on_save(self.settings)
            return self.settings["enabled"]

    def set_mode(self, mode: str) -> str:
        with self._lock:
            if mode in WATCH_MODES:
                self.settings["mode"] = mode
                self.on_save(self.settings)
            return self.settings["mode"]

    def add_gesture(self, name: str) -> dict:
        name = str(name).strip()[:20]
        if not name:
            return {"ok": False, "error": "手势名称不能为空"}
        with self._lock:
            if len(self.settings["gestures"]) >= MAX_GESTURES:
                return {"ok": False, "error": f"最多 {MAX_GESTURES} 个手表手势"}
            gesture = {
                "id": f"custom_{uuid.uuid4().hex[:8]}",
                "name": name,
                "actions": {mode: "none" for mode in WATCH_MODES},
                "examples": [],
            }
            self.settings["gestures"].append(gesture)
            self.on_save(self.settings)
            return {"ok": True, "gesture": dict(gesture)}

    def update_gesture(self, gesture_id: str, changes: dict) -> dict:
        with self._lock:
            gesture = self._gesture(str(gesture_id))
            if gesture is None:
                return {"ok": False, "error": "手势不存在"}
            if "name" in changes:
                name = str(changes.get("name", "")).strip()[:20]
                if not name:
                    return {"ok": False, "error": "手势名称不能为空"}
                gesture["name"] = name
            if isinstance(changes.get("actions"), dict):
                for mode in WATCH_MODES:
                    action = changes["actions"].get(mode)
                    if isinstance(action, str):
                        gesture["actions"][mode] = action
            self.on_save(self.settings)
            return {"ok": True, "gesture": dict(gesture)}

    def delete_gesture(self, gesture_id: str) -> dict:
        if gesture_id in DIRECTION_GESTURES:
            return {"ok": False, "error": "方向手势为内置手势，可以清除样本并重新录入"}
        with self._lock:
            before = len(self.settings["gestures"])
            self.settings["gestures"] = [
                gesture for gesture in self.settings["gestures"] if gesture["id"] != str(gesture_id)
            ]
            if len(self.settings["gestures"]) == before:
                return {"ok": False, "error": "手势不存在"}
            self.on_save(self.settings)
            return {"ok": True}

    def reset_gestures(self) -> dict:
        with self._lock:
            existing = {gesture["id"]: gesture for gesture in self.settings["gestures"]}
            for default in DEFAULT_GESTURES:
                if default["id"] in existing or len(existing) < MAX_GESTURES:
                    existing.setdefault(default["id"], _new_default_gesture(default))
            order = [gesture["id"] for gesture in DEFAULT_GESTURES]
            ordered = [existing[gesture_id] for gesture_id in order if gesture_id in existing]
            ordered.extend(gesture for gesture_id, gesture in existing.items() if gesture_id not in order)
            self.settings["gestures"] = ordered
            self.on_save(self.settings)
            return {"ok": True}

    def record(self, gesture_id: str, timeout: float = 18.0) -> dict:
        with self._lock:
            if self._motion_only or not self._enabled.is_set() or not self.status["connected"]:
                return {"ok": False, "error": "先连接 MPU-6050 手表"}
            if self._gesture(str(gesture_id)) is None:
                return {"ok": False, "error": "手势不存在"}
            if self._record_id is not None:
                return {"ok": False, "error": "正在录入另一个手势"}
            self._record_id = str(gesture_id)
            self._record_hint = "现在做一次动作，做完停一下"
            self.status["record_ready"] = True
            self._record_done.clear()
            self._record_result = {"ok": False, "error": "没有识别到动作"}
            self.status["recording"] = str(gesture_id)
            self.status["record_hint"] = self._record_hint
            self._segmenter.reset()
        if not self._record_done.wait(timeout):
            with self._lock:
                self._record_id = None
                self.status["record_hint"] = ""
                self.status["record_ready"] = False
                self.status["recording"] = None
            return {"ok": False, "error": "等待超时。做一次干脆的动作，然后停一下"}
        with self._lock:
            self.status["recording"] = None
            self.status["record_hint"] = ""
            self.status["record_ready"] = False
            return dict(self._record_result)

    def sample_wave(self, gesture_id: str, index: int = -1) -> dict:
        with self._lock:
            gesture = self._gesture(str(gesture_id))
            examples = gesture["examples"] if gesture else []
            if not examples:
                return {"ok": False, "error": "这个手势还没有样本"}
            if not -len(examples) <= index < len(examples):
                return {"ok": False, "error": "样本不存在"}
            real_index = index if index >= 0 else len(examples) + index
            if index < 0:
                # 旧版样本只存了特征、没有原始帧，画不出波形：往前找最近一条有帧的
                real_index = next((
                    number for number in range(len(examples) - 1, -1, -1)
                    if len(examples[number].get("frames") or []) >= 8
                ), -1)
                if real_index < 0:
                    return {"ok": False, "error": "这个手势的样本是旧版录入的，没有保存波形，重新录一次就能看到"}
            example = examples[real_index]
            return {
                "ok": True,
                "id": gesture_id,
                "name": gesture["name"],
                "index": real_index,
                "total": len(examples),
                "frames": len(example.get("frames", [])),
                "stats": example.get("stats", {}),
                "wave": _wave(example.get("frames", [])),
            }

    def trim_watch_sample(self, gesture_id: str, index: int, start: int, end: int) -> dict:
        """Keep only frames[start:end] of a recorded sample and rebuild its features."""
        try:
            index, start, end = int(index), int(start), int(end)
        except (TypeError, ValueError):
            return {"ok": False, "error": "截取参数无效"}
        with self._lock:
            gesture = self._gesture(str(gesture_id))
            examples = gesture["examples"] if gesture else []
            if not 0 <= index < len(examples):
                return {"ok": False, "error": "样本不存在"}
            if start < 0 or end <= start or end > len(examples[index].get("frames", [])):
                return {"ok": False, "error": "截取范围无效"}
            example = examples[index]
            trimmed = _clean_sensor_frames(example["frames"][start:end])
            if len(trimmed) < 8:
                return {"ok": False, "error": "截取太短，至少保留 8 帧数据"}
            features = gesture_features(trimmed)
            if not features:
                return {"ok": False, "error": "截取后无法提取特征"}
            enough, stats = moving_enough(trimmed)
            examples[index] = {
                "features": features,
                "frames": trimmed,
                "stats": stats if enough else example.get("stats", {}),
                "recorded_at": example.get("recorded_at", 0),
            }
            self.on_save(self.settings)
            return {
                "ok": True,
                "examples": len(examples),
                "frames": len(trimmed),
                "stats": stats,
                "quality_ok": enough,
                "wave": _wave(trimmed),
            }

    def clear(self, gesture_id: str) -> dict:
        with self._lock:
            gesture = self._gesture(str(gesture_id))
            if gesture is None:
                return {"ok": False, "error": "手势不存在"}
            gesture["examples"] = []
            self.on_save(self.settings)
            self.status["last_event"] = {
                "t": time.time(),
                "stage": "record",
                "text": f"已清除“{gesture['name']}”的样本",
            }
        return {"ok": True}

    def snapshot(self) -> dict:
        with self._lock:
            return {
                **self.status,
                "enabled": self.settings["enabled"],
                "mode": self.settings["mode"],
                "threshold": self.threshold,
                "boot_actions": dict(self.settings["boot_actions"]),
                "guards": dict(self.settings["guards"]),
                "gestures": [
                    {
                        "id": gesture["id"],
                        "name": gesture["name"],
                        "actions": dict(gesture["actions"]),
                        "examples": len(gesture["examples"]),
                        "guide": DIRECTION_GESTURES[gesture["id"]][1] if gesture["id"] in DIRECTION_GESTURES else "",
                        "raw_frames": sum(len(example.get("frames", [])) for example in gesture["examples"]),
                    }
                    for gesture in self.settings["gestures"]
                ],
            }

    def ring_motion_verdict(self, received_at: float) -> bool | None:
        with self._lock:
            if not self._motion_only or not self.status["connected"]:
                return None
            recent = []
            for frame in reversed(self._frames):
                age = received_at - frame["received_at"]
                if age > RING_MOTION_WINDOW_S:
                    break
                if age < 0:
                    continue
                if recent and frame["device_ms"] is not None and frame["device_ms"] == recent[-1]["device_ms"]:
                    recent[-1] = frame
                else:
                    recent.append(frame)
        return ring_motion_quality(list(reversed(recent)), received_at)

    def frames_since(self, since: float) -> dict:
        with self._lock:
            latest = self._frames[-1]["t"] if self._frames else 0.0
            frames = [] if since <= 0 else [dict(frame) for frame in self._frames if frame["t"] > since]
            return {"frames": frames, "cursor": latest, "connected": self.status["connected"]}

    def _thread_main(self):
        self._loop = asyncio.new_event_loop()
        asyncio.set_event_loop(self._loop)
        try:
            self._loop.run_until_complete(self._ble_main())
        finally:
            self._loop.close()
            self._loop = None

    async def _ble_main(self):
        if self.settings.get("backend", "studio") == "studio":
            await self._studio_main()
        else:
            await self._direct_ble_main()

    @staticmethod
    def _studio_request(path: str, payload: dict | None = None, timeout: float = 1.5):
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        request = urllib.request.Request(
            "http://127.0.0.1:8777" + path,
            data=data,
            headers={"Content-Type": "application/json"} if data else {},
        )
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))

    def _studio_disconnect(self):
        try:
            self._studio_request("/api/disconnect", {}, timeout=1.0)
        except (OSError, ValueError, urllib.error.URLError):
            pass

    async def _studio_main(self):
        last_state_timestamp = None
        last_boot_count = None
        last_connect_at = 0.0
        last_rx = 0.0
        while not self._stop.is_set():
            if not self._enabled.is_set():
                last_boot_count = None
                await asyncio.sleep(0.12)
                continue
            try:
                poll_started = time.monotonic()
                state = await asyncio.to_thread(self._studio_request, "/api/state", None, 1.0)
                now_mono = time.monotonic()
                connected = bool(state.get("connected"))
                if connected:
                    last_rx = now_mono
                    events = state.get("bootEvents") or []
                    latest = events[-1][0] if events else 0
                    self._expire_boot_hold(now_mono)
                    if last_boot_count is not None and latest >= last_boot_count:
                        for sequence, event_at, event in events:
                            if sequence > last_boot_count and 0 <= now_mono - event_at < 0.5:
                                self._dispatch_boot(event)
                    last_boot_count = latest
                    if state.get("timestamp") != last_state_timestamp and state.get("sensorOk", True):
                        last_state_timestamp = state.get("timestamp")
                        device_ms = state.get("deviceSampleMs")
                        if isinstance(device_ms, int):
                            if isinstance(self._studio_device_ms, int):
                                delta = ((device_ms - self._studio_device_ms) & 0xFFFFFFFF) / 1000
                                self._studio_clock += delta if 0 < delta < 0.25 else 0.02
                            self._studio_device_ms = device_ms
                        else:
                            self._studio_clock += 0.02
                        frame = {
                            "timestamp": self._studio_clock,
                            "device_ms": device_ms,
                            "sequence": None,
                            "acceleration": state.get("accel") or [0, 0, 1],
                            "gyroscope": state.get("gyro") or [0, 0, 0],
                            "raw_acceleration": state.get("raw"),
                            "raw_gyroscope": state.get("gyroRaw"),
                        }
                        self._on_sample(frame)
                    with self._lock:
                        self.status.update(
                            connected=True,
                            connecting=False,
                            target=state.get("target") or "IMU Studio",
                            error=None,
                            sample_hz=float(state.get("sampleRate") or 0),
                        )
                else:
                    last_boot_count = None
                    self._dispatch_boot(4)
                    with self._lock:
                        self.status.update(
                            connected=False,
                            connecting=bool(state.get("connecting")),
                            target=state.get("target"),
                            error=state.get("error"),
                        )
                    if not state.get("connecting") and time.time() - last_connect_at > 2.0:
                        last_connect_at = time.time()
                        await asyncio.to_thread(
                            self._studio_request,
                            "/api/connect",
                            {"mode": "ble", "name": WATCH_NAME},
                            2.0,
                        )
                if connected and last_rx and time.monotonic() - last_rx > 2.5:
                    with self._lock:
                        self.status.update(connected=False, connecting=True, error="IMU Studio 数据流已中断")
                await asyncio.sleep(max(0.0, 0.02 - (time.monotonic() - poll_started)))
            except (OSError, ValueError, KeyError, TypeError, urllib.error.URLError) as exc:
                last_boot_count = None
                self._dispatch_boot(4)
                message = f"IMU Studio 服务不可用：{exc}"
                with self._lock:
                    self.status.update(connected=False, connecting=False, error=message)
                now = time.time()
                if message != self._last_error or now - self._last_error_at > 10:
                    self.log(message)
                    self._last_error = message
                    self._last_error_at = now
                await asyncio.sleep(0.8)

    async def _direct_ble_main(self):
        while not self._stop.is_set():
            if not self._enabled.is_set():
                await asyncio.sleep(0.12)
                continue
            self._reconnect.clear()
            with self._lock:
                self.status.update(connecting=True, connected=False, error=None)

            def matches(device, advertisement):
                return (
                    WATCH_NAME in (advertisement.local_name, device.name)
                    or (advertisement.service_uuids and WATCH_SERVICE in advertisement.service_uuids)
                )

            try:
                device = await BleakScanner.find_device_by_filter(matches, timeout=5.0)
                if device is None:
                    raise RuntimeError("没有发现 ESP32-C3 IMU，请确认手表已通电")
                if not self._enabled.is_set():
                    continue
                with self._lock:
                    self.status.update(target=getattr(device, "address", None) or WATCH_NAME, connecting=True)

                def notification(_characteristic, data):
                    frame = decode_notification(bytes(data))
                    if frame is not None:
                        self._on_sample(frame)

                async with BleakClient(device, timeout=8.0) as client:
                    await client.start_notify(WATCH_TELEMETRY, notification)
                    if client.services.get_characteristic(WATCH_BOOT_BUTTON):
                        def boot_button(_, data):
                            if len(data) == 1 and 1 <= data[0] <= 5:
                                self._dispatch_boot(data[0])

                        try:
                            await client.start_notify(WATCH_BOOT_BUTTON, boot_button)
                        except Exception as exc:
                            self.log(f"手表 BOOT 键订阅失败：{exc}")
                    with self._lock:
                        self.status.update(connected=True, connecting=False, error=None)
                    self._last_frame_at = time.monotonic()
                    self._last_error = ""
                    self.log("MPU-6050 手表已连接")
                    while (
                        not self._stop.is_set()
                        and self._enabled.is_set()
                        and not self._reconnect.is_set()
                        and client.is_connected
                    ):
                        self._expire_boot_hold(time.monotonic())
                        if time.monotonic() - self._last_frame_at > 2.5:
                            raise RuntimeError("手表已连接，但没有收到六轴数据")
                        await asyncio.sleep(0.15)
            except Exception as exc:
                if self._stop.is_set() or not self._enabled.is_set():
                    continue
                with self._lock:
                    self.status.update(connected=False, connecting=True, error=str(exc))
                message = str(exc)
                now = time.time()
                if message != self._last_error or now - self._last_error_at > 10:
                    self.log(f"MPU-6050 连接失败：{message}")
                    self._last_error = message
                    self._last_error_at = now
                await asyncio.sleep(0.8)
            finally:
                self._dispatch_boot(4)
                with self._lock:
                    if not self._enabled.is_set() or self._stop.is_set():
                        self.status.update(connected=False, connecting=False)

    def _on_sample(self, frame: dict):
        now = frame["timestamp"]
        self._last_frame_at = time.monotonic()
        raw_gyro = frame["gyroscope"]
        speed = math.sqrt(sum(value * value for value in raw_gyro))
        if speed < 4:
            self._bias_samples.append(raw_gyro)
            if len(self._bias_samples) >= 12:
                self._gyro_bias = [
                    statistics.median(sample[axis] for sample in self._bias_samples)
                    for axis in range(3)
                ]
        corrected = {
            **frame,
            "gyroscope": [
                raw_gyro[axis] - self._gyro_bias[axis]
                for axis in range(3)
            ],
        }
        self._rate_samples += 1
        if now - self._rate_started >= 1.0:
            hz = self._rate_samples / (now - self._rate_started)
            self._rate_started = now
            self._rate_samples = 0
        else:
            hz = self.status["sample_hz"]
        with self._lock:
            self.status.update(
                gyro=[round(value, 2) for value in corrected["gyroscope"]],
                accel=[round(value, 3) for value in frame["acceleration"]],
                sample_hz=hz,
            )
            self._frames.append({
                "t": now,
                "received_at": self._last_frame_at,
                "device_ms": frame.get("device_ms"),
                "accel": list(frame["acceleration"]),
                "gyro": list(corrected["gyroscope"]),
            })
        if self._motion_only:
            return
        if self._punch_armed:
            # 整轮期间都不做手势匹配：这一拳不该顺带切歌或打开别的软件。
            if self._punch_done:
                # 一轮只有一拳：成绩出来后再保持一会儿，等挥拳的尾巴过去就自动退出。
                if time.time() >= self._punch_settle_until:
                    self.set_punch_armed(False)
                return
            hit = self._punch.push(corrected)
            if hit is not None:
                with self._lock:
                    self._punch_hits += 1
                    self._punch_at = time.time()
                    self._punch_done = True
                    self._punch_settle_until = time.time() + PUNCH_SETTLE_S
                    self.status["punch_hits"] = self._punch_hits
                    self.status["punch_done"] = True
                self._punch.reset()
                try:
                    self.on_punch(hit)
                except Exception as error:  # 记成绩出错也不能打断采集
                    self.log(f"拳击成绩保存失败：{error}")
            elif self._punch_at and time.time() - self._punch_at > PUNCH_IDLE_S:
                self.set_punch_armed(False)
                with self._lock:
                    self.status["last_event"] = {
                        "t": time.time(),
                        "stage": "punch",
                        "text": "拳击挑战闲置 3 分钟，已自动退出",
                        "scores": [],
                    }
            return
        quiet_s = RECORD_QUIET_S if self._record_id is not None else SEGMENT_QUIET_S
        segment = self._segmenter.push(corrected, quiet_s)
        if segment:
            self._settle_checked_at = None
            self._on_segment(segment)
        elif self._segmenter.active and MotionSegmenter.speed(corrected) < 12:
            self._fast_settle_check(now)
        else:
            self._settle_checked_at = None
            self._early_check()

    def _fast_settle_check(self, now: float):
        last_motion = self._segmenter.last_motion
        if self._record_id is not None or not self.settings["enabled"]:
            return
        if self._settle_checked_at == last_motion or now - last_motion < FAST_SETTLE_S:
            return
        self._settle_checked_at = last_motion
        active = self._segmenter.active
        enough, _ = moving_enough(active)
        if not enough:
            return
        features = gesture_features(active)
        if not features:
            return
        ranked = self._score_gestures(features)
        if not ranked:
            return
        best_score = ranked[0][2]
        margin = best_score - (ranked[1][2] if len(ranked) > 1 else 0.0)
        if best_score >= self.threshold + FAST_SETTLE_SCORE_BONUS and margin >= FAST_SETTLE_MARGIN:
            self._segmenter.abort()
            self._early_checked = 0
            self._publish_scores(ranked, margin)
            self._fire_trigger(ranked, margin)

    def _early_check(self):
        """Streaming early trigger: fire as soon as the growing motion already matches
        one gesture far better than the rest, instead of waiting for the motion to end."""
        active = self._segmenter.active
        if not active:
            self._early_checked = 0
            return
        if self._record_id is not None or not self.settings["enabled"]:
            return
        if len(active) < EARLY_MIN_FRAMES or len(active) - self._early_checked < EARLY_CHECK_EVERY:
            return
        self._early_checked = len(active)
        enough, _ = moving_enough(active)
        if not enough:
            return
        features = gesture_features(active, samples=EARLY_FEATURE_POINTS)
        if not features:
            return
        ranked = self._score_gestures(features, partial=True, samples=EARLY_FEATURE_POINTS)
        if not ranked:
            return
        best_score = ranked[0][2]
        second_score = ranked[1][2] if len(ranked) > 1 else 0.0
        margin = best_score - second_score
        # 前缀只覆盖动作开头，所以要求比收尾后更硬的绝对分数和更大的领先差距，
        # 达不到就等动作收尾再判，不会被半截动作骗过去。
        if best_score >= max(self.threshold + EARLY_SCORE_BONUS, EARLY_MIN_SCORE) and margin >= EARLY_MIN_MARGIN:
            self._segmenter.abort()
            self._early_checked = 0
            self._publish_scores(ranked, margin)
            self._fire_trigger(ranked, margin)
            self.log(f"手表手势“{ranked[0][1]}”在动作进行中提前触发")

    def _score_gestures(
        self, features: list[list[float]], partial: bool = False, samples: int = FEATURE_POINTS
    ) -> list[tuple[str, str, float]]:
        """DTW scores for every trained gesture, best first.

        `partial` scores a still-growing motion against the beginning of each template,
        which is what makes triggering possible before the motion has finished. That check
        uses fewer points than final scoring: the DTW cost is what matters
        inside the 50 Hz sampling thread, not the feature extraction."""
        score = gesture_prefix_score if partial else gesture_score
        scores = []
        templates = {}
        shape = None if partial else _gyro_shape(features)
        for gesture in [g for g in self.settings["gestures"] if g["examples"]]:
            example_scores = []
            for example in gesture["examples"]:
                template = example["features"]
                if partial and len(example["frames"]) >= 8:
                    key = id(example)
                    cached = self._early_templates.get(key)
                    if cached is None or cached[0] is not example:
                        cached = example, gesture_features(example["frames"], samples=samples)
                    templates[key] = cached
                    template = cached[1]
                similarity = score(features, template)
                if shape is not None:
                    key = id(example)
                    cached = self._shape_templates.get(key)
                    if cached is None or cached[0] is not example:
                        cached = example, _gyro_shape(template)
                    templates[key] = cached
                    similarity = 0.75 * similarity + 0.25 * score(shape, cached[1])
                example_scores.append(similarity)
            example_scores.sort(reverse=True)
            best = example_scores[0]
            if not partial and len(example_scores) > 1:
                best = 0.8 * best + 0.2 * example_scores[1]
            scores.append((gesture["id"], gesture["name"], best))
        if partial:
            self._early_templates = templates
        else:
            self._shape_templates = templates
        scores.sort(key=lambda item: item[2], reverse=True)
        return scores

    def _publish_scores(self, ranked: list[tuple[str, str, float]], margin: float):
        with self._lock:
            self.status["scores"] = [
                {"id": gesture_id, "name": name, "score": round(score, 4)}
                for gesture_id, name, score in ranked
            ]
            self.status["margin"] = round(margin, 4)

    def _fire_trigger(self, ranked: list[tuple[str, str, float]], margin: float):
        best, best_name, best_score = ranked[0]
        try:
            delivered = self.on_trigger(best, best_score, margin)
        except Exception as exc:
            self.log(f"手表动作执行异常：{exc}")
            stage, text = "failed", f"执行“{best_name}”时出错：{exc}"
        else:
            if delivered is False:
                stage, text = "blocked", f"“{best_name}”已匹配，动作未执行。详情见活动日志"
            else:
                stage, text = "recognized", f"“{best_name}”已识别并执行"
        with self._lock:
            self.status["last_event"] = {
                "t": time.time(),
                "stage": stage,
                "text": text,
                "scores": self.status["scores"],
                "margin": round(margin, 4),
            }
        self._write_diagnostic(best_score, margin, True, best)

    def _on_segment(self, segment: list[dict]):
        features = gesture_features(segment)
        if not features:
            return
        enough, stats = moving_enough(segment)
        with self._lock:
            gesture_id = self._record_id
        if not enough:
            message = "这次动作太像普通移动：需要更明确的往返、转向和加速度变化"
            if gesture_id is not None:
                with self._lock:
                    self._record_id = None
                    self._record_hint = ""
                    self.status["record_ready"] = False
                    self._record_result = {"ok": False, "error": message, "stats": stats}
                    self.status["last_event"] = {
                        "t": time.time(),
                        "stage": "unknown",
                        "text": message,
                        "scores": [],
                    }
                self._record_done.set()
            else:
                with self._lock:
                    self.status["last_event"] = {
                        "t": time.time(),
                        "stage": "blocked",
                        "text": "普通移动已忽略：运动质量不足",
                        "scores": [],
                    }
            return
        if gesture_id is not None:
            gesture = self._gesture(gesture_id)
            if gesture is None:
                with self._lock:
                    self._record_id = None
                    self._record_hint = ""
                    self.status["record_ready"] = False
                    self.status["record_hint"] = ""
                    self._record_result = {"ok": False, "error": "手势已被删除"}
                self._record_done.set()
                return
            examples = gesture["examples"]
            raw_frames = _clean_sensor_frames(segment)
            duplicate = next((
                example for example in examples
                if gesture_score(features, gesture_features(example["frames"]) if len(example.get("frames", [])) >= 8
                                 else example["features"]) >= 0.999
            ), None)
            if duplicate is not None:
                with self._lock:
                    self._record_id = None
                    self._record_hint = ""
                    self.status["record_ready"] = False
                    self._record_result = {
                        "ok": True,
                        "duplicate": True,
                        "id": gesture_id,
                        "name": gesture["name"],
                        "examples": len(examples),
                        "stats": stats,
                    }
                    self.status["last_event"] = {
                        "t": time.time(),
                        "stage": "record",
                        "text": f"“{gesture['name']}”这次和已有样本几乎完全一样，没有重复保存",
                        "scores": [],
                    }
                self._record_done.set()
                return
            examples.append({"features": features, "frames": raw_frames, "stats": stats, "recorded_at": time.time()})
            gesture["examples"] = examples[-MAX_EXAMPLES:]
            self.on_save(self.settings)
            self._write_recording(gesture, raw_frames, time.time())
            with self._lock:
                self._record_id = None
                self._record_hint = ""
                self.status["record_ready"] = False
                self._record_result = {
                    "ok": True,
                    "id": gesture_id,
                    "name": gesture["name"],
                    "examples": len(examples[-MAX_EXAMPLES:]),
                    "example_index": len(examples[-MAX_EXAMPLES:]) - 1,
                    "frames": len(raw_frames),
                    "stats": stats,
                    "wave": _wave(raw_frames),
                }
                self.status["last_event"] = {
                    "t": time.time(),
                    "stage": "record",
                    "text": f"已录入“{gesture['name']}”（{len(examples[-MAX_EXAMPLES:])} 个样本 · 峰值 {stats['peak_gyro']:.0f}°/s · {stats['direction_changes']} 次转向）",
                    "scores": [],
                }
            self._record_done.set()
            self.log(f"手表手势“{gesture['name']}”已录入，共 {len(examples[-MAX_EXAMPLES:])} 个样本")
            return

        ranked = self._score_gestures(features)
        best_score = ranked[0][2] if ranked else 0.0
        second_score = ranked[1][2] if len(ranked) > 1 else 0.0
        margin = best_score - second_score
        self._publish_scores(ranked, margin)
        if not ranked:
            with self._lock:
                self.status["last_event"] = {
                    "t": time.time(),
                    "stage": "unknown",
                    "text": "检测到动作，但还没有录入手表手势",
                    "scores": self.status["scores"],
                }
            return
        accepted = best_score >= self.threshold and margin >= MIN_ACCEPT_MARGIN
        if accepted:
            self._fire_trigger(ranked, margin)
            return
        with self._lock:
            self.status["last_event"] = {
                "t": time.time(),
                "stage": "unknown",
                "text": "动作分数不够或两个手势太接近",
                "scores": self.status["scores"],
                "margin": round(margin, 4),
            }
        self._write_diagnostic(best_score, margin, False, ranked[0][0])

    @staticmethod
    def _write_diagnostic(score: float, margin: float, accepted: bool, gesture_id: str):
        path = Path.home() / "Library" / "Logs" / "HCI Pro" / "watch_gestures.csv"
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            exists = path.exists()
            with path.open("a", newline="") as handle:
                writer = csv.writer(handle)
                if not exists:
                    writer.writerow(("time", "best_score", "margin", "accepted", "gesture"))
                writer.writerow((time.time(), f"{score:.4f}", f"{margin:.4f}", int(accepted), gesture_id))
        except OSError:
            pass

    @staticmethod
    def _write_recording(gesture: dict, frames: list[dict], recorded_at: float):
        path = Path.home() / "Library" / "Logs" / "HCI Pro" / "watch_recordings.jsonl"
        record = {
            "recorded_at": recorded_at,
            "gesture_id": gesture["id"],
            "gesture_name": gesture["name"],
            "actions": dict(gesture["actions"]),
            "frame_count": len(frames),
            "frames": frames,
        }
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
        except OSError:
            pass
