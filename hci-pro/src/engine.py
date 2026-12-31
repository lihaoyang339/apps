"""Gesture sequence engine: turns raw swipe bursts into configured actions.

The ring cannot tell gestures apart (every gesture is the same canned swipe), so the only
signal is how many gestures arrive in quick succession, plus (optionally) the hand's posture.

Actions are plain strings: a key of ACTIONS, "app:<bundle id>" (bring that app to the front)
or "keys:<combo>" (send a shortcut such as "cmd+shift+KeyT", keys named like KeyboardEvent.code).
"""
from dataclasses import asdict, dataclass, field, replace

ACTIONS = {
    "none": "不执行",
    "next": "下一首",
    "prev": "上一首",
    "play_pause": "播放 / 暂停",
    "vol_up": "音量 +",
    "vol_down": "音量 -",
    "mute": "静音",
    "video_next": "下一条视频",
    "video_prev": "上一条视频",
    "video_pause": "暂停 / 继续",
    "video_like": "点赞",
    "ppt_next": "下一页",
    "ppt_prev": "上一页",
    "cycle": "切换到下一个常用软件",
    "knob": "转手腕调音量",
}
MEDIA_ACTIONS = ("next", "prev", "play_pause", "vol_up", "vol_down", "mute")
# Actions that are just a key press in the app in front (short-video sites/apps: arrows, space,
# Z to like as on Douyin; slides: arrows work in Keynote, PowerPoint and browser decks).
KEY_ACTIONS = {
    "video_next": "ArrowDown", "video_prev": "ArrowUp", "video_pause": "Space", "video_like": "KeyZ",
    "ppt_next": "ArrowRight", "ppt_prev": "ArrowLeft",
}
MODES = {"music": "音乐模式", "video": "刷视频模式", "ppt": "PPT 模式", "shortcut": "快捷键模式"}
# Actions offered per mode (UI menus); any valid action still works if stored.
MODE_ACTIONS = {
    "music": ("next", "prev", "play_pause", "vol_up", "vol_down", "mute", "knob"),
    "video": ("video_next", "video_prev", "video_pause", "video_like", "knob"),
    "ppt": ("ppt_next", "ppt_prev"),
    "shortcut": ("app", "keys", "cycle", "knob", *MEDIA_ACTIONS),
}
# What the console / menu bar mode switch steps through: every mode, then gestures off.
STATES = {"music": "音乐模式", "video": "刷视频模式", "ppt": "PPT 模式", "shortcut": "快捷键模式", "off": "手势已关闭"}
# Short names next to the menu bar icon.
STATE_SHORT = {"music": "音乐", "video": "视频", "ppt": "PPT", "shortcut": "快捷键", "off": ""}
UNDO = {"next": "prev", "prev": "next", "play_pause": "play_pause", "vol_up": "vol_down",
        "vol_down": "vol_up", "mute": "mute"}
MIN_MERGE_S = 2.0
MAX_GESTURES = 3  # nobody does four in a row
DEFAULT_POSTURES = (
    {"id": "p1", "name": "掌心朝下", "vec": None},
    {"id": "p2", "name": "掌心朝上", "vec": None},
    {"id": "p3", "name": "手侧立", "vec": None},
)
EMPTY_MAPPING = {str(n): "none" for n in range(1, MAX_GESTURES + 1)}
# Timing and guard settings each mode keeps on its own (in GestureConfig.mode_settings).
PROFILE_KEYS = (
    "merge_s", "gap_s", "cooldown_s",
    "ignore_while_typing", "input_quiet_s", "ignore_while_pointing", "pointer_quiet_s", "ignore_looking_away", "ignore_looking_down", "ignore_airpods_down",
    "ignore_when_locked", "storm_guard", "storm_pause_s", "ignore_hand_down", "only_in_target_app",
)
# Switching apps / flipping slides should be instantly repeatable; rapid use is normal there.
FAST_DEFAULTS = {"cooldown_s": 0.0, "storm_guard": False}
# Modes that fire the moment a gesture arrives. Only the ring's own echo burst (merge_s) is still
# swallowed, or one gesture would run twice.
RAW_MODES = ("shortcut",)
# Where the shortcut mode's guards start. They used to be forced to these values whatever was stored,
# so stored values are replaced once (own_guards) rather than suddenly taking effect.
RAW_PROFILE = {"cooldown_s": 0.0, "ignore_when_locked": False, "storm_guard": False, "ignore_hand_down": False,
               "only_in_target_app": False}
# Key-press actions land in whatever app is in front; outside these apps they only do damage.
BROWSERS = ("com.google.Chrome", "com.apple.Safari", "com.microsoft.edgemac", "company.thebrowser.Browser",
            "org.mozilla.firefox", "com.brave.Browser", "com.operasoftware.Opera")
TARGET_APPS = {
    "video": (*BROWSERS, "com.bilibili.bilibiliPC", "com.bytedance.douyin.desktop", "com.iqiyi.player",
              "com.tencent.tenvideo", "com.youku.mac", "com.colliderli.iina", "com.apple.QuickTimePlayerX",
              "org.videolan.vlc"),
    "ppt": (*BROWSERS, "com.apple.iWork.Keynote", "com.microsoft.Powerpoint", "com.kingsoft.wpsoffice.mac",
            "com.apple.Preview", "com.bytedance.macos.feishu", "com.electron.lark"),
}
# An app in front that means a mode (auto_mode). Browsers are left out: they serve every mode.
AUTO_MODE_APPS = {
    "video": ("com.bilibili.bilibiliPC", "com.bytedance.douyin.desktop", "com.iqiyi.player", "com.tencent.tenvideo",
              "com.youku.mac", "com.colliderli.iina", "com.apple.QuickTimePlayerX", "org.videolan.vlc"),
    "ppt": ("com.apple.iWork.Keynote", "com.microsoft.Powerpoint"),
}


def auto_mode_for(bundle: str | None) -> str | None:
    return next((m for m, apps in AUTO_MODE_APPS.items() if bundle in apps), None)


# Trials 2026-10-28 had misfires 0.01-0.17s after the mouse moved, real gestures never sooner than
# 0.84s (the hand has to leave the mouse first). What the old hand-busy rule migrates to.
HAND_BUSY_S = 0.5


def _m(**kv) -> dict:
    return {**EMPTY_MAPPING, **{str(k).lstrip("n"): v for k, v in kv.items()}}


# Starting point of each mode: mapping (any posture), posture table (p1 palm down, p2 palm up,
# p3 sideways), whether the posture decides, and response style.
MODE_DEFAULTS = {
    "music": {"mapping": _m(n1="next", n2="prev"), "posture_maps": {}, "use_posture": False, "instant": True},
    "video": {"mapping": _m(n1="video_next"), "use_posture": True, "instant": True, "posture_maps": {
        "p1": _m(n1="video_next"), "p2": _m(n1="video_prev"), "p3": _m(n1="video_pause")}},
    "ppt": {"mapping": _m(n1="ppt_next"), "use_posture": True, "instant": True, "posture_maps": {
        "p1": _m(n1="ppt_next"), "p2": _m(n1="ppt_prev")}},
    "shortcut": {"mapping": _m(n1="cycle"), "posture_maps": {}, "use_posture": False, "instant": False},
}


def valid_action(a) -> bool:
    if not isinstance(a, str):
        return False
    if a.startswith("app:"):
        return len(a) > 4
    if a.startswith("keys:"):
        return len(a) > 5
    return a in ACTIONS


def describe(a: str) -> str:
    if a.startswith("app:"):
        return "打开 / 返回 " + a[4:].split(".")[-1]
    if a.startswith("keys:"):
        return "快捷键 " + a[5:]
    return ACTIONS.get(a, a)
STORM_GESTURES = 5  # this many gestures within STORM_WINDOW_S means the hand is just busy
STORM_WINDOW_S = 60.0


@dataclass
class GestureConfig:
    enabled: bool = True
    mode: str = "music"
    # Per mode: {"mapping", "posture_maps", "use_posture", "instant", <PROFILE_KEYS>}.
    # mapping: gesture count -> action, whatever the hand's posture. With use_posture the posture
    # decides instead: posture_maps[posture id] gives count -> action, and a gesture whose posture
    # isn't recognised does nothing. instant: fire each step at once (a longer sequence first undoes
    # the previous step); otherwise wait gap_s after the last gesture and fire only the final count.
    mode_settings: dict = field(default_factory=dict)
    # Apps that "cycle" rotates through, by bundle id.
    apps: list[str] = field(default_factory=lambda: ["com.google.Chrome", "com.microsoft.Word"])
    # Defaults for PROFILE_KEYS; active() puts the current mode's values on these fields.
    merge_s: float = 2.2  # one gesture can arrive as two bursts 1.2-1.9s apart (never below MIN_MERGE_S)
    gap_s: float = 6.0  # max time between two gestures of one sequence
    cooldown_s: float = 2.0
    ignore_while_typing: bool = True
    input_quiet_s: float = 3.0
    ignore_while_pointing: bool = True
    pointer_quiet_s: float = 2.0
    # SideEye says the head is turned away from the screen. Has no effect while SideEye isn't running.
    ignore_looking_away: bool = True
    # Writing on paper moves the hand like a gesture. Has no effect while SideEye isn't running.
    ignore_looking_down: bool = True
    # The same from the head pitch of worn AirPods. Needs neither SideEye nor a camera.
    ignore_airpods_down: bool = True
    # The ring misfires while you sleep; a locked or dark screen means nobody is at the Mac.
    ignore_when_locked: bool = True
    storm_guard: bool = True
    # Lowering the hand is the ring's most common misfire: right after it the fingers point at the
    # floor (posture.hand_down). Checking costs ~1s per gesture and the LED blinks once.
    ignore_hand_down: bool = True
    # Video / slide keys only while a video site, player or slide app is in front (TARGET_APPS).
    only_in_target_app: bool = True
    storm_pause_s: float = 30.0
    # Follow the app in front: a video app -> video mode, Keynote / PowerPoint -> ppt mode, anything
    # else -> the mode the user last picked.
    auto_mode: bool = True
    shortcut_watch_guard: bool = False
    # Lock the Mac when the ring's signal says the wearer walked away (presence.py).
    away_lock: bool = True
    away_margin: str = "mid"  # near / mid / far: how far away counts as gone
    prev_presses: int = 1  # KuGou steps back once per press; Apple Music needs 2 (restart + back)
    only_while_playing: bool = True
    # Global keyboard hotkey (KeyboardEvent.code names): turns gestures on/off. Modes are only
    # switched in the app.
    hotkey: list = field(default_factory=lambda: ["MetaRight", "AltRight"])
    # Wrist knob ("knob" action). With the palm-down (p1) and palm-up (p2) postures recorded the
    # volume follows the wrist absolutely: palm down = 0%, palm up = knob_max. Otherwise it changes
    # relative to the starting angle by knob_gain % per degree. Never above knob_max either way.
    knob_max: int = 80
    knob_gain: float = 1.0
    # "step": each deliberate wrist turn changes the volume by knob_step (reliable with this
    # sensor); "continuous": the volume follows the wrist angle (needs steadier readings).
    knob_style: str = "step"
    knob_step: int = 5
    knob_full_deg: float = 100.0  # absolute mode: wrist turn from palm down that reaches knob_max
    knob_invert: bool = False
    # Hand postures (recorded gravity directions from the factory-mode accelerometer).
    postures: list = field(default_factory=lambda: [dict(p) for p in DEFAULT_POSTURES])

    def __post_init__(self):
        if not isinstance(self.mode_settings, dict) or set(self.mode_settings) != set(MODES):
            given = self.mode_settings if isinstance(self.mode_settings, dict) else {}
            ids = {p["id"] for p in DEFAULT_POSTURES}
            self.mode_settings = {m: _clean_mode(self, m, given.get(m), ids) for m in MODES}

    @classmethod
    def from_dict(cls, d: dict) -> "GestureConfig":
        known = {k: v for k, v in d.items() if k in cls.__dataclass_fields__}
        cfg = cls(**known)
        cfg.shortcut_watch_guard = cfg.shortcut_watch_guard is True
        cfg.apps = [a for a in cfg.apps if isinstance(a, str) and a] if isinstance(cfg.apps, list) else []
        if cfg.mode not in MODES:
            cfg.mode = "music"
        if not (isinstance(cfg.hotkey, list) and len(cfg.hotkey) <= 4 and all(isinstance(k, str) for k in cfg.hotkey)):
            cfg.hotkey = ["MetaRight", "AltRight"]
        cfg.postures = _clean_postures(cfg.postures)
        if cfg.away_margin not in ("near", "mid", "far"):
            cfg.away_margin = "mid"
        cfg.knob_max = max(10, min(100, int(cfg.knob_max))) if isinstance(cfg.knob_max, (int, float)) else 80
        if cfg.knob_style not in ("step", "continuous"):
            cfg.knob_style = "step"
        if cfg.knob_step not in (2, 5, 10):
            cfg.knob_step = 5
        cfg.knob_full_deg = max(45.0, min(180.0, float(cfg.knob_full_deg))) if isinstance(cfg.knob_full_deg, (int, float)) else 100.0
        given = d.get("mode_settings") if isinstance(d.get("mode_settings"), dict) else _legacy_mode_settings(d)
        ids = {p["id"] for p in cfg.postures}
        cfg.mode_settings = {m: _clean_mode(cfg, m, given.get(m), ids) for m in MODES}
        return cfg

    @property
    def state(self) -> str:
        return self.mode if self.enabled else "off"

    def ms(self, mode: str | None = None) -> dict:
        return self.mode_settings[mode or self.mode]

    def active(self) -> "GestureConfig":
        """This config with the current mode's timing/guard values on the top-level fields."""
        ms = self.ms()
        values = {k: ms[k] for k in PROFILE_KEYS}
        if self.mode in RAW_MODES:
            values["only_while_playing"] = False
        return replace(self, **values)

    def to_dict(self) -> dict:
        return asdict(self)

    def active_mapping(self) -> dict[str, str]:
        return self.ms()["mapping"]

    def is_instant(self) -> bool:
        return self.mode in RAW_MODES or self.ms()["instant"]

    def uses_posture(self) -> bool:
        return self.ms()["use_posture"]

    def mapping_for(self, posture: str | None = None) -> dict[str, str]:
        ms = self.ms()
        if not ms["use_posture"]:
            return ms["mapping"]
        return ms["posture_maps"].get(posture, EMPTY_MAPPING) if posture else EMPTY_MAPPING

    def bound_postures(self) -> set[str] | None:
        """Posture ids with an action in this mode, or None when any posture would do."""
        ms = self.ms()
        if not ms["use_posture"]:
            return None
        bound = {pid for pid, m in ms["posture_maps"].items() if any(v != "none" for v in m.values())}
        return bound or None

    def action_for(self, count: int, posture: str | None = None) -> str:
        return self.mapping_for(posture).get(str(count), "none")

    def max_count(self, posture: str | None = None) -> int:
        mapped = [int(k) for k, v in self.mapping_for(posture).items() if v != "none"]
        return max(mapped, default=0)


def _legacy_mode_settings(d: dict) -> dict:
    """Settings saved before per-mode settings existed: music used the top-level fields, shortcut
    the shortcut_* ones, and one posture switch covered both."""
    enabled = bool(d.get("posture_enabled"))

    def use_posture(maps) -> bool:  # a mode only switches to postures if some posture had actions
        return enabled and isinstance(maps, dict) and any(
            a != "none" for m in maps.values() if isinstance(m, dict) for a in m.values())

    music = {k: d[k] for k in PROFILE_KEYS if k in d}
    shortcut = d.get("shortcut") if isinstance(d.get("shortcut"), dict) else {}
    out = {}
    if "mapping" in d or music:
        maps = d.get("posture_maps") or {}
        out["music"] = {**music, "mapping": d.get("mapping"), "posture_maps": maps,
                        "use_posture": use_posture(maps), "instant": d.get("instant", True)}
    if "shortcut_mapping" in d or shortcut:
        maps = d.get("shortcut_posture_maps") or {}
        out["shortcut"] = {**shortcut, "mapping": d.get("shortcut_mapping"), "posture_maps": maps,
                           "use_posture": use_posture(maps), "instant": d.get("shortcut_instant", False)}
    return out


def _clean_mode(cfg: GestureConfig, mode: str, given, ids: set) -> dict:
    given = given if isinstance(given, dict) else {}
    base = MODE_DEFAULTS[mode]
    out = {
        "mapping": _clean_mapping(given.get("mapping", base["mapping"])),
        "posture_maps": {pid: _clean_mapping(m) for pid, m in
                         (given.get("posture_maps") if isinstance(given.get("posture_maps"), dict) else base["posture_maps"]).items()
                         if pid in ids},
        "use_posture": bool(given.get("use_posture", base["use_posture"])),
        "instant": bool(given.get("instant", base["instant"])),
    }
    fallback = {**{k: getattr(cfg, k) for k in PROFILE_KEYS}, **(FAST_DEFAULTS if mode in ("shortcut", "ppt") else {})}
    for k in PROFILE_KEYS:
        default = fallback[k]
        v = given.get(k, default)
        out[k] = v if type(v) is type(default) or (isinstance(default, float) and isinstance(v, int)) else default
    # The ring repeats each gesture 1.2-1.9s later; a shorter merge window lets that echo through as
    # a second gesture (an app toggle then opens and immediately goes back). It adds no delay.
    out["merge_s"] = max(MIN_MERGE_S, min(3.0, float(out["merge_s"])))
    if "ignore_hand_busy" in given:
        # That rule (input in the last HAND_BUSY_S) became part of the typing and pointer rules: a
        # rule that was off starts at that time, so nothing gets through that the old rules blocked.
        for on, quiet in (("ignore_while_typing", "input_quiet_s"), ("ignore_while_pointing", "pointer_quiet_s")):
            if not out[on]:
                out[on], out[quiet] = True, HAND_BUSY_S
    for quiet in ("input_quiet_s", "pointer_quiet_s"):
        out[quiet] = max(0.0, min(10.0, float(out[quiet])))
    if mode in RAW_MODES:
        if not given.get("own_guards"):
            out.update(RAW_PROFILE)
        out["own_guards"] = True
    return out


def _clean_postures(ps) -> list[dict]:
    given = {p.get("id"): p for p in ps if isinstance(p, dict)} if isinstance(ps, list) else {}
    out = []
    for d in DEFAULT_POSTURES:
        p = given.get(d["id"], {})
        name = p.get("name") if isinstance(p.get("name"), str) and p.get("name").strip() else d["name"]
        vec = p.get("vec")
        vec = [int(c) for c in vec] if isinstance(vec, list) and len(vec) == 3 and any(vec) else None
        out.append({"id": d["id"], "name": name.strip()[:12], "vec": vec})
    return out


def _clean_mapping(m) -> dict[str, str]:
    m = m if isinstance(m, dict) else {}
    return {k: (m.get(k) if valid_action(m.get(k)) else "none") for k in EMPTY_MAPPING}  # drops a stored "4"


class GestureEngine:
    def __init__(self, config: GestureConfig):
        self.config = config
        self.last_burst = -1e9
        self.last_gesture = -1e9
        self.count = 0
        self.executed: str | None = None
        self.cooldown_until = -1e9
        self.posture: str | None = None  # posture the current sequence started in

    def _reset(self, now: float, cooldown: bool):
        self.count = 0
        self.executed = None
        if cooldown:
            self.cooldown_until = now + self.config.active().cooldown_s

    def tick(self, now: float) -> list[str]:
        """Close a sequence whose gap has expired; returns actions for deferred mode."""
        cfg = self.config.active()
        if self.count and now - self.last_gesture > cfg.gap_s:
            out = []
            if not cfg.is_instant() and cfg.action_for(self.count, self.posture) != "none":
                out = [cfg.action_for(self.count, self.posture)]
            self._reset(now, cooldown=bool(out))
            return out
        return []

    def on_burst(self, now: float, posture: str | None = None) -> tuple[list[str], int]:
        """Feed one swipe burst. Returns (actions to run now, gesture count or 0 if not a new gesture)."""
        cfg = self.config.active()
        # The echo burst trails the *start* of its gesture, so the window is anchored there
        # instead of sliding with every burst (which also swallowed quick follow-up gestures).
        merged = now - self.last_burst < cfg.merge_s
        if not merged:
            self.last_burst = now
        if merged or now < self.cooldown_until:
            return [], 0
        out = self.tick(now)
        if not self.count:
            self.posture = posture
        max_n = cfg.max_count(self.posture)
        if max_n == 0:
            return out, 0
        self.count += 1
        self.last_gesture = now
        count = self.count
        act = cfg.action_for(count, self.posture)
        if cfg.is_instant():
            if act != "none":
                if self.executed and self.executed in UNDO:
                    out.append(UNDO[self.executed])
                out.append(act)
                self.executed = act
            if count >= max_n:
                self._reset(now, cooldown=True)
        elif count >= max_n:
            if act != "none":
                out.append(act)
            self._reset(now, cooldown=True)
        return out, count

    def next_action(self, now: float, posture: str | None = None) -> str | None:
        """Action the next gesture would map to; None if this burst is an echo or in cooldown."""
        cfg = self.config.active()
        if now - self.last_burst < cfg.merge_s or now < self.cooldown_until:
            return None
        ongoing = self.count and now - self.last_gesture <= cfg.gap_s
        return cfg.action_for(self.count + 1, self.posture) if ongoing else cfg.action_for(1, posture)

    def note_ignored_burst(self, now: float):
        # A burst ignored because the user was typing still starts a merge window,
        # so its echo burst is not mistaken for a fresh gesture.
        if now - self.last_burst >= self.config.active().merge_s:
            self.last_burst = now


class StormGuard:
    """Pauses gestures after a flurry of swipes: deliberate use is 1-2 gestures per song change."""

    def __init__(self):
        self.gestures: list[float] = []
        self.paused_until = -1e9

    def record(self, now: float, pause_s: float = 30.0) -> bool:
        """Count one gesture (echo bursts already filtered out); True if gestures are paused."""
        if now < self.paused_until:
            return True
        self.gestures = [t for t in self.gestures if now - t <= STORM_WINDOW_S] + [now]
        if len(self.gestures) >= STORM_GESTURES:
            self.paused_until = now + pause_s
            self.gestures.clear()
        return now < self.paused_until

    def reset(self):
        self.paused_until = -1e9
        self.gestures.clear()
