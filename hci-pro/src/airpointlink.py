"""Local link to AirPoint (AirPods aim, the ring confirms). AirPoint stamps what it wants into
state.json, so a stale file reads as "AirPoint isn't running" and changes nothing; ring events go
the other way as datagrams, because a click can't wait for a file poll."""
import json
import socket
import time
from pathlib import Path

LINK_DIR = Path.home() / "Library/Application Support/AirPoint/link"
STATE_MAX_AGE_S = 3
ENTER_POSTURE = "p1"  # palm down


def state(now: float | None = None) -> dict | None:
    """AirPoint's latest state, None when it's quit."""
    try:
        got = json.loads((LINK_DIR / "state.json").read_text())
        return got if abs((now or time.time()) - float(got["t"])) <= STATE_MAX_AGE_S else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def wants_ring(st: dict | None) -> bool:
    return bool(st and (st.get("active") or st.get("ring_entry")))


def send(message: dict):
    """Best effort: a closed AirPoint just misses the event."""
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
            s.setblocking(False)
            s.sendto(json.dumps({"t": time.time(), **message}).encode(), str(LINK_DIR / "ring.sock"))
    except OSError:
        pass
