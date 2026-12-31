"""Shortcut-mode actions: send key combos, bring apps to the front, rotate through favourite apps."""
import ctypes
import re
import subprocess
import time
from pathlib import Path

import Quartz
from AppKit import NSBundle, NSFileManager, NSRunningApplication, NSWorkspace

# pyobjc resolves names lazily and not thread-safely; touch every one used here at import.
_ = (NSRunningApplication.runningApplicationsWithBundleIdentifier_, Quartz.CGEventCreate, Quartz.CGEventCreateKeyboardEvent, Quartz.CGEventCreateMouseEvent, Quartz.CGEventGetLocation, Quartz.CGEventSetIntegerValueField, Quartz.kCGEventLeftMouseDown, Quartz.kCGEventLeftMouseUp, Quartz.kCGMouseButtonLeft, Quartz.kCGMouseEventClickState, Quartz.CGEventPost, Quartz.CGEventSetFlags, Quartz.CGPreflightPostEventAccess, Quartz.CGRequestPostEventAccess, Quartz.CGWindowListCopyWindowInfo, Quartz.kCGEventFlagMaskAlternate, Quartz.kCGEventFlagMaskCommand, Quartz.kCGEventFlagMaskControl, Quartz.kCGEventFlagMaskShift, Quartz.kCGHIDEventTap, Quartz.kCGNullWindowID, Quartz.kCGWindowListExcludeDesktopElements, Quartz.kCGWindowListOptionOnScreenOnly)

# KeyboardEvent.code -> macOS virtual key code (US ANSI layout positions).
FN_KEYCODE = 63
_ = (Quartz.CGEventSetType, Quartz.kCGEventFlagsChanged, Quartz.kCGEventFlagMaskSecondaryFn)
KEYCODES = {
    "Fn": FN_KEYCODE,
    **{f"Key{c}": k for c, k in zip("ASDFHGZXCVBQWERYT", (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17))},
    "KeyO": 31, "KeyU": 32, "KeyI": 34, "KeyP": 35, "KeyL": 37, "KeyJ": 38, "KeyK": 40, "KeyN": 45, "KeyM": 46,
    "Digit1": 18, "Digit2": 19, "Digit3": 20, "Digit4": 21, "Digit6": 22, "Digit5": 23, "Digit9": 25,
    "Digit7": 26, "Digit8": 28, "Digit0": 29,
    "Equal": 24, "Minus": 27, "BracketRight": 30, "BracketLeft": 33, "Quote": 39, "Semicolon": 41,
    "Backslash": 42, "Comma": 43, "Slash": 44, "Period": 47, "Backquote": 50,
    "Enter": 36, "Tab": 48, "Space": 49, "Backspace": 51, "Escape": 53, "Delete": 117,
    "Home": 115, "End": 119, "PageUp": 116, "PageDown": 121,
    "ArrowLeft": 123, "ArrowRight": 124, "ArrowDown": 125, "ArrowUp": 126,
    "F1": 122, "F2": 120, "F3": 99, "F4": 118, "F5": 96, "F6": 97, "F7": 98, "F8": 100,
    "F9": 101, "F10": 109, "F11": 103, "F12": 111,
}
MODIFIERS = {
    "cmd": Quartz.kCGEventFlagMaskCommand,
    "shift": Quartz.kCGEventFlagMaskShift,
    "alt": Quartz.kCGEventFlagMaskAlternate,
    "ctrl": Quartz.kCGEventFlagMaskControl,
}
_ = (Quartz.CGEventCreateScrollWheelEvent2, Quartz.kCGScrollEventUnitLine)
HEAD_MOUSE_BUNDLE = "local.jack.airpodmouse"  # AirPodMouse: AirPods move the cursor, the ring clicks
HEAD_MOUSE_HAND_STAMP = Path.home() / "Library/Application Support/AirPodMouse/hand"
CLICK_HOLD_S = 0.02
APP_DIRS = ("/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities",
            str(Path.home() / "Applications"))

_ax = ctypes.CDLL("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices")
_ax.AXIsProcessTrusted.restype = ctypes.c_bool


def accessibility_trusted() -> bool:
    # Posting key events into other apps needs the Accessibility permission.
    return bool(_ax.AXIsProcessTrusted())


def can_post_events() -> bool:
    """Without this, macOS silently drops synthetic media keys and shortcuts."""
    return bool(Quartz.CGPreflightPostEventAccess()) or accessibility_trusted()


def request_post_events():
    # Shows the system prompt pointing at Privacy & Security > Accessibility.
    Quartz.CGRequestPostEventAccess()


def open_accessibility_settings():
    subprocess.Popen(["open", "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"])


def parse_combo(combo: str) -> tuple[int, int] | None:
    *mods, key = combo.split("+")
    if key not in KEYCODES or any(m not in MODIFIERS for m in mods):
        return None
    flags = 0
    for m in mods:
        flags |= MODIFIERS[m]
    return KEYCODES[key], flags


def send_combo(combo: str) -> bool:
    parsed = parse_combo(combo)
    if parsed is None:
        return False
    return post_combo_key(parsed, True) and post_combo_key(parsed, False)


def post_combo_key(parsed: tuple[int, int], down: bool) -> bool:
    code, flags = parsed
    ev = Quartz.CGEventCreateKeyboardEvent(None, code, down)
    if ev is None:
        return False
    if code == FN_KEYCODE:
        Quartz.CGEventSetType(ev, Quartz.kCGEventFlagsChanged)
        if down:
            flags |= Quartz.kCGEventFlagMaskSecondaryFn
    Quartz.CGEventSetFlags(ev, flags)
    Quartz.CGEventPost(Quartz.kCGHIDEventTap, ev)
    return True


def scroll_lines(lines: int) -> bool:
    event = Quartz.CGEventCreateScrollWheelEvent2(None, Quartz.kCGScrollEventUnitLine, 1, lines, 0, 0)
    if event is None:
        return False
    Quartz.CGEventPost(Quartz.kCGHIDEventTap, event)
    return True


def head_mouse_running() -> bool:
    return any(not a.isTerminated() for a in NSRunningApplication.runningApplicationsWithBundleIdentifier_(HEAD_MOUSE_BUNDLE))


def head_mouse_hand_idle() -> float:
    """Seconds since the real mouse or trackpad moved, as seen by AirPodMouse. The system's idle
    counters are no use here: they also count the cursor moves AirPodMouse posts."""
    try:
        return time.time() - HEAD_MOUSE_HAND_STAMP.stat().st_mtime
    except OSError:
        return float("inf")


def click_left():
    """One left click wherever the cursor is now."""
    at = Quartz.CGEventGetLocation(Quartz.CGEventCreate(None))
    for kind in (Quartz.kCGEventLeftMouseDown, Quartz.kCGEventLeftMouseUp):
        ev = Quartz.CGEventCreateMouseEvent(None, kind, at, Quartz.kCGMouseButtonLeft)
        Quartz.CGEventSetIntegerValueField(ev, Quartz.kCGMouseEventClickState, 1)
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, ev)
        if kind == Quartz.kCGEventLeftMouseDown:
            time.sleep(CLICK_HOLD_S)


def apps_by_window_order() -> list[str]:
    """Bundle ids of apps with a normal visible window, front to back (no duplicates)."""
    windows = Quartz.CGWindowListCopyWindowInfo(
        Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements, Quartz.kCGNullWindowID
    )
    out = []
    for w in windows or []:
        bounds = w.get("kCGWindowBounds") or {}
        if w.get("kCGWindowLayer") != 0 or w.get("kCGWindowAlpha", 1) <= 0:
            continue
        if bounds.get("Width", 0) < 50 or bounds.get("Height", 0) < 50:
            continue  # tooltips, hidden helper windows
        app = NSRunningApplication.runningApplicationWithProcessIdentifier_(w["kCGWindowOwnerPID"])
        bid = app.bundleIdentifier() if app else None
        if bid and bid not in out:
            out.append(bid)
    return out


ASN = re.compile(r"ASN:0x[0-9a-f]+-0x[0-9a-f]+")


def apps_by_activation() -> list[str]:
    """Bundle ids in Cmd-Tab order (most recently active first), straight from LaunchServices.

    Window stacking is unreliable for this: background helpers (Clash Verge, Xiaomi
    Interconnectivity...) keep invisible top-level windows above the app you are using.
    """
    try:
        listing = subprocess.run(["lsappinfo", "visibleProcessList"], capture_output=True, text=True, timeout=2).stdout
        asns = ASN.findall(listing)[:10]
        if not asns:
            return []
        info = subprocess.run(["lsappinfo", "info", "-only", "bundleid", *asns],
                              capture_output=True, text=True, timeout=2).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    ids = {}
    for block in info.split("\n\n"):
        asn, bid = ASN.search(block), re.search(r'bundleID="([^"]+)"', block)
        if asn and bid:
            ids[asn.group(0)] = bid.group(1)
    return [ids[a] for a in asns if a in ids]


def frontmost_bundle() -> str | None:
    """The app in front, cheaply (no subprocess): fine on the gesture path."""
    app = NSWorkspace.sharedWorkspace().frontmostApplication()
    return app.bundleIdentifier() if app else None


def front_app() -> tuple[str | None, str]:
    """(bundle id, display name) of the app in front."""
    app = NSWorkspace.sharedWorkspace().frontmostApplication()
    return (app.bundleIdentifier(), app.localizedName() or "") if app else (None, "")


def frontmost_app() -> str | None:
    order = apps_by_activation() or apps_by_window_order()
    if order:
        return order[0]
    app = NSWorkspace.sharedWorkspace().frontmostApplication()
    return app.bundleIdentifier() if app else None


def toggle_target(bundle_id: str, order: list[str]) -> tuple[str, bool]:
    """(app to activate, is_return): open bundle_id, or if it is already in front go back to
    the app right behind it, like a single Cmd-Tab."""
    if order and order[0] == bundle_id:
        behind = next((b for b in order[1:] if b != bundle_id), None)
        if behind:
            return behind, True
    return bundle_id, False


NS_ACTIVATE_ALL_WINDOWS = 1


def activate(bundle_id: str) -> bool:
    """Direct activation reaches the front in ~8ms, `open` in ~100ms (measured 2026-10-31). `open` still
    follows in the background: only it brings back a window the user closed."""
    running = NSRunningApplication.runningApplicationsWithBundleIdentifier_(bundle_id)
    if running and running[0].activateWithOptions_(NS_ACTIVATE_ALL_WINDOWS):
        subprocess.Popen(["open", "-b", bundle_id], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    return subprocess.run(["open", "-b", bundle_id], capture_output=True).returncode == 0


def next_in_cycle(apps: list[str], front: str | None) -> str | None:
    if not apps:
        return None
    if front in apps:
        return apps[(apps.index(front) + 1) % len(apps)]
    return apps[0]


def installed_apps() -> list[dict]:
    fm = NSFileManager.defaultManager()
    seen, out = set(), []
    for d in APP_DIRS:
        try:
            entries = sorted(Path(d).glob("*.app"))
        except OSError:
            continue
        for app in entries:
            bundle = NSBundle.bundleWithPath_(str(app))
            bid = bundle.bundleIdentifier() if bundle else None
            if not bid or bid in seen:
                continue
            seen.add(bid)
            name = str(fm.displayNameAtPath_(str(app)))
            out.append({"id": bid, "name": name[:-4] if name.endswith(".app") else name})
    return sorted(out, key=lambda a: a["name"].lower())


def app_name(bundle_id: str, apps: list[dict] | None = None) -> str:
    for a in apps or installed_apps():
        if a["id"] == bundle_id:
            return a["name"]
    return bundle_id.split(".")[-1]
