"""State shared with SideEye (the camera privacy screen) through two small files: our presence
reading goes out, whether the head is turned away comes in. Each side stamps what it writes, so a
stale file reads as "SideEye isn't running" and changes nothing."""
import json
import os
import tempfile
import time
from pathlib import Path

LINK_DIR = Path.home() / "Library/Application Support/SideEye/link"
GAZE_MAX_AGE_S = 3


def _gaze(now: float | None) -> dict | None:
    """SideEye's latest reading, None when it's stale: SideEye is quit, paused or has the link off."""
    try:
        gaze = json.loads((LINK_DIR / "gaze.json").read_text())
        return gaze if abs((now or time.time()) - float(gaze["t"])) <= GAZE_MAX_AGE_S else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def watching(now: float | None = None) -> bool:
    return _gaze(now) is not None


def not_looking(now: float | None = None) -> bool:
    gaze = _gaze(now)
    return gaze is not None and gaze.get("not_looking") is True


def looking_down(now: float | None = None) -> bool:
    gaze = _gaze(now)
    return gaze is not None and gaze.get("looking_down") is True


def write_presence(state: str, now: float | None = None):
    try:
        LINK_DIR.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=LINK_DIR)
        with os.fdopen(fd, "w") as f:
            json.dump({"t": now or time.time(), "state": state}, f)
        os.replace(tmp, LINK_DIR / "presence.json")
    except OSError:
        pass
