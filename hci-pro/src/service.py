"""Background input and health service for the ring and MPU-6050 watch."""
import airpods
import asyncio
import datetime as dt
import math
import random
import subprocess
import threading
import time
from collections import deque
from pathlib import Path

import hid
import Quartz
from AppKit import NSEvent
from bleak import BleakClient

import ring
import audio
import coin
import health
import hotkey
import posture
import presence
import punch
import airpointlink
import sidelink
import shortcuts
import watch
from engine import (HAND_BUSY_S, KEY_ACTIONS, MEDIA_ACTIONS, MODES, STATES, TARGET_APPS, GestureConfig, GestureEngine,
                    StormGuard, auto_mode_for, describe, valid_action)
from store import Store, load_settings, save_settings

# pyobjc resolves names lazily and not thread-safely; touch every one used here at import.
_ = (Quartz.CGDisplayIsAsleep, Quartz.CGEventPost, Quartz.CGEventSourceSecondsSinceLastEventType, Quartz.CGMainDisplayID, Quartz.CGSessionCopyCurrentDictionary, Quartz.kCGEventFlagsChanged, Quartz.kCGEventKeyDown, Quartz.kCGEventLeftMouseDown, Quartz.kCGEventLeftMouseDragged, Quartz.kCGEventMouseMoved, Quartz.kCGEventRightMouseDown, Quartz.kCGEventRightMouseDragged, Quartz.kCGEventScrollWheel, Quartz.kCGEventSourceStateHIDSystemState, Quartz.kCGHIDEventTap)

TOUCH_DOWN = 0x07  # flags byte of the canned swipe: 0x00 hover, 0x07 touching, 0x02 lifted
KEEPALIVE_S = 5
LAMP_MODES = {"off": "关闭", "pulse": "规律闪烁", "steady": "工厂模式", "green": "绿灯闪烁", "red": "红灯闪烁",
              "mixed": "红绿交替闪烁"}
PULSE_RENEW_S = 60  # how long the ring keeps pulsing by itself isn't known (2 min at least): ask again
LAMP_GREEN_S = 60  # the longest a heart-rate measurement runs
LAMP_RUN_MAX_S = 70
CHARGE_RATE_WINDOW_S = 15 * 60  # the charging speed used for "full in about N min"
WRITE_TIMEOUT_S = 8
STEP_TIMEOUT_S = 15  # connect / subscribe / read / disconnect: CoreBluetooth can stall forever on a weak link
SILENCE_S = 30  # the ring answers every 5s keepalive; this long without a packet means the link is dead
HOTKEY_REFIRE_S = 0.5
AUTO_MEASURE_QUIET_S = 10 * 60  # scheduled measurements wait this long after the last gesture
ARM_DELAY_S = 2.0  # the ring emits a stray swipe right after (re)connecting
SYNC_EVERY_S = 15 * 60
BATTERY_EVERY_S = 10 * 60
MAX_HISTORY_DAYS = 14
FETCH_STALL_S = 4
MEASURE_TIMEOUT_S = 90
HR_MEASURE_TIMEOUT_S = 75  # the ring is asked for 60s; it usually reports and stops much sooner
DEFAULT_SPO2_AUTO_MIN = 60
BURSTS_CSV = Path.home() / "Library" / "Logs" / "HCI Pro" / "bursts.csv"
RSSI_CSV = BURSTS_CSV.with_name("rssi.csv")
BURSTS_CSV_MAX = 1_000_000  # ~16k bursts; then rotated to bursts.old.csv
MUSIC_POLL_S = 5
AUTO_MODE_POLL_S = 1.0
OWN_BUNDLE = "local.jack.bsring2"
LAB_KEEPALIVE_S = 5
UNCLEAR_REASONS = {"ambiguous": "手的姿态在两个姿态之间，分不清", "moving": "手还在动，读不准姿态"}
BURST_FIELDS = "time,epoch,gap_s,keyboard_idle_s,pointer_idle_s,locked,mode,outcome,front_app,probe,pitch,g,posture,action,ok"
EVENT_TEXT = {"probing": "正在识别", "recognized": "已识别", "blocked": "被拦截", "done": "已执行", "failed": "执行失败"}
PREFER_POSE_S = 10.0  # a posture recognised this recently is sticky (posture.decide)
POSTURE_PROBE_S = 1.5  # longest wait for the first reading after opening test mode (usually ~0.6s)
# Volume knob mode: entered by a gesture, left by the next gesture made with the wrist at rest.
KNOB_DEADBAND_DEG = 2.0
KNOB_HYST_PCT = 2  # continuous knob: smaller volume changes are sensor wobble  # wrist movements smaller than this are hand tremor (sensor jitter is ~0.5 deg)
KNOB_IDLE_EXIT_S = 30.0  # safety: leave (and stop the flashing test mode) after this long without turning
KNOB_MAX_S = 180.0
# Coin mode: a result's light stays this long, then the light and sensor stop to save battery.
COIN_SHOW_S = 5.0
COIN_MOTION_RANGE = (2.0, 12.0)
COIN_COOLDOWN_RANGE = (2.0, 30.0)
MUSIC_GRACE_S = 10 * 60  # a pause or a track change shouldn't count as "not listening"
MEDIA_KEYS = {"next": 17, "prev": 18, "play_pause": 16, "vol_up": 0, "vol_down": 1, "mute": 7}
KEYBOARD_EVENTS = (Quartz.kCGEventKeyDown, Quartz.kCGEventFlagsChanged)
# Moving a mouse or trackpad with the ring hand makes the ring see swipes.
POINTER_EVENTS = (
    Quartz.kCGEventMouseMoved,
    Quartz.kCGEventLeftMouseDown,
    Quartz.kCGEventLeftMouseDragged,
    Quartz.kCGEventRightMouseDown,
    Quartz.kCGEventRightMouseDragged,
    Quartz.kCGEventScrollWheel,
)


def seconds_since(event_types) -> float:
    return min(
        Quartz.CGEventSourceSecondsSinceLastEventType(Quartz.kCGEventSourceStateHIDSystemState, t)
        for t in event_types
    )


def screen_inactive() -> bool:
    session = Quartz.CGSessionCopyCurrentDictionary() or {}
    return bool(session.get("CGSSessionScreenIsLocked")) or bool(Quartz.CGDisplayIsAsleep(Quartz.CGMainDisplayID()))


# Audio that doesn't mean "music is playing": dictation/Siri, system sounds, notification chimes.
NOT_MUSIC = ("com.apple.CoreSpeech", "com.apple.siri", "com.apple.systemsound", "com.apple.UserNotificationCenter")


def music_playing() -> bool:
    try:
        return any(not p.startswith(NOT_MUSIC) for p in audio.playing_processes())
    except Exception:
        return True  # never lock the user out because the CoreAudio query failed


def get_volume() -> int | None:
    out = subprocess.run(["osascript", "-e", "output volume of (get volume settings)"], capture_output=True, text=True)
    try:
        return int(out.stdout.strip())
    except ValueError:
        return None  # "missing value": the current output device has no software volume


def set_volume(v: int):
    subprocess.run(["osascript", "-e", f"set volume output volume {int(v)}"], capture_output=True)


def press_media_key(key: int):
    for down in (True, False):
        flags = 0xA00 if down else 0xB00
        ev = NSEvent.otherEventWithType_location_modifierFlags_timestamp_windowNumber_context_subtype_data1_data2_(
            14, (0, 0), flags, 0, 0, None, 8, (key << 16) | flags, -1
        )
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, ev.CGEvent())


class RingService:
    def __init__(self, store: Store | None = None):
        self.store = store or Store()
        self.settings = load_settings()
        self._active_device = self.settings.get("active_device", "ring")
        if self._active_device not in ("ring", "watch"):
            self._active_device = "ring"
        self.engine = GestureEngine(GestureConfig.from_dict(self.settings.get("gesture", {})))
        self.storm = StormGuard()
        self._music_at = -1e9
        self._music_polled = 0.0
        self._app_cache: list[dict] = []
        self.on_config_change = lambda: None
        self.on_hud = lambda text: None
        self.airpods = airpods.AirPods(lambda: seconds_since(POINTER_EVENTS))
        self.hotkey = hotkey.HotkeyWatcher(
            lambda: self.config.hotkey if hotkey.valid_combo(self.config.hotkey) else None, self._on_hotkey
        )
        self._hr_readings: list[int] = []
        self._accel: deque[tuple[float, int, int, int]] = deque(maxlen=400)  # factory-mode stream, ~1.6 Hz
        self._factory_on = False
        self._factory_until = 0.0  # test mode (accelerometer stream) is opened briefly, on demand
        self._lab_until = 0.0  # the live-readings page's keepalive, kept apart from active probes
        self._hotkey_at = 0.0
        self._probe_read = False  # whether the last posture probe got a reading at all
        self._probe_vec = None
        self._probe_first = None  # the probe's first reading, before any settling
        self._diag: dict = {}  # features of the burst being handled, for bursts.csv
        self._burst_seq = 0
        self._head_mouse = False
        self._airpoint_wants = False
        self._probe_why = ""
        self._probe_why = ""  # why the last probe gave no posture (posture.decide reasons, "no_reading")
        self._last_pose = (None, 0.0)  # last recognised posture and when: hysteresis for the next
        self._auto_skip = None  # app in front when the user picked a mode by hand
        self.presence = presence.Presence()
        self.presence.fixed = self.store.get("presence_baseline")
        self._away_locked = False
        self._away_skip_logged = False
        self._trial: dict | None = None  # running false-trigger experiment (lab page)
        self._send = None  # the live session's BLE writer, for commands that can't wait in the queue
        self._accel_event = threading.Event()
        self._gesture_posture: str | None = None
        self._last_raw_burst = 0.0
        self._knob_active = False
        self._knob_stop = threading.Event()
        self._knob_started = 0.0
        self._knob_moved_at = 0.0
        self._not_found_logged = 0.0
        self._events: deque[tuple[float, str]] = deque(maxlen=200)
        self._events_lock = threading.Lock()
        self._stop = threading.Event()
        self._armed = threading.Event()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._wake: asyncio.Event | None = None
        self._pending: list[str] = []
        self._collect_cmds: set[int] = set()
        self._last_any_rx = 0.0
        self._measure_at = 0.0
        self._auto_tried_at = 0.0
        self._collected: list[bytes] = []
        self._last_rx = 0.0
        self.status = {
            "connected": False,
            "presence": None,
            "gesture_event": None,
            "hid": False,
            "battery": None,
            "live_hr": None,
            "live_hr_at": None,
            "today_steps": None,
            "syncing": False,
            "last_sync": self.store.get("last_sync"),
            "last_gesture": None,
            "measuring": False,
            "last_vitals": self.store.last_vitals(),
            "last_hr_measure": self.store.get("last_hr_measure"),
            "posture": None,  # {"id", "name", "cos", "vec", "t"} of the latest accelerometer reading
            "accessibility": shortcuts.can_post_events(),
            "storm_until": None,
            "charging": False,
            "charge_full_in_min": None,  # estimate while charging, from how fast the percentage rises
            "lamp": "off",  # off / green / red / mixed: keep the ring's light on (not saved: it costs battery)
            "input_device": self._active_device,
        }
        self._charge_points: list[tuple[float, int]] = []
        self._full_noted = False
        self._lamp_running: str | None = None  # the measurement currently lighting the ring for the lamp
        self._lamp_at = 0.0
        self._lamp_next_red = False
        self._pulse_at = 0.0  # when the pulsing light was last asked for; 0 = it is off
        # Coin mode is independent of the gesture modes: its own enable state, detector and light
        # overlay. The enabled state is not saved (like the lamp: leaving it on costs battery).
        self._coin_lock = threading.RLock()
        self._coin_enabled = False
        self._coin_armed = False  # reading acceleration (and keeping the LED blinking) right now
        self._coin_settings = self._clean_coin_settings(self.settings.get("coin"))
        self._coin_detector = coin.CoinDetector(self._coin_settings["motion_g"],
                                                self._coin_settings["cooldown_s"])
        self._coin_choice = lambda: random.choice(("heads", "tails"))
        self._coin_result: dict | None = None
        self._coin_motion: dict | None = None
        self._coin_show_until = 0.0
        self._coin_samples: deque[float] = deque(maxlen=12)
        self._coin_wake_at = 0.0
        self._boot_lock = threading.RLock()
        self._held_boot_key = None
        self.watch = watch.WatchService(
            self.settings.get("watch", {}),
            self._on_watch_trigger,
            self._save_watch_settings,
            self.log,
            on_punch=self._on_punch,
            on_boot=self._on_watch_boot,
        )
        # 拳击小游戏：成绩单独立持久化，和手势设置分开存。
        self.punch_board = punch.PunchBoard()

    @staticmethod
    def _clean_coin_settings(raw) -> dict:
        def num(key, default, lo, hi):
            value = raw.get(key, default) if isinstance(raw, dict) else default
            try:
                value = float(value)
            except (TypeError, ValueError):
                value = default
            return round(max(lo, min(hi, value)), 1)

        return {"motion_g": num("motion_g", coin.MOTION_G, *COIN_MOTION_RANGE),
                "cooldown_s": num("cooldown_s", coin.COOLDOWN_S, *COIN_COOLDOWN_RANGE)}

    # ---- public API (any thread) ----
    @property
    def config(self) -> GestureConfig:
        return self.engine.config

    @property
    def input_device(self) -> str:
        return self._active_device

    def start(self):
        if self.store.get("home_mode") not in MODES:
            self.store.put("home_mode", self.config.mode)
        self.watch.start()
        self._sync_watch_input()
        threading.Thread(target=self._auto_mode_loop, name="auto-mode", daemon=True).start()
        threading.Thread(target=self._hid_loop, name="hid", daemon=True).start()
        self._sync_airpods()
        threading.Thread(target=self._ble_thread, name="ble", daemon=True).start()
        self.hotkey.start()
        if not shortcuts.can_post_events():
            self.log("切歌和快捷键需要“辅助功能”权限：系统设置 → 隐私与安全性 → 辅助功能，打开 HCI Pro")
            shortcuts.request_post_events()

    def stop(self):
        self._stop.set()
        self.watch.stop()
        self._request("stop")

    def select_input_device(self, device: str) -> str:
        if device not in ("ring", "watch"):
            return self.input_device
        if device == self.input_device:
            if device == "watch":
                self.watch.reconnect()
            return self.input_device
        self._active_device = device
        self.settings["active_device"] = device
        save_settings(self.settings)
        self.status["input_device"] = device
        self._sync_watch_input()
        self._request("gesture")
        self.log("控制来源已切换到" + (" MPU-6050 手表" if device == "watch" else "黑鲨戒指"))
        self.on_config_change()
        return device

    def _sync_watch_input(self):
        cfg = self.config
        guard = cfg.enabled and cfg.mode == "shortcut" and cfg.shortcut_watch_guard
        has_boot_action = any(action != "none" for action in self.watch.settings["boot_actions"].values())
        motion_only = self.input_device == "ring" and (guard or has_boot_action)
        self.watch.set_enabled(self.input_device == "watch" or motion_only, motion_only=motion_only)

    def _save_watch_settings(self, settings: dict):
        self.settings["watch"] = settings
        save_settings(self.settings)

    def watch_state(self) -> dict:
        return {"active_device": self.input_device, **self.watch.snapshot()}

    # ---- 拳击力度小游戏 ----
    def _on_punch(self, hit: dict) -> dict:
        record = self.punch_board.add(hit)
        self.log(
            f"拳击力度 {record['score']} 分（{record['tier']} · 峰值 {record['peak_g']:.1f} g"
            f" · 挥速 {record['peak_gyro']:.0f} °/s）"
        )
        return record

    def punch_state(self) -> dict:
        return {"board": self.punch_board.state(), "live": self.watch.punch_live()}

    def set_punch_armed(self, on: bool) -> dict:
        return self.watch.set_punch_armed(bool(on))

    def clear_punch(self) -> dict:
        self.punch_board.clear()
        return self.punch_board.state()

    def record_watch_gesture(self, gesture_id: str) -> dict:
        return self.watch.record(str(gesture_id))

    def clear_watch_gesture(self, gesture_id: str) -> dict:
        return self.watch.clear(str(gesture_id))

    def watch_sample_wave(self, gesture_id: str, index: int = -1) -> dict:
        return self.watch.sample_wave(str(gesture_id), int(index if index is not None else -1))

    def trim_watch_sample(self, gesture_id: str, index: int, start: int, end: int) -> dict:
        return self.watch.trim_watch_sample(str(gesture_id), index, start, end)

    def add_watch_gesture(self, name: str) -> dict:
        return self.watch.add_gesture(str(name))

    def update_watch_gesture(self, gesture_id: str, changes: dict) -> dict:
        actions = changes.get("actions") if isinstance(changes, dict) else None
        if isinstance(actions, dict):
            for action in actions.values():
                if action == "knob":
                    return {"ok": False, "error": "转手腕调音量使用戒指测试模式，手表不能执行"}
                if action is not None and action not in ("scroll_up", "scroll_down") and not valid_action(action):
                    return {"ok": False, "error": "不支持的动作"}
        return self.watch.update_gesture(str(gesture_id), changes or {})

    def set_watch_enabled(self, enabled: bool) -> bool:
        return self.watch.set_gesture_enabled(bool(enabled))

    def set_watch_boot_action(self, action: str, press: str = "short") -> dict:
        if press not in watch.BOOT_PRESS_TYPES or action == "knob" or not (
            valid_action(action) or action in ("scroll_up", "scroll_down")
        ):
            return {"ok": False, "error": "该动作不能绑定到 BOOT 键"}
        if action.startswith("keys:") and shortcuts.parse_combo(action[5:]) is None:
            return {"ok": False, "error": "无法识别这个组合键"}
        with self._boot_lock:
            if press == "hold":
                self._release_boot_key()
            self.watch.set_boot_action(press, action)
        self._sync_watch_input()
        return {"ok": True, "action": action}

    def _release_boot_key(self):
        if self._held_boot_key is not None:
            shortcuts.post_combo_key(self._held_boot_key, False)
            self._held_boot_key = None

    def _on_watch_boot(self, event: int):
        with self._boot_lock:
            if event == 4:
                self._release_boot_key()
                return
            if event not in (1, 2, 3) or screen_inactive():
                return
            press = watch.BOOT_PRESS_TYPES[event - 1]
            action = self.watch.settings["boot_actions"][press]
            if action == "none":
                return
            if press == "hold" and action.startswith("keys:"):
                key = shortcuts.parse_combo(action[5:])
                if key is not None and shortcuts.can_post_events():
                    self._release_boot_key()
                    if shortcuts.post_combo_key(key, True):
                        self._held_boot_key = key
                        return
                label, ok = "BOOT 长按按键发送失败，请检查辅助功能权限", False
            else:
                label, ok = self._execute(action, no_toggle=True)
            self._note_event("done" if ok else "failed", f"BOOT · {label}")
            self.log(f"手表 BOOT 键 → {label}")
            if not ok:
                self.on_hud(label)

    def set_watch_mode(self, mode: str) -> str:
        return self.watch.set_mode(str(mode))

    def delete_watch_gesture(self, gesture_id: str) -> dict:
        return self.watch.delete_gesture(str(gesture_id))

    def reset_watch_gestures(self) -> dict:
        return self.watch.reset_gestures()

    def set_watch_threshold(self, value) -> float:
        return self.watch.set_threshold(value)

    def reconnect_watch(self):
        self.watch.reconnect()
        return self.watch_state()

    def watch_frames(self, since: float) -> dict:
        return self.watch.frames_since(float(since or 0))

    def update_config(self, changes: dict) -> dict:
        old = self.config
        cfg = GestureConfig.from_dict({**old.to_dict(), **changes})
        self.engine.config = cfg
        self.settings["gesture"] = cfg.to_dict()
        save_settings(self.settings)
        self._sync_watch_input()
        self._sync_airpods()
        if cfg.enabled != old.enabled:
            self.log("手势控制已" + ("开启" if cfg.enabled else "关闭"))
            self._request("gesture")
        if cfg.mode != old.mode:
            self.engine.count, self.engine.executed = 0, None
            self.log("已切换到" + MODES[cfg.mode])
        if cfg.mode == old.mode and cfg.uses_posture() != old.uses_posture():
            self.log(f"{MODES[cfg.mode]}改为" + ("按姿态区分动作" if cfg.uses_posture() else "不分姿态"))
        self.on_config_change()
        return cfg.to_dict()

    # The accelerometer only streams in the ring's factory test mode, which also keeps its LED
    # flashing, so the mode is opened just long enough to read the hand's posture.
    def _open_factory(self, seconds: float):
        self._factory_until = time.time() + seconds
        self._push_factory()

    def _close_factory(self):
        self._factory_until = 0.0
        self._push_factory()

    def _push_factory(self):
        # Sent straight away rather than queued for the session loop, which may be busy syncing:
        # every gesture in posture mode waits on this. Writes still go through the session's lock.
        send = self._send
        if self._loop and send:
            asyncio.run_coroutine_threadsafe(self._sync_factory(send), self._loop)
        else:
            self._request("factory")

    def lab_samples(self, since: float) -> dict:
        """Live readings page: keeps test mode open while the page keeps asking (the window closes
        ~5s after the page stops polling), and returns accelerometer readings newer than `since`
        plus the last 5 minutes of signal strength."""
        if self.status["connected"]:
            self._lab_until = max(self._lab_until, time.time() + LAB_KEEPALIVE_S)
            if not self._factory_on:
                self._push_factory()
        rows = [list(s) for s in self._accel if s[0] > since]
        return {"connected": self.status["connected"], "streaming": self._factory_on, "samples": rows,
                "rssi": [[round(t, 1), r] for t, r in self.presence.history], "trial": self.trial_status()}

    def trial(self, label: str | None) -> dict:
        """False-trigger experiment on the lab page: while running, every ring burst is labelled
        ("real" = a gesture meant to trigger, "false" = lowering the hand and other motions that
        shouldn't) instead of running an action. label None stops it and saves bursts + accel."""
        if label in ("real", "false"):
            if self._trial is None:
                self._trial = {"label": label, "bursts": [], "accel": [], "start": time.time()}
            self._trial["label"] = label
        elif self._trial is not None:
            t, self._trial = self._trial, None
            stamp = time.strftime("%m%d_%H%M%S")
            with (BURSTS_CSV.parent / f"trial_{stamp}_bursts.csv").open("w") as f:
                f.write("epoch,label,keyboard_idle_s,pointer_idle_s\n")
                f.writelines(f"{b[0]:.3f},{b[1]},{b[2]:.2f},{b[3]:.2f}\n" for b in t["bursts"])
            with (BURSTS_CSV.parent / f"trial_{stamp}_accel.csv").open("w") as f:
                f.write("epoch,x,y,z\n")
                f.writelines(f"{a[0]:.3f},{a[1]},{a[2]},{a[3]}\n" for a in t["accel"])
            self.log(f"误触实验已保存：trial_{stamp}（{len(t['bursts'])} 次信号）")
            return {"saved": f"trial_{stamp}", "real": 0, "false": 0, "label": None}
        return self.trial_status()

    def trial_status(self) -> dict:
        t = self._trial
        if t is None:
            return {"label": None, "real": 0, "false": 0}
        return {"label": t["label"], "real": sum(b[1] == "real" for b in t["bursts"]),
                "false": sum(b[1] == "false" for b in t["bursts"])}

    def _wait_accel(self, since: float, timeout: float) -> bool:
        """Block until an accelerometer reading newer than `since` arrives."""
        end = time.time() + timeout
        while time.time() < end:
            if self._accel and self._accel[-1][0] > since:
                return True
            self._accel_event.clear()
            self._accel_event.wait(min(0.1, max(0.0, end - time.time())))
        return bool(self._accel and self._accel[-1][0] > since)

    def record_posture(self, pid: str) -> dict:
        """Store the hand's gravity direction as posture `pid`. Blocks ~3-4s while the user holds still:
        readings from before the click would include the hand turning into place."""
        if not self.status["connected"]:
            return {"ok": False, "error": "戒指没连上"}
        asked = time.time()
        self._open_factory(posture.RECORD_S + 3)
        try:
            if not self._wait_accel(asked, 2.5):
                return {"ok": False, "error": "戒指没有返回加速度数据，再试一次"}
            start = time.time()
            time.sleep(posture.RECORD_S)
        finally:
            self._close_factory()
        samples = [s for s in self._accel if s[0] >= start - 0.05]
        others = [p for p in self.config.postures if p["id"] != pid]
        vec, error = posture.check_recording(samples, others)
        if vec is None:
            return {"ok": False, "error": error}
        postures = [dict(p, vec=vec) if p["id"] == pid else p for p in self.config.postures]
        self.update_config({"postures": postures})
        name = next(p["name"] for p in postures if p["id"] == pid)
        self.log(f"已记录姿态“{name}”")
        return {"ok": True, "vec": vec}

    def clear_posture(self, pid: str):
        self.update_config({"postures": [dict(p, vec=None) if p["id"] == pid else p for p in self.config.postures]})

    def _posture_matters(self) -> bool:
        cfg = self.config
        # The hand-down check only needs the finger's angle, no recorded postures.
        return (cfg.uses_posture() and any(p["vec"] for p in cfg.postures)) or cfg.active().ignore_hand_down

    def _probe_posture(self, any_posture: bool = False) -> str | None:
        """Briefly open test mode and classify the first reading (the hand still holds the gesture's
        posture right after it). Costs ~0.6-1s, so only done when some posture has its own actions.
        any_posture: for AirPoint, which has its own table, not this mode's."""
        if not (any_posture or self._posture_matters()) or not self.status["connected"]:
            return None
        asked = time.time()
        before = self._accel[-1][1:] if self._accel else None
        bound = None if any_posture else self.config.bound_postures()
        self._open_factory(3)
        fast = False
        try:
            got = self._wait_accel(asked, POSTURE_PROBE_S)
            if got:
                first = self._accel[-1][1:]
                # A table without postures only needs the finger's angle for the hand-down check,
                # which the first fresh reading already gives (same verdict in all 19 logged probes).
                # Waiting for the next one costs ~0.5s, the ring streaming at 1.9 readings/s.
                fast = (before is not None and tuple(first) != tuple(before) if not self.config.uses_posture()
                        else posture.confident(first, before, self.config.postures, bound))
                if not fast:
                    # The first reading after opening test mode may still be a value the ring held
                    # from earlier (it refreshes on movement), or taken mid-motion: wait for another.
                    self._wait_accel(self._accel[-1][0], 0.8)
        finally:
            self._close_factory()
        print(f"posture probe {time.time() - asked:.2f}s {'fast' if fast else 'slow'}"
              + ("" if fast or not got else f" first={list(first)} before={list(before) if before else None}"), flush=True)
        self._probe_read = got
        self._probe_first = first if got else None
        if not got:
            self._probe_why = "no_reading"
            self.log("没读到手的姿态，按默认动作执行")
            return None
        readings = [s for s in self._accel if s[0] > asked]
        # Hand-down / swing checks keep using the steadiest reading, as before.
        self._probe_vec = first if fast else posture.steadiest(readings, time.time(), window=POSTURE_PROBE_S + 1)
        # The posture is decided on the latest still reading: the hand settles into the gesture's
        # posture after the swipe, so a later still reading beats an earlier one.
        settled = [r[1:] for r in readings if posture.still(r[1:])]
        vec = first if fast else (settled[-1] if settled else self._probe_vec)
        prefer = self._last_pose[0] if time.time() - self._last_pose[1] < PREFER_POSE_S else None
        pid, why = posture.decide(vec, self.config.postures, bound, prefer)
        self._probe_why = why
        if pid:
            self._last_pose = (pid, time.time())
        print(f"posture vec={list(vec)} pitch={posture.finger_pitch(vec):.0f} -> {pid} ({why})", flush=True)
        return pid

    def pause_hotkeys(self, paused: bool):
        self.hotkey.paused = paused

    def set_state(self, state: str) -> str:
        """music / shortcut / off: the single switch the UI, menu bar and hotkey share."""
        if state == "off":
            self.update_config({"enabled": False})
        elif state in MODES:
            self.picked_mode(state)
            self.update_config({"enabled": True, "mode": state})
        return self.config.state

    def picked_mode(self, mode: str):
        """The user chose this mode by hand: it becomes the one auto mode returns to, and the app in
        front now keeps it until that app goes."""
        self.store.put("home_mode", mode)
        self._auto_skip = shortcuts.front_app()[0]

    def home_mode(self) -> str:
        m = self.store.get("home_mode")
        return m if m in MODES else "music"

    def _auto_mode_loop(self):
        while not self._stop.is_set():
            try:
                self._sync_head_mouse()
                self._sync_airpoint()
                self._auto_mode_tick(*shortcuts.front_app())
            except Exception as e:
                print(f"auto mode: {e}", flush=True)
            self._stop.wait(AUTO_MODE_POLL_S)

    def _sync_head_mouse(self):
        """AirPodMouse needs the ring's click even with the gesture switch off, so its running
        turns the ring's gestures on and its quitting puts them back."""
        running = shortcuts.head_mouse_running()
        if running != self._head_mouse:
            self._head_mouse = running
            self.log("AirPodMouse 已打开，手势 = 左键" if running else "AirPodMouse 已退出，手势恢复原设置")
            self._request("gesture")

    def _sync_airpoint(self):
        """AirPoint gets the ring's gestures while it needs them, whatever the gesture switch says."""
        st = airpointlink.state()
        wants = airpointlink.wants_ring(st)
        if wants != self._airpoint_wants:
            self._airpoint_wants = wants
            self.log("AirPoint 接管戒指手势" if wants else "AirPoint 已交还戒指手势")
            self._request("gesture")
        if st is not None:
            airpointlink.send({"type": "status", "connected": bool(self.status["connected"]), "hid": bool(self.status.get("hid"))})

    def _ring_gestures_on(self) -> bool:
        return self.input_device == "ring" and (
            self.config.enabled or self._head_mouse or self._airpoint_wants
        )

    def _airpoint_burst(self, now: float, kb: float, locked: bool, st: dict) -> str | None:
        """Hands a gesture to AirPoint. None: not AirPoint's, carry on with the normal handling."""
        echo = now - self.engine.last_burst < self.config.active().merge_s
        if not st.get("active"):  # standing by: only palm down wakes it
            if echo or locked:
                return None
            if self._probe_posture(any_posture=True) != airpointlink.ENTER_POSTURE:
                return None
            self.engine.note_ignored_burst(now)
            airpointlink.send({"type": "enter"})
            return "gesture_airpoint_enter"
        self.engine.note_ignored_burst(now)
        if echo:
            return "echo"
        if locked:
            return "locked"
        pose = self._probe_posture(any_posture=True) if st.get("want_posture") else None
        airpointlink.send({"type": "burst", "posture": pose, "kb": min(kb, 999.0), "why": self._probe_why})
        self._diag.update(action="airpoint", ok=1, posture=pose or "")
        return "gesture_airpoint"

    def _auto_mode_tick(self, bundle: str | None, name: str):
        cfg = self.config
        if not (cfg.enabled and cfg.auto_mode) or not bundle or bundle == OWN_BUNDLE:
            return  # in front of the console itself: leave the mode the user is looking at
        if bundle == self._auto_skip:
            return
        self._auto_skip = None
        want = auto_mode_for(bundle) or self.home_mode()
        if want != cfg.mode:
            self.log(f"{name or bundle} 在前台，自动切换" if auto_mode_for(bundle) else "自动切回")
            self.update_config({"mode": want})

    def cycle_state(self) -> str:
        order = list(STATES)
        return self.set_state(order[(order.index(self.config.state) + 1) % len(order)])

    def _on_hotkey(self):
        # An on/off toggle undone by a second fire within half a second looks like nothing happened.
        now = time.time()
        if now - self._hotkey_at < HOTKEY_REFIRE_S:
            return
        self._hotkey_at = now
        self._toggle_gestures()

    def _toggle_gestures(self):
        state = self.set_state("off" if self.config.enabled else self.config.mode)
        self.on_hud(STATES[state])

    def resume_gestures(self):
        if time.time() < self.storm.paused_until:
            self.log("已恢复手势")
        self.storm.reset()

    def calibrate_presence(self):
        """The next few seconds of signal are "at the Mac", whatever the keyboard says."""
        self.presence.calibrate(time.time())
        self.log("离开锁屏：正在记录你在电脑前的信号，保持现在的位置约 10 秒")

    def request_sync(self):
        self._request("sync")

    def set_lamp(self, mode: str) -> str:
        """pulse: the ring's own steady green blinking (ring.pulse_light), also off the finger.
        steady: the factory test mode, whose light blinks for as long as it is open. The others run
        measurements back to back (green = heart-rate LED, red = SpO2); a measurement
        lasts at most a minute, shorter off the finger, so those flicker. The ring has no command
        for its light."""
        if mode not in LAMP_MODES:
            mode = "off"
        self.status["lamp"] = mode
        if self.coin_enabled:
            self.log("掷硬币模式正在使用戒指灯，退出掷硬币模式后按这里的设置显示")
        self.log("戒指灯：" + LAMP_MODES[mode])
        self._request("lamp")
        self._push_factory()
        return mode

    # ---- coin mode (independent of the gesture modes) ----
    @property
    def coin_enabled(self) -> bool:
        with self._coin_lock:
            return self._coin_enabled

    def coin_status(self) -> dict:
        now = time.time()
        with self._coin_lock:
            enabled = self._coin_enabled
            armed = self._coin_armed
            detector_state = self._coin_detector.state
            result = dict(self._coin_result) if self._coin_result else None
            motion = dict(self._coin_motion) if self._coin_motion else None
            light = self._coin_light_locked(now)
            samples = list(self._coin_samples)
            thresholds = dict(self._coin_settings)
        connected = bool(self.status["connected"])
        measuring = bool(self.status.get("measuring"))
        if not enabled:
            state = "off"
        elif not connected:
            state = "disconnected"
        elif measuring and armed:
            state = "waiting_measurement"
        elif self.status.get("syncing") and not self._factory_on and armed:
            state = "syncing"  # the initial sync must finish before test mode may be opened
        elif detector_state == coin.MOVING:
            state = "moving"
        elif result and now < self._coin_show_until:
            state = "result"
        elif not armed:
            state = "ready" if result else "idle"  # enabled but not listening: light and sensor off
        else:
            state = "listening"
        rate = None
        if len(samples) >= 2:
            # Only the run of samples since the last gap: a heads result closes the factory stream
            # for a few seconds, which would otherwise look like a very slow sample rate.
            start = 0
            for i in range(len(samples) - 1, 0, -1):
                if samples[i] - samples[i - 1] > coin.MAX_GAP_S:
                    start = i
                    break
            recent = samples[start:]
            if len(recent) >= 2 and recent[-1] > recent[0]:
                rate = round((len(recent) - 1) / (recent[-1] - recent[0]), 2)
        factory = {"on": bool(self._factory_on), "reasons": []}
        if self._factory_on:
            if now < self._factory_until:
                factory["reasons"].append("姿态 / 旋钮探测")
            if now < self._lab_until:
                factory["reasons"].append("实时读数页")
            if light == "steady":
                factory["reasons"].append("掷硬币监听" if armed else "掷硬币结果")
            if light is None and self.status["lamp"] == "steady":
                factory["reasons"].append("戒指灯：工厂模式")
        return {"enabled": enabled, "armed": armed, "state": state, "result": result,
                "last_motion": motion, "light": light, "rate_hz": rate, "thresholds": thresholds,
                "factory": factory}

    def _coin_light_locked(self, now: float) -> str | None:
        """The light coin mode is showing, or None when it doesn't own the ring's light."""
        if not self._coin_enabled or self.status.get("measuring"):
            return None  # a measurement keeps its own LED; coin waits instead of cancelling it
        if now < self._coin_show_until and self._coin_result:
            return "pulse" if self._coin_result["face"] == "heads" else "steady"
        if self._coin_armed:
            # Listening needs the factory-mode accelerometer, whose LED blinks anyway.
            return "steady"
        return None  # idle after a result: light and sensor stay off until re-armed

    def _coin_light(self) -> str | None:
        with self._coin_lock:
            return self._coin_light_locked(time.time())

    def _effective_lamp(self) -> str:
        """The lamp state pages should show: coin mode overlays the user's saved lamp choice."""
        return self._coin_light() or self.status["lamp"]

    def _coin_wants_factory(self, now: float) -> bool:
        with self._coin_lock:
            return self._coin_light_locked(now) == "steady"

    def set_coin(self, enabled: bool) -> dict:
        enabled = bool(enabled)
        with self._coin_lock:
            changed = enabled != self._coin_enabled
            if changed:
                self._coin_enabled = enabled
                self._coin_armed = False  # enabling only turns the mode on; listening is explicit
                self._coin_detector.reset()  # never judge a toss from readings taken before now
                self._coin_samples.clear()
                self._coin_motion = None
                self._coin_show_until = 0.0
                if enabled:
                    self._coin_result = None
        if changed:
            self.log("掷硬币模式已开启：未开始监听，点“开始监听”后才读取加速度"
                     if enabled else "掷硬币模式已关闭：戒指灯和传感器恢复原状")
            self._request("lamp")
            self._push_factory()
        return self.coin_status()

    def arm_coin(self) -> dict:
        """Start listening for the next toss after the result light has stopped."""
        with self._coin_lock:
            if self._coin_enabled:
                self._coin_armed = True
                self._coin_show_until = 0.0
                self._coin_samples.clear()
                self._coin_motion = None
                self._coin_detector.reset()  # a fresh warm-up; old readings can't trigger a toss
        if not self._coin_enabled:
            return self.coin_status()
        self.log("掷硬币：开始监听下一次")
        self._request("lamp")
        self._push_factory()
        return self.coin_status()

    def set_coin_config(self, changes: dict) -> dict:
        with self._coin_lock:
            merged = {**self._coin_settings, **(changes if isinstance(changes, dict) else {})}
            self._coin_settings = self._clean_coin_settings(merged)
            self._coin_detector.motion_g = self._coin_settings["motion_g"]
            self._coin_detector.cooldown_s = self._coin_settings["cooldown_s"]
            self.settings["coin"] = dict(self._coin_settings)
        save_settings(self.settings)
        return self.coin_status()

    def _coin_sample(self, now: float, vec):
        """One factory-mode reading; runs on the BLE thread for every packet while coin mode is on."""
        with self._coin_lock:
            if not self._coin_enabled or not self._coin_armed:
                return  # idle after a result, or off: ignore whatever the ring still sends
            self._coin_samples.append(now)
            if not self.status["connected"]:
                return  # never invent a result while the ring is away
            event = self._coin_detector.feed(now, vec)
            if event is not None:
                self._coin_motion = {k: event[k] for k in ("event", "at", "g", "delta", "angle", "reason", "freefall")
                                     if k in event}
        if event is None:
            return
        if event["type"] == "motion":
            why = {"impact": "冲击", "tumble": "翻转", "freefall": "失重"}.get(event.get("reason"), "运动")
            self.log(f"掷硬币：检测到大幅运动（{why}，{event['g']:.2f} g）")
            return
        if event["type"] == "rejected":
            self.log(f"掷硬币：动作很大，但没有检测到离手失重，忽略（峰值 {event['g']:.2f} g）")
            return
        if event["type"] == "abandoned":
            self.log("掷硬币：动作持续太久或没稳定下来，忽略")
            return
        if event["type"] != "toss":
            return
        face = self._coin_choice()
        with self._coin_lock:
            if not self._coin_enabled or not self._coin_armed or not self.status["connected"]:
                return  # turned off / disconnected while this packet was handled: no result, no light
            self._coin_result = {"face": face, "t": now, "peak_g": event["g"], "delta_g": event["delta"]}
            self._coin_show_until = now + COIN_SHOW_S
            self._coin_armed = False  # stop after the result: no blinking or sensor past the show
            self._coin_samples.clear()
        self.log(f"掷硬币：{'正面' if face == 'heads' else '反面'}"
                 f"（峰值 {event['g']:.2f} g，动作 {event['duration']:.1f} 秒）")
        self._request("lamp")
        self._push_factory()
        self._wake_later(COIN_SHOW_S + 0.1)  # switch from the result light back to listening

    def _coin_disconnected(self):
        with self._coin_lock:
            self._coin_detector.reset()
            self._coin_samples.clear()
            self._coin_show_until = 0.0
            self._coin_motion = None

    def _coin_wake(self):
        """Re-evaluate the light and sensor after a measurement starts or ends."""
        if not self._coin_enabled:
            return
        now = time.time()
        with self._coin_lock:
            if now - self._coin_wake_at < 0.5:
                return
            self._coin_wake_at = now
        self._request("lamp")
        self._push_factory()

    def _wake_later(self, seconds: float):
        loop = self._loop
        if not loop:
            return

        def set_wake():
            if self._wake:
                self._wake.set()

        try:
            loop.call_soon_threadsafe(lambda: loop.call_later(seconds, set_wake) if not loop.is_closed() else None)
        except RuntimeError:
            pass

    def request_measure(self, kind: str = "spo2"):
        """kind: "hr" (heart rate only, like the official app's button) or "spo2" (SpO2 + HR + BP)."""
        self._request("measure_hr" if kind == "hr" else "measure_spo2")

    @property
    def spo2_auto_min(self) -> int:
        return int(self.settings.get("spo2_auto_min", DEFAULT_SPO2_AUTO_MIN))

    def set_spo2_auto_min(self, minutes: int) -> int:
        self.settings["spo2_auto_min"] = max(0, min(240, int(minutes)))
        save_settings(self.settings)
        return self.spo2_auto_min

    def events(self, limit: int = 60) -> list[dict]:
        with self._events_lock:
            items = list(self._events)[-limit:]
        return [{"t": t, "text": s} for t, s in reversed(items)]

    def log(self, text: str):
        with self._events_lock:
            self._events.append((time.time(), text))
        print(time.strftime("%H:%M:%S"), text, flush=True)

    # ---- BLE side ----
    def _request(self, what: str):
        def enqueue():
            # Resolve the list on the loop thread; the session swaps it out when draining.
            self._pending.append(what)
            self._wake.set()

        if self._loop and self._wake:
            self._loop.call_soon_threadsafe(enqueue)

    def _ble_thread(self):
        self._loop = asyncio.new_event_loop()
        self._loop.run_until_complete(self._ble_main())

    async def _ble_main(self):
        self._wake = asyncio.Event()
        while not self._stop.is_set():
            # Stays connected with gestures off too: health sync and measurements keep working;
            # the ring is just told not to send gestures (ring.gesture_mode).
            try:
                await self._session()
            except Exception as e:  # keep reconnecting whatever CoreBluetooth throws
                self.log(f"蓝牙错误：{str(e) or type(e).__name__}")
            self.status["connected"] = False
            self._armed.clear()
            if not self._stop.is_set():
                await asyncio.sleep(3)

    async def _presence_loop(self, client: BleakClient):
        while True:
            try:
                rssi = await asyncio.wait_for(client._backend.get_rssi(), 5)
            except asyncio.CancelledError:
                raise
            except Exception:
                await asyncio.sleep(presence.SAMPLE_S)
                continue
            self._on_rssi(time.time(), rssi)
            await asyncio.sleep(presence.SAMPLE_S)

    def _sync_airpods(self):
        if self.config.enabled and self.config.active().ignore_airpods_down:
            self.airpods.start()
        else:
            self.airpods.stop()

    def _input_idle(self) -> float:
        return min(seconds_since(KEYBOARD_EVENTS), seconds_since(POINTER_EVENTS))

    def _on_rssi(self, now: float, rssi: int):
        idle = self._input_idle()
        locked = screen_inactive()
        if not locked:
            was = self.presence.fixed
            self.presence.add(now, rssi, idle)
            if self.presence.fixed != was:
                self.store.put("presence_baseline", self.presence.fixed)
                self.log(f"离开锁屏：已记下你在电脑前的信号 {round(self.presence.fixed)} dBm")
        cfg = self.config
        margin = presence.MARGINS[cfg.away_margin]
        self.status["presence"] = self.presence.snapshot(margin)
        self.status["sideeye_watching"] = sidelink.watching(now)
        air = self.airpods.state(now)
        if air != self.status.get("airpods"):
            print(f"airpods {air}", flush=True)
        self.status["airpods"] = air
        self._record_rssi(now, rssi, idle, locked)
        away = not locked and self.presence.away(now, margin, idle)
        # A video keeping the display awake means watching from a distance: don't hide it.
        sidelink.write_presence(self.presence.state(margin, away and not presence.display_sleep_blocked()), now)
        if self._away_locked and not locked:
            self._away_locked, self._away_skip_logged = False, False  # back and unlocked
            self.presence.reset()
            return
        if cfg.away_lock and away:
            self._away_lock("信号变弱")

    def _link_lost(self):
        cfg = self.config
        if cfg.away_lock and not screen_inactive() and self.presence.lost_while_leaving(
                presence.MARGINS[cfg.away_margin], self._input_idle()):
            self._away_lock("信号消失")
        self.presence.reset()

    def _away_lock(self, why: str):
        if self._away_locked:
            return
        if presence.display_sleep_blocked():
            if not self._away_skip_logged:
                self._away_skip_logged = True
                self.log("戒指离电脑远了，但有视频 / 演示在阻止息屏，不锁屏")
            return
        self._away_locked = True
        shortcuts.send_combo("ctrl+cmd+KeyQ")
        self.log(f"你离开了电脑（{why}），已锁屏")

    def _record_rssi(self, now: float, rssi: int, idle: float, locked: bool):
        """Signal log for tuning the away threshold."""
        try:
            if RSSI_CSV.exists() and RSSI_CSV.stat().st_size > BURSTS_CSV_MAX:
                RSSI_CSV.replace(RSSI_CSV.with_suffix(".old.csv"))
            new = not RSSI_CSV.exists()
            with RSSI_CSV.open("a") as f:
                if new:
                    f.write("time,epoch,rssi,input_idle_s,locked,away_locked\n")
                f.write(f"{time.strftime('%H:%M:%S', time.localtime(now))},{now:.1f},{rssi},{min(idle, 9999):.1f},"
                        f"{int(locked)},{int(self._away_locked)}\n")
        except OSError:
            pass

    async def _session(self):
        dev = await ring.find_ring()
        if dev is None:
            self.status["connected"] = False
            if time.time() - self._not_found_logged > 60:
                self._not_found_logged = time.time()
                self.log("找不到戒指：手机蓝牙开着的话会被手机连走；也可能戒指不在附近或在充电")
            return
        self._not_found_logged = 0.0
        disconnected = asyncio.Event()
        client = BleakClient(dev, disconnected_callback=lambda _c: disconnected.set())
        await asyncio.wait_for(client.connect(), STEP_TIMEOUT_S)
        rssi_task = asyncio.ensure_future(self._presence_loop(client))
        try:
            await self._run_session(client, disconnected)
        finally:
            rssi_task.cancel()
            if disconnected.is_set():
                self._link_lost()
            self._armed.clear()
            self.status["connected"] = False
            self._coin_disconnected()  # a new connection must not judge old readings
            try:
                await asyncio.wait_for(client.disconnect(), STEP_TIMEOUT_S)
            except Exception:
                pass
        self.log("戒指已断开")

    async def _run_session(self, client: BleakClient, disconnected: asyncio.Event):
        self.status["connected"] = True
        self.log("戒指已连接")
        lock = asyncio.Lock()

        async def send(data: bytes):
            # bleak on macOS hangs if two writes to the same characteristic overlap, and a
            # write whose acknowledgement never arrives would block the session forever.
            async with lock:
                await asyncio.wait_for(client.write_gatt_char(ring.CMD_CHAR, data, response=True), WRITE_TIMEOUT_S)

        self._last_any_rx = time.time()
        await asyncio.wait_for(
            client.start_notify(ring.RESP_CHAR, lambda _c, d: self._on_notify(bytes(d))), STEP_TIMEOUT_S
        )
        await self._read_battery(client)
        for data in ring.init_sequence(self._ring_gestures_on()):
            await send(data)
            await asyncio.sleep(0.3)
        self._loop.call_later(ARM_DELAY_S, self._armed.set)
        self._factory_on = False
        self._factory_lock = asyncio.Lock()
        self._send = send
        try:
            await self._session_loop(client, disconnected, send)
        finally:
            self._send = None
            if self._pulse_at:
                self._pulse_at = 0.0  # asked for again on the next connection
                try:  # don't leave the ring blinking when we go away
                    await send(ring.pulse_light(False))
                except Exception:
                    pass
            if self._factory_on:
                try:  # leave the test mode so the ring isn't stuck streaming when we go away
                    await send(ring.factory_mode(False))
                except Exception:
                    pass
                self._factory_on = False

    async def _sync_factory(self, send, force: bool = False):
        if not hasattr(self, "_factory_lock"):
            self._factory_lock = asyncio.Lock()  # tests call this without a session
        async with self._factory_lock:  # decide inside the lock so an open and a close can't cross
            now = time.time()
            coin_light = self._coin_light()
            # Coin mode overlays the saved lamp while it is on: listening (and a tails result) needs
            # the factory stream; a heads result needs it closed so the regular pulse is visible.
            # The live-readings page yields to that heads light; an active probe (posture, knob,
            # recording) always wins because the user is waiting for it.
            want = (now < self._factory_until
                    or (now < self._lab_until and coin_light != "pulse" and not self.status.get("measuring"))
                    or self._coin_wants_factory(now)
                    or (coin_light is None and self.status["lamp"] == "steady"))
            if force or want != self._factory_on:
                await send(ring.factory_mode(want))
                self._factory_on = want
                if not want:
                    self._pulse_at = 0.0  # closing test mode may cancel a pulse: ask for it again
                    if self._wake:
                        self._wake.set()  # let _maybe_lamp re-assert it on the next iteration

    async def _session_loop(self, client: BleakClient, disconnected: asyncio.Event, send):
        # A flaky link reconnects often; only pull the full 14 days if the last sync is stale.
        last = self.status["last_sync"] or 0
        await self._sync(send, full=time.time() - last > SYNC_EVERY_S)
        last_sync = last_battery = time.time()
        # A ring left in test mode (app killed mid-probe) keeps flashing until told otherwise.
        await self._sync_factory(send, force=True)
        while not disconnected.is_set() and not self._stop.is_set():
            try:
                await asyncio.wait_for(self._wake.wait(), KEEPALIVE_S)
            except asyncio.TimeoutError:
                pass
            self._wake.clear()
            pending, self._pending = self._pending, []
            if "stop" in pending:
                break
            if "gesture" in pending:
                await send(ring.gesture_mode(self._ring_gestures_on()))
            await self._sync_factory(send)  # also closes a window whose time ran out
            if "sync" in pending or time.time() - last_sync > SYNC_EVERY_S:
                await self._sync(send, full="sync" in pending)
                last_sync = time.time()
            await self._maybe_measure(send, pending)
            await self._maybe_lamp(send, pending)
            if time.time() - last_battery > BATTERY_EVERY_S:
                await self._read_battery(client)
                await send(ring.pkt(bytes([ring.CMD_BATTERY])))
                last_battery = time.time()
            await send(ring.pkt(bytes([ring.CMD_REALTIME])))
            if time.time() - self._last_any_rx > SILENCE_S:
                raise TimeoutError(f"戒指 {SILENCE_S} 秒没有回应，重新连接")

    def _on_battery(self, percent: int, charging: bool, now: float):
        was = self.status["charging"]
        self.status["battery"], self.status["charging"] = percent, charging
        if not charging:
            if was:
                self.log(f"戒指不在充电了（{percent}%）")
            self._charge_points, self.status["charge_full_in_min"] = [], None
            return
        if not was:
            self._charge_points, self._full_noted = [], False
            self.log(f"戒指开始充电（{percent}%）")
        if not self._charge_points or self._charge_points[-1][1] != percent:
            self._charge_points.append((now, percent))
        recent = [p for p in self._charge_points if p[0] >= now - CHARGE_RATE_WINDOW_S]
        if percent >= 100:
            self.status["charge_full_in_min"] = 0
            if not self._full_noted:
                self._full_noted = True
                self.log("戒指已充满")
                self.on_hud("戒指已充满，可以戴回去了")
        elif len(recent) >= 2 and recent[-1][1] > recent[0][1]:
            per_s = (recent[-1][1] - recent[0][1]) / (recent[-1][0] - recent[0][0])
            self.status["charge_full_in_min"] = max(1, round((100 - percent) / per_s / 60))

    async def _read_battery(self, client: BleakClient):
        try:
            self.status["battery"] = (await asyncio.wait_for(client.read_gatt_char(ring.BATTERY_CHAR), STEP_TIMEOUT_S))[0]
        except Exception:
            pass

    async def _maybe_measure(self, send, pending: list[str]):
        now = time.time()
        kind = self.status["measuring"]
        if kind:
            if now - self._measure_at < (HR_MEASURE_TIMEOUT_S if kind == "hr" else MEASURE_TIMEOUT_S):
                if any(p.startswith("measure_") for p in pending):
                    self.log("正在测量，等这次结束再测")
                return
            if kind == "hr":
                await send(ring.hr_measure_stop())
                self._finish_hr()
            else:
                self.status["measuring"] = False
                self.log("血氧测量超时（戒指没戴好？）")
                self._coin_wake()
        if "measure_hr" in pending:
            self._hr_readings = []
            self.status["measuring"], self._measure_at = "hr", now
            self.log("开始测量心率，约 15–60 秒，保持手指不动")
            await self._sync_factory(send)  # the test-mode stream must not disturb the measurement
            await send(ring.hr_measure_request())
            return
        if "measure_spo2" not in pending:
            interval = self.spo2_auto_min * 60
            last = (self.status["last_vitals"] or {}).get("t", 0)
            # The ring also measures on its own now and then; only fill the gaps.
            if not interval or now - last < interval or now - self._auto_tried_at < interval:
                return
            # While measuring the ring doesn't recognise gestures: wait until it hasn't seen one for
            # a while, so a scheduled measurement never lands in the middle of using it.
            if now - self._last_raw_burst < AUTO_MEASURE_QUIET_S:
                return
            self._auto_tried_at = now
        self.status["measuring"], self._measure_at = "spo2", now
        self.log("开始测量血氧" + ("" if "measure_spo2" in pending else "（定时）") + "，约 30 秒，保持手指不动")
        await self._sync_factory(send)
        await send(ring.measure_request())

    async def _maybe_lamp(self, send, pending: list[str]):
        mode = self._effective_lamp()
        now = time.time()
        if self._lamp_running and now - self._lamp_at > LAMP_RUN_MAX_S:
            self._lamp_running = None  # its "done" never came
        if mode == "pulse" and now - self._pulse_at > PULSE_RENEW_S:
            await send(ring.pulse_light(True))
            self._pulse_at = now
        # An explicit selection away from pulse must always send the stop opcode. The local
        # timestamp can be empty after reconnect/restart even though the ring kept blinking.
        elif mode != "pulse" and (self._pulse_at or "lamp" in pending):
            await send(ring.pulse_light(False))
            self._pulse_at = 0.0
        if mode in ("steady", "pulse"):
            mode = "off"  # the ring keeps those lit by itself: no measurements needed
        if mode == "off" or self.status["measuring"]:
            if "lamp" in pending and mode == "off" and self._lamp_running:
                await send(ring.hr_measure_stop())  # a red run ends by itself within ~30 s
            if mode == "off":
                self._lamp_running = None
            return
        if self._lamp_running:
            return
        red = mode == "red" or (mode == "mixed" and self._lamp_next_red)
        self._lamp_next_red = not red
        self._lamp_running, self._lamp_at = ("red" if red else "green"), now
        await send(ring.measure_request() if red else ring.hr_measure_request(LAMP_GREEN_S))

    def _finish_hr(self):
        self.status["measuring"] = False
        self._coin_wake()  # the ring's light and sensor can go back to the coin mode
        if not self._hr_readings:
            self.log("心率测量结束，没有拿到结果（戒指没戴好？）")
            return
        bpm = round(sum(self._hr_readings) / len(self._hr_readings))
        self.status["last_hr_measure"] = {"t": time.time(), "bpm": bpm}
        self.store.put("last_hr_measure", self.status["last_hr_measure"])
        self.log(f"心率 {bpm} bpm（{len(self._hr_readings)} 次读数的平均）")
        self._hr_readings = []

    def _on_notify(self, data: bytes):
        self._last_any_rx = time.time()
        accel = ring.parse_accel(data)
        if accel is not None:
            now = time.time()
            self._accel.append((now, *accel))
            self._coin_sample(now, accel)
            if self._trial is not None:
                self._trial["accel"].append((now, *accel))
            self._accel_event.set()
            pid, cos = posture.classify(accel, self.config.postures)
            name = next((p["name"] for p in self.config.postures if p["id"] == pid), None)
            self.status["posture"] = {"id": pid, "name": name, "cos": round(cos, 2), "vec": list(accel), "t": now}
            return
        battery = ring.parse_battery(data)
        if battery is not None:
            print(f"battery packet {data[:4].hex()}", flush=True)
            self._on_battery(*battery, time.time())
            return
        if data[0] in self._collect_cmds:
            self._collected.append(data)
            self._last_rx = time.time()
            return
        vitals = ring.parse_vitals(data)
        if vitals is not None:
            self.store.add_vitals(vitals)
            self.status["last_vitals"] = self.store.last_vitals()
            self.status["measuring"] = False
            self._coin_wake()
            self.log(f"血氧 {vitals.spo2}%（心率 {vitals.hr}，血压 {vitals.systolic}/{vitals.diastolic}，疲劳 {vitals.fatigue}）")
        if data[0] in (ring.EVT_MEASURE_DONE, ring.EVT_HR_MEASURE_DONE) and self._lamp_running:
            self._lamp_running = None
            if self._wake:
                self._wake.set()  # start the next run at once
        if data[0] == ring.EVT_MEASURE_DONE and self.status["measuring"] == "spo2":
            self.status["measuring"] = False
            self._coin_wake()
            self.log("血氧测量结束，没有拿到结果（戒指没戴好？）")
        reading = ring.parse_hr_reading(data)
        if reading is not None:  # our heart-rate measurement, or one the ring started on its own
            self.store.add_hr([reading])
            self.status["live_hr"], self.status["live_hr_at"] = reading.value, time.time()
            if self.status["measuring"] == "hr":
                self._hr_readings.append(reading.value)
        elif data[0] == ring.EVT_HR_MEASURE_DONE and self.status["measuring"] == "hr":
            self._finish_hr()
        steps = ring.parse_today_steps(data)
        if steps is not None:
            self.status["today_steps"] = steps
        hr = ring.parse_live_hr(data)
        if hr is not None:
            self.status["live_hr"], self.status["live_hr_at"] = hr, time.time()

    async def _fetch(self, send, cmd: int, days_ago: int, also: tuple[int, ...] = (), last=None) -> list[bytes]:
        """last: recognises the reply's final packet. Replies that have one are paced slowly by the
        ring (temperature: ~10 s a day, with pauses), and a request sent before the previous reply
        is over gets its answer late or not at all, so wait for that packet rather than for silence."""
        self._collect_cmds, self._collected = {cmd, *also}, []
        await send(ring.history_request(cmd, days_ago))
        t0 = time.time()
        quiet = FETCH_STALL_S if last else 1.5
        while time.time() - t0 < 45:
            await asyncio.sleep(0.2)
            if last and any(last(p) for p in self._collected):
                break
            if self._collected and time.time() - self._last_rx > quiet:
                break
            if not self._collected and time.time() - t0 > 12:
                break
        got, self._collect_cmds = self._collected, set()
        print(f"fetch {cmd:02x} -{days_ago}: {len(got)} packets in {time.time() - t0:.1f}s"
              + ("" if not last else " complete" if any(last(p) for p in got) else " INCOMPLETE"), flush=True)
        return got

    async def _sync(self, send, full: bool):
        self.status["syncing"] = True
        try:
            days = range(MAX_HISTORY_DAYS) if full else range(2)
            hr_n = steps_n = sleep_n = temp_n = empty = 0
            for d in days:
                hr = ring.parse_hr_history(await self._fetch(send, ring.CMD_HR_HISTORY, d))
                packets = await self._fetch(send, ring.CMD_STEPS_HISTORY, d, also=(ring.EVT_SLEEP_HISTORY,))
                steps = ring.parse_steps_history(packets)
                sleep = ring.parse_sleep_history(packets)
                # A late reply to an earlier request may still be arriving: keep only the asked-for day.
                lo, hi = health.day_bounds((dt.date.today() - dt.timedelta(days=d)).isoformat())
                in_day = lambda t: lo <= t < hi  # noqa: E731
                end = lambda p: ring.is_temp_end(p) and in_day(ring.ring_to_epoch(ring.u32(p, 1)))  # noqa: E731
                # A posture probe (50 01) mid-reply makes the ring drop the rest of it: ask once more.
                for _ in range(2):
                    packets = await self._fetch(send, ring.CMD_TEMP_HISTORY, d, last=end)
                    if any(end(p) for p in packets):
                        break
                temp = [r for r in ring.parse_temp_history(packets) if in_day(r.t)]
                hr_n += self.store.add_hr(hr)
                steps_n += self.store.add_steps(steps)
                sleep_n += self.store.add_sleep(sleep)
                temp_n += self.store.add_temp(temp)
                print(f"sync day -{d}: hr {len(hr)} steps {len(steps)} sleep {len(sleep)} temp {len(temp)}", flush=True)
                empty = empty + 1 if not (hr or steps or sleep or temp) else 0
                if full and empty >= 2:
                    break
            self.status["last_sync"] = time.time()
            self.store.put("last_sync", self.status["last_sync"])
            self.log(f"同步完成：心率 {hr_n} 个点，步数 {steps_n} 分钟，睡眠 {sleep_n} 分钟，体温 {temp_n} 条")
        finally:
            self.status["syncing"] = False

    # ---- HID side ----
    def _hid_loop(self):
        while not self._stop.is_set():
            if self.input_device != "ring":
                self.status["hid"] = False
                self._stop.wait(0.5)
                continue
            infos = [d for d in hid.enumerate(ring.HID_VID, ring.HID_PID) if d.get("product_string") == ring.RING_NAME]
            if not infos:
                self.status["hid"] = False
                time.sleep(1)
                continue
            dev = hid.device()
            try:
                # hidapi opens devices exclusively on macOS, so the fake swipe never reaches the cursor.
                dev.open_path(infos[0]["path"])
                self.status["hid"] = True
                touching = False
                while not self._stop.is_set():
                    data = dev.read(64, 300)
                    self._run(self.engine.tick(time.time()), None)
                    self._poll_music()
                    if not data or len(data) < 2:
                        continue
                    down = data[1] == TOUCH_DOWN
                    if down and not touching:
                        self._on_burst(time.time())
                    touching = down
            except OSError:
                self.status["hid"] = False
                time.sleep(1)
            finally:
                dev.close()

    def _on_burst(self, now: float):
        kb, ptr, locked = seconds_since(KEYBOARD_EVENTS), seconds_since(POINTER_EVENTS), screen_inactive()
        outcome = self._handle_burst(now, kb, ptr, locked)
        print(f"burst {outcome} handled in {time.time() - now:.2f}s", flush=True)
        self._record_burst(now, kb, ptr, locked, outcome)

    def _handle_burst(self, now: float, kb: float, ptr: float, locked: bool) -> str:
        self._diag = {}
        if self.config.enabled:
            try:
                self._diag["front"] = shortcuts.frontmost_bundle() or ""
            except Exception:
                pass
        outcome = self._handle_burst_inner(now, kb, ptr, locked)
        if outcome not in ("off", "echo", "knob") and not outcome.startswith(("gesture", "trial_")):
            self._note_event("blocked", outcome, keep=True)
        return outcome

    def _note_event(self, stage: str, detail: str, keep: bool = False):
        """Last gesture's fate, for the live readings page. keep: don't overwrite a more specific
        detail already set for this burst."""
        ev = self.status.get("gesture_event")
        if keep and ev and ev.get("burst") == self._burst_seq and ev["stage"] == stage:
            return
        self.status["gesture_event"] = {"t": time.time(), "stage": stage, "label": EVENT_TEXT[stage],
                                        "detail": detail, "burst": self._burst_seq}

    def _handle_burst_inner(self, now: float, kb: float, ptr: float, locked: bool) -> str:
        self._burst_seq += 1
        cfg = self.config.active()
        if self._trial is not None and self._armed.is_set():
            self._trial["bursts"].append((now, self._trial["label"], kb, ptr))
            return "trial_" + self._trial["label"]
        if not self._armed.is_set():
            return "off"
        head_mouse = shortcuts.head_mouse_running()
        airpoint = airpointlink.state()
        if not cfg.enabled and not head_mouse and not airpointlink.wants_ring(airpoint):
            return "off"
        if airpointlink.wants_ring(airpoint) and not self._knob_active:
            handled = self._airpoint_burst(now, kb, locked, airpoint)
            if handled:
                return handled
            if not cfg.enabled:
                return "off"
        if self._knob_active:
            # In volume-knob mode no gesture runs its action; any fresh gesture leaves the mode at
            # once. Only the entering gesture's own repeat burst (inside the merge window) is skipped.
            echo = now - self.engine.last_burst < cfg.merge_s
            self.engine.note_ignored_burst(now)
            if echo:
                return "knob"
            self._knob_stop.set()
            return "knob_exit"
        if head_mouse:
            return self._head_mouse_click(now, kb, locked)
        if cfg.ignore_when_locked and locked:
            self.engine.note_ignored_burst(now)
            self.log("忽略手势（屏幕已锁定或熄屏）")
            return "locked"
        if cfg.ignore_while_typing and kb < cfg.input_quiet_s:
            self.engine.note_ignored_burst(now)
            self.log(f"忽略手势（{kb:.1f} 秒前在打字）")
            return "typing"
        if cfg.ignore_while_pointing and ptr < cfg.pointer_quiet_s:
            self.engine.note_ignored_burst(now)
            self.log(f"忽略手势（{ptr:.1f} 秒前动过鼠标/触控板）")
            return "pointer"
        air = self.airpods.verdict() if cfg.ignore_airpods_down else None
        if air:
            self.engine.note_ignored_burst(now)
            self.log("忽略手势（AirPods 判断你在低头）")
            return "airpods_down"
        # While the AirPods can tell, the head is up: the camera's less certain verdict doesn't count.
        if air is None and cfg.ignore_looking_down and sidelink.looking_down():
            self.engine.note_ignored_burst(now)
            self.log("忽略手势（SideEye 判断你在低头看下面）")
            return "looking_down"
        if cfg.ignore_looking_away and sidelink.not_looking():
            self.engine.note_ignored_burst(now)
            self.log("忽略手势（SideEye 判断你没在看屏幕）")
            return "looking_away"
        self._probe_read, self._probe_vec, self._probe_first = False, None, None
        self._probe_why = ""
        fresh = self.engine.next_action(now) is not None
        if fresh and cfg.mode == "shortcut" and cfg.shortcut_watch_guard:
            arrived = time.monotonic() - max(0.0, time.time() - now)
            if self.watch.ring_motion_verdict(arrived) is False:
                self.engine.note_ignored_burst(now)
                self.log("忽略戒指手势（手表未检测到明显转腕）")
                self._note_event("blocked", "手表未检测到明显转腕")
                return "watch_motion"
        if fresh and self._posture_matters() and self.status["connected"]:
            self._note_event("probing", "读手的姿态")
        pose = self._probe_posture() if fresh else self.engine.posture
        if self._probe_read and self._probe_vec:
            self._diag.update(probe=self._probe_why or "ok", pitch=round(posture.finger_pitch(self._probe_vec)),
                              g=round(math.sqrt(sum(c * c for c in (self._probe_first or self._probe_vec))) / posture.G, 2))
        elif self._probe_why:
            self._diag["probe"] = self._probe_why
        self._diag["posture"] = pose or ""
        if pose and fresh:
            self._note_event("recognized", next((p["name"] for p in cfg.postures if p["id"] == pose), pose))
        if cfg.ignore_hand_down and self._probe_read and self._probe_vec and posture.hand_down(self._probe_vec):
            self.engine.note_ignored_burst(now)
            self.log(f"忽略手势（手指朝下 {-posture.finger_pitch(self._probe_vec):.0f}°，像是在放下手）")
            return "hand_down"
        if cfg.ignore_hand_down and self._probe_first and posture.swinging(self._probe_first):
            self.engine.note_ignored_burst(now)
            self.log("忽略手势（手在用力甩动，不像是在做手势）")
            return "swing"
        act = self.engine.next_action(now, pose)
        if act is not None:  # a fresh gesture, not the echo half of the previous one
            if not cfg.max_count(pose):
                self.engine.note_ignored_burst(now)
                if not cfg.uses_posture():
                    self.log(f"收到手势，但{MODES[cfg.mode]}没有给任何次数分配动作")
                elif pose is None and self._probe_why in UNCLEAR_REASONS:
                    self.log(f"收到手势，但{UNCLEAR_REASONS[self._probe_why]}，不执行")
                    self._note_event("blocked", UNCLEAR_REASONS[self._probe_why])
                    return "unclear:" + self._probe_why
                elif pose is None:
                    self.log("收到手势，但没认出手的姿态（可以在“姿态”页重录）")
                else:
                    name = next(p["name"] for p in cfg.postures if p["id"] == pose)
                    self.log(f"收到手势（{name}），但{MODES[cfg.mode]}里这个姿态没设动作")
                return "unmapped"
            # Only media actions care whether music is playing; app switching and shortcuts never do.
            # Checked before the storm guard so gestures blocked here don't count as a flurry.
            # Play/pause is exempt: it has to work while paused, that's how playback resumes.
            if act in MEDIA_ACTIONS and act != "play_pause" and cfg.only_while_playing and not self._music_recent(now):
                self.engine.note_ignored_burst(now)
                self.log(f"忽略手势（{describe(act)}：Mac 没在放音乐）")
                return "no_music"
            target = TARGET_APPS.get(act.split("_")[0]) if act in KEY_ACTIONS else None
            if target and cfg.only_in_target_app:
                front = shortcuts.frontmost_bundle()
                if front and front not in target:
                    self.engine.note_ignored_burst(now)
                    self.log(f"忽略手势（{describe(act)}：前台是 {front.split('.')[-1]}，不是视频 / PPT 软件）")
                    return "wrong_app"
            was_paused = now < self.storm.paused_until
            if cfg.storm_guard and self.storm.record(now, cfg.storm_pause_s):
                self.engine.note_ignored_burst(now)
                if not was_paused:
                    self.log(f"短时间内信号太多，手势暂停 {int(cfg.storm_pause_s)} 秒（控制台或菜单栏可立即恢复）")
                return "storm"
        actions, count = self.engine.on_burst(now, pose)
        self._gesture_posture = self.engine.posture
        if count:
            self.status["last_gesture"] = {"t": now, "count": count, "posture": self.engine.posture}
        self._run(actions, count)
        if not count:
            return "echo"  # merged into the previous gesture (or cooldown)
        return f"gesture{count}" + (f":{self.engine.posture}" if self.engine.posture else "")

    def _head_mouse_click(self, now: float, kb: float, locked: bool) -> str:
        """While AirPodMouse steers the cursor, a gesture is a left click and replaces the mode's actions."""
        ptr = shortcuts.head_mouse_hand_idle()
        echo = now - self.engine.last_burst < self.config.active().merge_s
        self.engine.note_ignored_burst(now)
        if echo:
            return "echo"
        if locked:
            return "locked"
        if min(kb, ptr) < HAND_BUSY_S:  # typing and trackpad swipes fire the ring; a stray click does damage
            self.log(f"忽略点击（{min(kb, ptr):.1f} 秒前在用键盘或鼠标）")
            return "hand_busy"
        shortcuts.click_left()
        self._diag.update(action="click", ok=1)
        self._note_event("done", "左键点击")
        return "gesture_click"

    def _on_watch_trigger(self, gesture_id: str, score: float, margin: float):
        """A recorded MPU-6050 motion executes its own watch-only action binding."""
        if self.input_device != "watch" or not self.watch.settings["enabled"]:
            return False
        gesture = self.watch.gesture(gesture_id)
        if gesture is None:
            return False
        mode = self.watch.settings["mode"]
        self.log(f"手表动作匹配：“{gesture['name']}” 分数 {score:.3f}，领先 {margin:.3f}，模式 {MODES[mode]}")
        now = time.time()
        kb, ptr, locked = seconds_since(KEYBOARD_EVENTS), seconds_since(POINTER_EVENTS), screen_inactive()
        guards = self.watch.settings["guards"]
        self._burst_seq += 1
        self._diag = {"score": round(score, 3), "margin": round(margin, 3), "gesture": gesture["name"]}
        if guards["locked"] and locked:
            self._note_event("blocked", "locked", keep=True)
            self.log("忽略手表手势（屏幕已锁定或熄屏）")
            return False
        if guards["typing"] and kb < guards["typing_quiet_s"]:
            self._note_event("blocked", "typing", keep=True)
            self.log(f"忽略手表手势（{kb:.1f} 秒前在打字）")
            return False
        if guards["pointer"] and ptr < guards["pointer_quiet_s"]:
            self._note_event("blocked", "pointer", keep=True)
            self.log(f"忽略手表手势（{ptr:.1f} 秒前动过鼠标/触控板）")
            return False
        air = self.airpods.verdict() if guards["airpods_down"] else None
        if air or (air is None and guards["looking_down"] and sidelink.looking_down()):
            self._note_event("blocked", "airpods_down" if air else "looking_down", keep=True)
            self.log("忽略手表手势（判断你在低头）")
            return False
        if guards["looking_away"] and sidelink.not_looking():
            self._note_event("blocked", "looking_away", keep=True)
            self.log("忽略手表手势（判断你没在看屏幕）")
            return False
        act = gesture["actions"].get(mode, "none")
        if act == "none":
            self._note_event("blocked", "unmapped", keep=True)
            self.on_hud(f"手表“{gesture['name']}”在当前模式未绑定动作")
            self.log(f"收到手表手势“{gesture['name']}”，但{MODES[mode]}里还没有绑定指令")
            return False
        if act == "knob":
            self._note_event("blocked", "unsupported", keep=True)
            self.log("手表手势不能执行“转手腕调音量”：这个动作依赖戒指测试模式")
            return False
        if act in MEDIA_ACTIONS and act != "play_pause" and guards["only_while_playing"] and not self._music_recent(now):
            self._note_event("blocked", "no_music", keep=True)
            self.log(f"忽略手表手势（{describe(act)}：Mac 没在放音乐）")
            return False
        self._note_event("recognized", gesture["name"])
        self.status["last_gesture"] = {"t": now, "count": 1, "posture": None, "source": "watch", "gesture": gesture["name"]}
        self._gesture_posture = None
        try:
            delivered = self._run([act], 1, source="手表", detail=gesture["name"], no_toggle=True)
        except Exception as exc:
            self.log(f"手表手势执行失败：{gesture['name']} → {act}: {exc}")
            self._note_event("failed", str(exc), keep=True)
            raise
        return delivered is not False

    def _record_burst(self, now: float, kb: float, ptr: float, locked: bool, outcome: str):
        """One CSV row per raw burst, for tuning: what the ring sent, what the probe read, what the
        rules made of it and whether the action went out. Only features, never raw streams."""
        gap = now - self._last_raw_burst if self._last_raw_burst else -1
        self._last_raw_burst = now
        d = self._diag
        try:
            if BURSTS_CSV.exists() and BURSTS_CSV.stat().st_size > BURSTS_CSV_MAX:
                BURSTS_CSV.replace(BURSTS_CSV.with_suffix(".old.csv"))  # keep one previous file
            if BURSTS_CSV.exists():
                with BURSTS_CSV.open() as f:
                    if f.readline().strip() != BURST_FIELDS:  # older layout: set it aside, start fresh
                        BURSTS_CSV.replace(BURSTS_CSV.with_name("bursts_v1.csv"))
            new = not BURSTS_CSV.exists()
            front = d.get("front") or ""
            with BURSTS_CSV.open("a") as f:
                if new:
                    f.write(BURST_FIELDS + "\n")
                f.write(f"{time.strftime('%H:%M:%S', time.localtime(now))},{now:.3f},{gap:.3f},{min(kb, 999):.2f},"
                        f"{min(ptr, 999):.2f},{int(locked)},{self.config.state},{outcome},{front},{d.get('probe', '')},"
                        f"{d.get('pitch', '')},{d.get('g', '')},{d.get('posture', '')},{d.get('action', '')},"
                        f"{d.get('ok', '')}\n")
        except OSError:
            pass

    def _start_knob(self) -> str:
        if self._knob_active:
            return "旋钮已经在调了"
        if not self.status["connected"]:
            return "旋钮没启动：戒指没连上"
        self._knob_active = True
        self._knob_stop.clear()
        self._knob_started = self._knob_moved_at = time.time()
        threading.Thread(target=self._knob_session, name="knob", daemon=True).start()
        return "进入音量调节（转手腕调，再做一次手势退出）"

    def _knob_session(self):
        """Volume-knob mode, until the next gesture or 30s without turning (see _handle_burst).

        "step" (default): each deliberate wrist turn is one fixed step (posture.StepKnob), so the
        volume never depends on reading an exact angle. "continuous": with palm-down / palm-up
        recorded, palm down = 0% and knob_full_deg of turn = knob_max; without them, knob_gain %
        per degree from the starting angle. Either way readings taken mid-motion are skipped and
        the volume only starts following once the wrist has moved, so entering never makes it jump."""
        try:
            vol0 = get_volume()
            if vol0 is None:
                self.on_hud("当前输出设备不能调音量")
                return
            cfg = self.config
            vecs = {p["id"]: p["vec"] for p in cfg.postures}
            down, up = vecs.get("p1"), vecs.get("p2")
            absolute = bool(down and up)
            stepped = cfg.knob_style == "step"
            asked = time.time()
            self._open_factory(KNOB_MAX_S)
            if stepped:
                hint = f"往掌心朝上转一下 +{cfg.knob_step}%，反方向 −{cfg.knob_step}%"
            else:
                hint = f"朝下 0% · 朝上 {cfg.knob_max}%" if absolute else "转手腕调"
            self.on_hud(f"音量调节中（{vol0}%）：{hint}，再做一次手势退出")
            if not self._wait_accel(asked, POSTURE_PROBE_S + 0.5):
                self.on_hud("没读到手腕角度，再试一次")
                return
            start = self._accel[-1][1:]
            seen = self._accel[-1][0]
            started = time.time()
            vol, reason, last = vol0, "超时", start
            if absolute:  # turning toward the recorded palm-up posture raises the volume
                sign = 1 if posture.roll_angle(down, up) >= 0 else -1
            else:
                sign = -1 if cfg.knob_invert else 1
            knob = posture.StepKnob(start, sign) if stepped else None
            while time.time() - started < KNOB_MAX_S:
                if self._knob_stop.is_set():
                    reason = "手势退出"
                    break
                if time.time() - self._knob_moved_at > KNOB_IDLE_EXIT_S:
                    reason = f"{KNOB_IDLE_EXIT_S:.0f} 秒没转动"
                    break
                if not self._wait_accel(seen, 0.5):
                    continue
                seen = self._accel[-1][0]
                cur = self._accel[-1][1:]
                if knob is not None:
                    step = knob.feed(cur)
                    if not step:
                        continue
                    self._knob_moved_at = time.time()
                    target = max(0, min(cfg.knob_max, vol + step * cfg.knob_step))
                    if target != vol:
                        vol = target
                        set_volume(vol)
                    edge = "（上限）" if vol == cfg.knob_max and step > 0 else "（已静音）" if vol == 0 and step < 0 else ""
                    self.on_hud(f"音量 {vol}%{edge}")
                    continue
                # A reading taken while the hand moves points away from gravity: skip it rather
                # than let one jolt swing the volume.
                if not posture.still(cur):
                    continue
                # Movement is judged in degrees against the last applied wrist direction, not in
                # volume: tremor shouldn't count as turning.
                if posture.angle_between(cur, last) < KNOB_DEADBAND_DEG:
                    continue
                last, self._knob_moved_at = cur, time.time()
                if absolute:
                    target = round(cfg.knob_max * posture.knob_level(cur, down, up, cfg.knob_full_deg))
                else:
                    target = round(vol0 + cfg.knob_gain * sign * posture.roll_angle(start, cur))
                target = max(0, min(cfg.knob_max, target))
                # Hysteresis: a 1% wobble near a boundary isn't worth a volume change, except to
                # land exactly on silence or the maximum.
                if abs(target - vol) >= KNOB_HYST_PCT or (target != vol and target in (0, cfg.knob_max)):
                    vol = target
                    set_volume(vol)
                    self.on_hud(f"音量 {vol}%")
            self.on_hud(f"音量 {vol}%（已退出调节）")
            self.log(f"音量调节：{vol0}% → {vol}%（{time.time() - started:.0f} 秒，{reason}）")
        finally:
            self._close_factory()
            self._knob_active = False

    def _poll_music(self):
        now = time.time()
        if now - self._music_polled >= MUSIC_POLL_S:
            self._music_polled = now
            if music_playing():
                self._music_at = now

    def _music_recent(self, now: float) -> bool:
        # Players go quiet for a moment while switching tracks, and the second gesture of a
        # sequence ("back to previous") must not be blocked by that gap.
        if self.engine.count and now - self.engine.last_gesture <= self.config.active().gap_s:
            return True
        if music_playing():
            self._music_at = now
        return now - self._music_at <= MUSIC_GRACE_S

    def _run(self, actions: list[str], count: int | None, source: str = "戒指", detail: str | None = None,
             no_toggle: bool = False) -> bool:
        if not actions:
            if count:
                self.log(f"手势 ×{count}")
            return False
        results = [self._execute(act, no_toggle) for act in actions]
        label = " → ".join(r[0] for r in results)
        ok = all(r[1] for r in results)
        self._diag.update(action="+".join(actions), ok=int(ok))
        self._note_event("done" if ok else "failed", label)
        if not ok:
            self.on_hud(label)  # a silent failure would look like the ring didn't register
        name = detail or next((p["name"] for p in self.config.postures if p["id"] == self._gesture_posture), None)
        where = f"“{name}”" if name else ""
        if detail:
            self.log(f"{source}手势“{detail}” → {label}")
        else:
            self.log(f"{source}手势 ×{count}{where} → {label}" if count else f"执行 {label}")

        return ok

    def _perform(self, act: str) -> str:
        return self._execute(act)[0]

    def _execute(self, act: str, no_toggle: bool = False) -> tuple[str, bool]:
        """(log label, whether it actually went out)."""
        scroll = {"scroll_up": (3, "向上滚动"), "scroll_down": (-3, "向下滚动")}.get(act)
        if scroll or act in MEDIA_ACTIONS or act in KEY_ACTIONS or act.startswith("keys:"):
            self.status["accessibility"] = shortcuts.can_post_events()
            if not self.status["accessibility"]:
                return f"{scroll[1] if scroll else describe(act)} 没发出去：HCI Pro 没有“辅助功能”权限，系统会直接丢掉按键", False
        if scroll:
            lines, label = scroll
            ok = shortcuts.scroll_lines(lines)
            return label if ok else f"{label}（发送失败）", ok
        if act in MEDIA_ACTIONS:
            presses = self.config.prev_presses if act == "prev" else 1
            for index in range(presses):
                if index:
                    time.sleep(0.15)
                press_media_key(MEDIA_KEYS[act])
            return describe(act), True
        if act in KEY_ACTIONS:
            ok = bool(shortcuts.send_combo(KEY_ACTIONS[act]))
            return describe(act) + ("" if ok else "（按键无法识别）"), ok
        if act == "knob":
            label = self._start_knob()
            return label, self._knob_active
        if act == "cycle":
            target = shortcuts.next_in_cycle(self.config.apps, shortcuts.frontmost_app())
            if not target:
                return "常用软件列表是空的", False
            ok = bool(shortcuts.activate(target))
            return f"切换到 {shortcuts.app_name(target, self._apps())}" + ("" if ok else "（打开失败）"), ok
        if act.startswith("app:"):
            # 戒指：滑一次打开，再滑一次回到原来那个软件（切换）。
            # 手表手势更刻意，重复一次通常是想再打开/回到前台，所以不来回切，
            # 否则“打开 → 立刻返回”看起来就像手势没生效。
            if no_toggle:
                target, back = act[4:], False
            else:
                target, back = shortcuts.toggle_target(act[4:], shortcuts.apps_by_activation() or shortcuts.apps_by_window_order())
            ok = bool(shortcuts.activate(target))
            return f"{'回到' if back else '打开'} {shortcuts.app_name(target, self._apps())}" + ("" if ok else "（失败）"), ok
        if act.startswith("keys:"):
            ok = bool(shortcuts.send_combo(act[5:]))
            return f"快捷键 {act[5:]}" + ("" if ok else "（无法识别）"), ok
        return f"{describe(act)}（不支持的动作，没执行）", False

    def _apps(self) -> list[dict]:
        # Scanning /Applications takes ~100ms; names only matter for log lines, so cache them.
        if not self._app_cache:
            self._app_cache = shortcuts.installed_apps()
        return self._app_cache
