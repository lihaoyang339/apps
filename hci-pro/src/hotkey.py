"""Global hotkey (e.g. right ⌘ + right ⌥) detected by polling key state: needs no permission.

Fires when the combo is pressed and then released without any other key in between, so using
the same modifiers for ordinary shortcuts (⌘⌥Esc ...) never triggers it.
"""
import threading
import time

import Quartz

from shortcuts import KEYCODES

STATE = Quartz.kCGEventSourceStateHIDSystemState
# Resolved once here: pyobjc's lazy lookup isn't thread-safe, and two watcher threads hitting
# Quartz.<name> for the first time at once raised KeyError and killed one of them.
_flags_state = Quartz.CGEventSourceFlagsState
_key_state = Quartz.CGEventSourceKeyState
_seconds_since = Quartz.CGEventSourceSecondsSinceLastEventType
_KEY_DOWN = Quartz.kCGEventKeyDown
MODIFIER_CODES = {
    "MetaLeft": 55, "MetaRight": 54, "AltLeft": 58, "AltRight": 61,
    "ShiftLeft": 56, "ShiftRight": 60, "ControlLeft": 59, "ControlRight": 62,
}
# Device-dependent bits in the modifier flags tell left and right apart. Per-key state can't:
# CGEventSourceKeyState reports the left key's code for either side, so modifiers use flags only.
DEVICE_FLAGS = {
    "MetaLeft": 0x08, "MetaRight": 0x10, "AltLeft": 0x20, "AltRight": 0x40,
    "ShiftLeft": 0x02, "ShiftRight": 0x04, "ControlLeft": 0x01, "ControlRight": 0x2000,
}
CODES = {**MODIFIER_CODES, **KEYCODES}
NAMES = {
    "MetaLeft": "左⌘", "MetaRight": "右⌘", "AltLeft": "左⌥", "AltRight": "右⌥",
    "ShiftLeft": "左⇧", "ShiftRight": "右⇧", "ControlLeft": "左⌃", "ControlRight": "右⌃",
}
POLL_S = 0.015  # option taps while holding ⌘ last ~70-100ms
STABLE_POLLS = 2


def valid_combo(combo) -> bool:
    return isinstance(combo, list) and 0 < len(combo) <= 4 and all(k in CODES for k in combo)


def describe(combo: list[str]) -> str:
    return " + ".join(NAMES.get(k, k.replace("Key", "").replace("Digit", "")) for k in combo) if combo else "未设置"


def _down(key: str, flags: int) -> bool:
    if key in DEVICE_FLAGS:
        return bool(flags & DEVICE_FLAGS[key])
    return bool(_key_state(STATE, CODES[key]))


class HotkeyWatcher:
    def __init__(self, get_combo, on_fire):
        self._get_combo = get_combo
        self._on_fire = on_fire
        self.paused = False
        self._stop = threading.Event()

    def start(self):
        threading.Thread(target=self._loop, name="hotkey", daemon=True).start()

    def stop(self):
        self._stop.set()

    def _loop(self):
        held_since = None  # set while the combo counts as pressed
        streak = 0  # consecutive polls disagreeing with the current pressed/released state
        while not self._stop.wait(POLL_S):
            combo = self._get_combo()
            if not combo or self.paused:
                held_since, streak = None, 0
                continue
            flags = _flags_state(STATE)
            all_down = all(_down(k, flags) for k in combo)
            # Key state and modifier flags can disagree for a single poll while keys move, so a
            # press or release only counts once it holds for STABLE_POLLS polls. No full release
            # is needed in between: holding right ⌘ and tapping right ⌥ steps once per tap.
            if all_down == (held_since is not None):
                streak = 0
                continue
            streak += 1
            if streak < STABLE_POLLS:
                continue
            streak = 0
            if all_down:
                held_since = time.time()
                continue
            held = time.time() - held_since
            held_since = None
            # A key pressed while the combo was held means it was part of another shortcut.
            typed = _seconds_since(STATE, _KEY_DOWN)
            modifier_only = all(k in MODIFIER_CODES for k in combo)
            if held < 1.5 and (not modifier_only or typed > held + POLL_S * STABLE_POLLS):
                self._on_fire()
