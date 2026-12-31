"""Coin-toss detection from the ring's factory-mode accelerometer.

The ring streams one accelerometer reading every ~0.6 s (about 1.6 Hz). That is far too slow to
see the arc of a toss, but a real toss (captured 2026-11-12) still left a clear signature: two
readings at 0.25-0.26 g while the ring was in the air, a 172 degree direction flip, a 12.07 g
impact when it was caught, then several seconds of tumbling before it was still again. Ordinary
gestures stayed under 1.32 g and hard swings under 1.59 g (trials 2026-10-28).

So a toss is: a big movement (impact / flip / weightlessness) starting from a recently still
hand, followed by sustained weightlessness, then settling. The thresholds are first guesses from
that one capture and need tuning on a real ring: see the coin page's threshold slider.
"""
import math
from collections import deque

G = 1024.0  # raw units per g, as in posture.py

# A hard impact or launch spike. This alone is only a candidate; a toss must also show free fall.
MOTION_G = 4.0
# A near-flip between two readings (a hand rotation, not necessarily a toss by itself).
TURN_DEG = 120.0
# Sustained weightlessness is what separates a toss from putting the ring on or a hard swing.
FREEFALL_G = 0.5
FREEFALL_READINGS = 2  # a single low-g reading mid-swing is not enough
FREEFALL_MEMORY_S = 2.5  # free-fall readings this close before an impact still count
# The hand must have been still this recently, so continuous shaking never starts an episode.
BASELINE_S = 5.0

# "Still" means the hand is not moving: |a| close to 1 g and the direction barely changing.
STILL_TOL = 0.2  # |a| within 20% of 1 g
STILL_DEG = 12.0
STILL_READINGS = 2  # this many still readings in a row end a toss episode

# A toss can tumble across the hand / table for several seconds before it is still.
EPISODE_MAX_S = 10.0
# After a real toss, ignore movement for a while: one toss is one result.
COOLDOWN_S = 4.0
# A big movement that turned out not to be a toss (no weightlessness) re-arms quickly.
REJECT_COOLDOWN_S = 0.5
# The first readings after enabling (or reconnecting) may be values the ring held from before.
WARMUP_S = 2.0
# A longer gap means test mode was closed or samples were lost: never join motion across it.
MAX_GAP_S = 3.0
# A clock jump this large is a new timeline (sleep/wake); smaller ones are duplicates/out of order.
BACKWARD_RESET_S = 5.0

IDLE, MOVING, COOLDOWN = "idle", "moving", "cooldown"


def magnitude(vec) -> float:
    """|a| in g."""
    return math.sqrt(sum(float(c) * float(c) for c in vec)) / G


def angle_between(a, b) -> float:
    """Angle in degrees between two acceleration vectors."""
    na = math.sqrt(sum(float(c) * float(c) for c in a))
    nb = math.sqrt(sum(float(c) * float(c) for c in b))
    if not na or not nb:
        return 0.0
    cosine = sum(float(x) * float(y) for x, y in zip(a, b)) / (na * nb)
    return math.degrees(math.acos(max(-1.0, min(1.0, cosine))))


class CoinDetector:
    """Turns a stream of (timestamp, x, y, z) readings into motion / toss events.

    States: idle -> moving (a big movement out of a recently still hand) -> cooldown. `feed`
    returns a dict for events worth acting on: {"type": "motion" | "toss" | "rejected" |
    "abandoned", ...features}. Everything else returns None. A toss is only accepted when the
    episode contains at least FREEFALL_READINGS weightless readings; an impact or flip alone is
    rejected (it may be putting the ring on, a hard swing, or a knock).
    """

    def __init__(self, motion_g: float = MOTION_G, cooldown_s: float = COOLDOWN_S):
        self.motion_g = float(motion_g)
        self.cooldown_s = float(cooldown_s)
        self.last_motion: dict | None = None
        self.state = IDLE
        self.samples = 0
        self.ignored = 0
        self.reset()

    def reset(self):
        """Forget all history. The first reading after this starts a short warm-up."""
        self.state = IDLE
        self.samples = 0
        self.ignored = 0
        self._last_t: float | None = None
        self._last_vec = None
        self._still = False
        self._last_still_at: float | None = None
        self._freefall_at: deque[float] = deque(maxlen=8)
        self._freefall_run = 0
        self._warm_until = 0.0
        self._cooldown_until = 0.0
        self._episode: dict | None = None
        self.last_motion = None

    def _begin(self, now: float, vec):
        self._last_t = now
        self._last_vec = vec
        self._still = abs(magnitude(vec) - 1.0) <= STILL_TOL
        self._last_still_at = now if self._still else None
        self._warm_until = now + WARMUP_S

    def feed(self, now: float, vec) -> dict | None:
        now = float(now)
        vec = tuple(float(c) for c in vec)
        if self._last_t is None:
            self._begin(now, vec)
            return None
        if now <= self._last_t:
            if now < self._last_t - BACKWARD_RESET_S:
                # The clock jumped back: treat it as a new timeline and never invent a result.
                self._episode = None
                self._cooldown_until = 0.0
                self.state = IDLE
                self._begin(now, vec)
            else:
                self.ignored += 1  # duplicate or slightly out-of-order reading
            return None

        gap = now - self._last_t
        g = magnitude(vec)
        prev_g = magnitude(self._last_vec)
        angle = angle_between(self._last_vec, vec)
        delta = abs(g - prev_g)
        still_now = abs(g - 1.0) <= STILL_TOL and angle <= STILL_DEG

        self._last_t = now
        self.samples += 1

        if gap > MAX_GAP_S:
            # Lost samples: the movement may have happened in the gap, so never complete a toss.
            if self.state == MOVING:
                self.last_motion = {"event": "gap", "at": now, "duration": now - self._episode["onset"],
                                    "g": round(self._episode["peak_g"], 2),
                                    "delta": round(self._episode["peak_delta"], 2),
                                    "angle": round(self._episode["peak_angle"], 0)}
                self.state = COOLDOWN  # a lost episode still counts as motion: cool down
                self._cooldown_until = now + self.cooldown_s
            self._episode = None
            self._last_vec = vec
            self._still = still_now
            self._warm_until = max(self._warm_until, now + 0.5)
            self._freefall_run = 0
            self._freefall_at.clear()
            return None

        if now < self._warm_until:
            self._last_vec = vec
            self._still = still_now
            if still_now:
                self._last_still_at = now
            return None

        if self.state == COOLDOWN:
            if now < self._cooldown_until:
                self._last_vec = vec
                self._still = still_now
                if still_now:
                    self._last_still_at = now
                return None
            self.state = IDLE

        if g <= FREEFALL_G:
            self._freefall_run += 1
            self._freefall_at.append(now)
        else:
            self._freefall_run = 0

        if self.state == MOVING:
            return self._feed_moving(now, vec, g, delta, angle, still_now)

        rested = self._last_still_at is not None and now - self._last_still_at <= BASELINE_S
        reason = None
        if g >= self.motion_g:
            reason = "impact"
        elif angle >= TURN_DEG:
            reason = "tumble"
        elif self._freefall_run >= FREEFALL_READINGS:
            reason = "freefall"
        if rested and reason:
            freefall_n = sum(1 for t in self._freefall_at if now - t <= FREEFALL_MEMORY_S)
            self._episode = {
                "onset": now, "still_n": 0, "freefall_n": freefall_n,
                "saw_impact": g >= self.motion_g, "saw_tumble": angle >= TURN_DEG,
                "peak_g": g, "peak_delta": delta, "peak_angle": angle,
            }
            self.state = MOVING
            self._last_vec = vec
            self._still = still_now
            self.last_motion = {"event": "motion", "at": now, "reason": reason, "g": round(g, 2),
                                "delta": round(delta, 2), "angle": round(angle, 0),
                                "freefall": freefall_n}
            return dict(self.last_motion, type="motion")

        self._last_vec = vec
        self._still = still_now
        if still_now:
            self._last_still_at = now
        return None

    def _feed_moving(self, now: float, vec, g: float, delta: float, angle: float, still_now: bool) -> dict | None:
        ep = self._episode
        ep["peak_g"] = max(ep["peak_g"], g)
        ep["peak_delta"] = max(ep["peak_delta"], delta)
        ep["peak_angle"] = max(ep["peak_angle"], angle)
        ep["saw_impact"] = ep["saw_impact"] or g >= self.motion_g
        ep["saw_tumble"] = ep["saw_tumble"] or angle >= TURN_DEG
        ep["freefall_n"] += 1 if g <= FREEFALL_G else 0
        ep["still_n"] = ep["still_n"] + 1 if still_now else 0
        self._last_vec = vec
        self._still = still_now
        if still_now:
            self._last_still_at = now
        duration = now - ep["onset"]

        if ep["still_n"] >= STILL_READINGS:
            accepted = ep["freefall_n"] >= FREEFALL_READINGS
            self._settle(now, accepted)
            self.last_motion = {
                "event": "toss" if accepted else "rejected",
                "at": now, "onset": ep["onset"], "duration": duration,
                "g": round(ep["peak_g"], 2), "delta": round(ep["peak_delta"], 2),
                "angle": round(ep["peak_angle"], 0), "freefall": ep["freefall_n"],
                "impact": ep["saw_impact"], "tumble": ep["saw_tumble"],
                "reason": "" if accepted else "no_freefall",
            }
            return dict(self.last_motion, type=self.last_motion["event"])

        if duration > EPISODE_MAX_S:
            self._settle(now, False, full=True)
            self.last_motion = {
                "event": "abandoned", "at": now, "onset": ep["onset"], "duration": duration,
                "g": round(ep["peak_g"], 2), "delta": round(ep["peak_delta"], 2),
                "angle": round(ep["peak_angle"], 0), "freefall": ep["freefall_n"],
                "impact": ep["saw_impact"], "tumble": ep["saw_tumble"], "reason": "no_settle",
            }
            return dict(self.last_motion, type="abandoned")
        return None

    def _settle(self, now: float, accepted: bool, full: bool = False):
        self.state = COOLDOWN
        self._cooldown_until = now + (self.cooldown_s if (accepted or full) else REJECT_COOLDOWN_S)
        self._episode = None
        self._freefall_at.clear()  # a toss that starts inside the cooldown must not count it
        self._freefall_run = 0
