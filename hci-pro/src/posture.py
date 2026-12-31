"""Hand posture from the factory-mode accelerometer.

The ring sits on the finger at an arbitrary angle, so postures are recorded by the user (hold the
hand still, press "record") and later recognised by comparing gravity directions. The stream is
only ~1.6 Hz, so this is about how the hand is held, not about the motion itself.
"""
import math

G = 1024  # raw units per g
MATCH_COS = 0.85  # about 32 degrees: closer than this to a recorded posture counts as that posture
# Otherwise the nearest posture still wins if it is within ~53 degrees and clearly nearer than the
# runner-up: a hand held for a gesture often sits tilted from how the posture was recorded.
LOOSE_COS = 0.6
LOOSE_MARGIN = 0.1
STILL_TOLERANCE = 0.25  # |a| within 25% of 1 g means the hand isn't moving much
WINDOW_S = 1.5  # look back this far before the gesture for the hand's posture
RECORD_S = 2.4  # recording collects the readings that arrive after the click (~4 at 1.6 Hz)
STEADY_COS = 0.95  # every reading of a recording must point within ~18 degrees of their mean


def unit(v) -> tuple[float, float, float] | None:
    n = math.sqrt(sum(c * c for c in v))
    return tuple(c / n for c in v) if n else None


def cosine(a, b) -> float:
    ua, ub = unit(a), unit(b)
    return sum(x * y for x, y in zip(ua, ub)) if ua and ub else -1.0


def steadiest(samples: list[tuple[float, int, int, int]], before: float, window: float = WINDOW_S):
    """The reading closest to 1 g in the window before `before`: the gesture itself shakes the
    hand, and a reading taken mid-motion points away from gravity."""
    recent = [s for s in samples if before - window <= s[0] <= before]
    if not recent:
        older = [s for s in samples if s[0] <= before]
        recent = older[-1:]
    if not recent:
        return None
    best = min(recent, key=lambda s: abs(math.sqrt(s[1] ** 2 + s[2] ** 2 + s[3] ** 2) - G))
    return best[1:]


def average(samples: list[tuple[float, int, int, int]]) -> list[int] | None:
    """Mean vector of the still readings, for recording a posture."""
    still = [s[1:] for s in samples if abs(math.sqrt(sum(c * c for c in s[1:])) - G) < G * STILL_TOLERANCE]
    if not still:
        return None
    return [round(sum(v[i] for v in still) / len(still)) for i in range(3)]


def check_recording(samples: list[tuple[float, int, int, int]], others: list[dict]) -> tuple[list[int] | None, str]:
    """(vector to store, "") or (None, reason) for readings taken while the user holds a posture."""
    if len(samples) < 2:
        return None, "没有收到足够的加速度数据：确认戒指已连接、姿态识别已开启"
    vec = average(samples)
    if vec is None or any(cosine(s[1:], vec) < STEADY_COS for s in samples):
        return None, "手在动：摆好姿势、保持不动，再点一次"
    for p in others:
        if p.get("vec") and cosine(vec, p["vec"]) >= MATCH_COS:
            return None, f"和“{p['name']}”太像了，换一个差别更大的姿态"
    return vec, ""


def classify(vec, postures: list[dict]) -> tuple[str | None, float]:
    """(id of the matching recorded posture or None, its similarity)."""
    scored = sorted(((cosine(vec, p["vec"]), p["id"]) for p in postures if p.get("vec")), reverse=True)
    if not scored:
        return None, -1.0
    best_cos, best = scored[0]
    runner_up = scored[1][0] if len(scored) > 1 else -1.0
    if best_cos >= MATCH_COS or (best_cos >= LOOSE_COS and best_cos - runner_up >= LOOSE_MARGIN):
        return best, best_cos
    return None, best_cos


def confident(vec, previous, postures: list[dict], candidates=None) -> bool:
    """Whether a single reading can be trusted on its own: the hand is still, it clearly sits at one
    candidate posture's wrist turn, and it isn't an exact repeat of the last reading, which would
    mean the ring sent a value it held from before."""
    if previous is not None and tuple(previous) == tuple(vec):
        return False
    if previous is None or abs(math.sqrt(sum(c * c for c in vec)) - G) >= G * STILL_TOLERANCE:
        return False
    if abs(finger_pitch(vec)) >= ROLL_PITCH_LIMIT:
        pid, cos = classify(vec, _pick(postures, candidates))
        return pid is not None and cos >= MATCH_COS
    turns = _turns(vec, _pick(postures, candidates))
    if not turns or turns[0][0] > CONFIDENT_TURN_DEG:
        return False
    return len(turns) == 1 or turns[1][0] - turns[0][0] >= CONFIDENT_MARGIN_DEG


# Wrist roll axis in the ring's frame, measured from a slow full turn in the accelerometer lab
# (2026-10-27): essentially the ring's X axis, i.e. along the finger / forearm.
WRIST_AXIS = (-0.952, -0.288, 0.106)


# Lowering the hand is the ring's most common misfire. Right after it the fingers point at the
# floor. The angle between finger and floor doesn't depend on how the ring has turned on the finger,
# unlike the recorded postures. Trial 2026-10-28: real gestures -54..+74 deg, dropped hands mostly
# -71..-82; below -60 blocked 5 of 11 misfires and none of 15 real gestures.
HAND_DOWN_DEG = -60
# A reading taken mid-swing (well under 1 g) says little about where gravity is: one real gesture
# read 0.29 g at "-89 deg" (trial 2026-10-28 23:25). Misfires all read 0.9-1.5 g.
HAND_DOWN_MIN_G = 0.6


def finger_pitch(vec) -> float:
    """Degrees the finger points above (+) or below (-) the horizon."""
    u = unit(vec)
    ax = unit(WRIST_AXIS)
    return math.degrees(math.asin(max(-1.0, min(1.0, sum(a * b for a, b in zip(u, ax))))))


def hand_down(vec) -> bool:
    return math.sqrt(sum(c * c for c in vec)) >= G * HAND_DOWN_MIN_G and finger_pitch(vec) < HAND_DOWN_DEG


# A hard swing reads well over 1 g. Misfires reached 1.47-1.59 g right after the burst; 49 real
# gestures never passed 1.32 (trials 2026-10-28).
SWING_G = 1.45


def swinging(vec) -> bool:
    return math.sqrt(sum(c * c for c in vec)) >= G * SWING_G


def angle_between(a, b) -> float:
    return math.degrees(math.acos(max(-1.0, min(1.0, cosine(a, b)))))


def knob_level(cur, down, up, full_deg: float | None = None) -> float:
    """0..1: how far the hand has turned from palm down (0) toward palm up. Full scale is reached
    after `full_deg` of turn (or at palm up, whichever comes first), so a smaller value is a more
    sensitive knob that doesn't need the awkward last stretch of a full flip."""
    span = angle_between(up, down)
    if span <= 1:
        return 0.0
    full = min(span, full_deg) if full_deg else span
    return max(0.0, min(1.0, angle_between(cur, down) / full))


def roll_angle(base, cur, axis=WRIST_AXIS) -> float:
    """Signed rotation (degrees) about `axis` that takes gravity direction `base` to `cur`.
    Both are projected onto the plane perpendicular to the axis first, so tilting the hand along
    the forearm barely counts; only turning the wrist does."""
    ax = unit(axis)

    def project(v):
        u = unit(v)
        d = sum(a * b for a, b in zip(u, ax))
        return [a - d * b for a, b in zip(u, ax)]

    b, c = project(base), project(cur)
    cross = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]]
    s = sum(a * b for a, b in zip(cross, ax))
    return math.degrees(math.atan2(s, sum(a * b for a, b in zip(b, c))))


# Palm down / sideways / palm up differ only by how far the wrist is turned, and a gesture is rarely
# made at exactly the recorded turn (2026-10-28 use: "palm up" made at -92..-99 deg against a
# recording at -143, landing on the unused "sideways" at -56). So gestures are matched by wrist turn
# alone, ignoring how the finger tilts, and only against the postures the mode gives actions to.
ROLL_PITCH_LIMIT = 60  # finger nearer vertical than this: the wrist turn is ill-defined
ROLL_REJECT_DEG = 80  # further than this from every candidate: not recognised
CONFIDENT_TURN_DEG = 30
CONFIDENT_MARGIN_DEG = 40


def _pick(postures: list[dict], candidates) -> list[dict]:
    recorded = [p for p in postures if p.get("vec")]
    chosen = [p for p in recorded if candidates is None or p["id"] in candidates]
    return chosen or recorded


def _turns(vec, postures: list[dict]) -> list[tuple[float, str]]:
    return sorted((abs(roll_angle(p["vec"], vec)), p["id"]) for p in postures)


def classify_turn(vec, postures: list[dict], candidates=None) -> str | None:
    """Recorded posture (among `candidates` ids, if any of them is recorded) nearest in wrist turn."""
    pool = _pick(postures, candidates)
    if not pool:
        return None
    if abs(finger_pitch(vec)) >= ROLL_PITCH_LIMIT:
        return classify(vec, pool)[0]
    turn, pid = _turns(vec, pool)[0]
    return pid if turn <= ROLL_REJECT_DEG else None


# A gesture's posture is only acted on when the reading is still and clearly nearer one candidate
# than the next. Trials 2026-10-28 (49 real gestures, first still reading): a 10 deg margin
# declines 2 of 49 with two candidates, 4 of 49 with three; 20 deg would decline 6-7.
AMBIG_MARGIN_DEG = 10


def still(vec) -> bool:
    return abs(math.sqrt(sum(c * c for c in vec)) - G) < G * STILL_TOLERANCE


def decide(vec, postures: list[dict], candidates=None, prefer: str | None = None) -> tuple[str | None, str]:
    """(posture id, "ok") or (None, why): "moving", "ambiguous", "far". `prefer` is the posture
    recognised last: staying in it only needs it to be nearest, leaving it needs the full margin
    (hysteresis, so readings near a boundary don't flip between two postures)."""
    if not still(vec):
        return None, "moving"
    pool = _pick(postures, candidates)
    if not pool:
        return None, "far"
    if abs(finger_pitch(vec)) >= ROLL_PITCH_LIMIT:
        pid = classify(vec, pool)[0]
        return (pid, "ok") if pid else (None, "far")
    turns = _turns(vec, pool)
    turn, pid = turns[0]
    if turn > ROLL_REJECT_DEG:
        return None, "far"
    margin = turns[1][0] - turn if len(turns) > 1 else 999.0
    if margin < AMBIG_MARGIN_DEG and not (pid == prefer and margin > 0):
        return None, "ambiguous"
    return pid, "ok"


class StepKnob:
    """Stepped volume: each deliberate wrist turn away from where the hand was when the knob
    started is one step; holding the turn does nothing more, and the hand has to come back near
    the start before the next step (hysteresis: ENTER to fire, EXIT to re-arm). A turn counts
    only after CONFIRM consecutive still readings past ENTER in the same direction, so a single
    jolted reading never steps. ENTER sits far above hand tremor (1-3 deg in the knob lab) and
    well below a deliberate sideways turn (~74 deg between the recorded postures)."""

    ENTER_DEG = 30
    EXIT_DEG = 15
    CONFIRM = 2

    def __init__(self, neutral, sign: int = 1):
        self.neutral = neutral if still(neutral) else None  # a jolted start: take the first still reading
        self.sign = sign
        self.armed = True
        self._dir = 0
        self._n = 0

    def feed(self, vec) -> int:
        """+1 / -1 for a step up / down, 0 otherwise."""
        if not still(vec):
            self._dir = self._n = 0
            return 0
        if self.neutral is None:
            self.neutral = vec
            return 0
        a = self.sign * roll_angle(self.neutral, vec)
        if not self.armed:
            if abs(a) <= self.EXIT_DEG:
                self.armed = True
            return 0
        d = 1 if a >= self.ENTER_DEG else -1 if a <= -self.ENTER_DEG else 0
        if d == 0:
            self._dir = self._n = 0
            return 0
        self._n = self._n + 1 if d == self._dir else 1
        self._dir = d
        if self._n >= self.CONFIRM:
            self.armed, self._dir, self._n = False, 0, 0
            return d
        return 0
