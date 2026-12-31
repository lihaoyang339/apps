"""Is the wearer still at the Mac? Judged from the ring link's signal strength (RSSI). The Mac's own
radio measures it on packets the link exchanges anyway, so reading it asks nothing of the ring.

RSSI depends on the room, the Mac and how the hand is held, so there is no fixed "away" value: the
baseline is learned from readings taken while the user is typing or moving the mouse (certainly at
the Mac), and "away" means clearly weaker than that, for a while, with nobody touching the Mac.
"""
import statistics
import subprocess
from collections import deque

SAMPLE_S = 2.0
WINDOW = 5  # median of the last ~10s: a hand behind the laptop or a body in the way dips for moments
BASELINE_SAMPLES = 600  # ~20 min of at-the-Mac readings
BASELINE_MIN = 10  # don't judge before ~20s of typing has been seen
PRESENT_INPUT_S = 5  # input this recent: the user is at the Mac
IDLE_S = 15  # someone who touched the Mac this recently isn't away, whatever the signal says
AWAY_HOLD_S = 8  # signal weak for this long
LOST_MARGIN_DB = 6  # link dropped while already this close to the threshold: walked out of range
# dB below the baseline. Walk test 2026-10-28 (desk -61): sitting on the sofa a few metres away
# read -66..-77, walking out of the room fell past -80 within 15s and kept falling.
MARGINS = {"near": 12, "mid": 18, "far": 24}
CALIBRATE_S = 10  # "this is me at the Mac": the readings of the next 10 s become the baseline


class Presence:
    def __init__(self):
        self.recent: deque[int] = deque(maxlen=WINDOW)
        self.at_mac: deque[int] = deque(maxlen=BASELINE_SAMPLES)
        self.weak_since: float | None = None
        self.history: deque[tuple[float, int]] = deque(maxlen=int(300 / SAMPLE_S))  # live page chart
        # Set by the user; overrides the learned baseline and survives restarts (the caller saves it).
        self.fixed: float | None = None
        self.calibrating_until = 0.0
        self.calibration: list[int] = []

    def calibrate(self, now: float):
        self.calibrating_until = now + CALIBRATE_S
        self.calibration = []

    def add(self, now: float, rssi: int, input_idle_s: float):
        if rssi >= 0 or rssi < -127:
            return  # CoreBluetooth reports 127 / 0 when it has no value
        self.history.append((now, rssi))
        self.recent.append(rssi)
        if self.calibration is not None and self.calibrating_until:
            if now < self.calibrating_until:
                self.calibration.append(rssi)
                return
            if self.calibration:
                self.fixed = statistics.median(self.calibration)
            self.calibrating_until, self.calibration = 0.0, []
            self.weak_since = None
        if input_idle_s < PRESENT_INPUT_S:
            self.at_mac.append(rssi)

    def level(self) -> float | None:
        return statistics.median(self.recent) if len(self.recent) == WINDOW else None

    def baseline(self) -> float | None:
        if self.fixed is not None:
            return self.fixed
        return statistics.median(self.at_mac) if len(self.at_mac) >= BASELINE_MIN else None

    def threshold(self, margin_db: float) -> float | None:
        b = self.baseline()
        return None if b is None else b - margin_db

    def away(self, now: float, margin_db: float, input_idle_s: float) -> bool:
        level, limit = self.level(), self.threshold(margin_db)
        if level is None or limit is None or level >= limit:
            self.weak_since = None
            return False
        if self.weak_since is None:
            self.weak_since = now
        return input_idle_s >= IDLE_S and now - self.weak_since >= AWAY_HOLD_S

    def state(self, margin_db: float, away: bool) -> str:
        """For other apps: "near" and "away" are firm, "unknown" covers not learned yet and just weak."""
        if away:
            return "away"
        level, limit = self.level(), self.threshold(margin_db)
        return "near" if level is not None and limit is not None and level >= limit else "unknown"

    def lost_while_leaving(self, margin_db: float, input_idle_s: float) -> bool:
        """The link dropped: walked out of range if the signal was already fading."""
        level, limit = self.level(), self.threshold(margin_db)
        return level is not None and limit is not None and level < limit + LOST_MARGIN_DB and input_idle_s >= IDLE_S

    def reset(self):
        self.recent.clear()
        self.weak_since = None

    def snapshot(self, margin_db: float) -> dict:
        r = lambda v: None if v is None else round(v)
        return {"rssi": self.recent[-1] if self.recent else None, "level": r(self.level()),
                "baseline": r(self.baseline()), "threshold": r(self.threshold(margin_db)), "learned": len(self.at_mac),
                "fixed": self.fixed is not None, "calibrating": bool(self.calibrating_until)}


def display_sleep_blocked() -> bool:
    """Something (a playing video, a presentation) is keeping the display awake: the user is
    watching from a distance, not gone."""
    try:
        out = subprocess.run(["pmset", "-g", "assertions"], capture_output=True, text=True, timeout=2).stdout
    except Exception:
        return False
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0] == "PreventUserIdleDisplaySleep":
            return parts[1] != "0"
    return False
