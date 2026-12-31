"""Is the wearer looking down? Judged from the head pitch of AirPods with head tracking, 50 times a
second, so it needs no camera. Down means well below where the head sits while the pointer is in use,
the one time the eyes are almost surely on the screen. That anchors every wearing, since the reading
depends on how the buds sit; a rolling baseline froze on a stale posture.

Labeled recording 2026-10-31 (the later round, not used for fitting): writing 94%, keyboard 54%,
screen 0%. The pointer use in that replay was simulated.
"""
import statistics
import threading
import time

DROP_DEG = 20
SMOOTH_S = 0.15
HOLD_S = 0.1
POINTER_WINDOW_S = 1.0
BASELINE_EVERY_S = 0.1
BASELINE_SAMPLES = 100  # ~10s of pointer use, so a reseated bud corrects itself quickly
STALE_S = 1.0


class LookDown:
    def __init__(self):
        self.recent: list[tuple[float, float]] = []
        self.baseline: list[float] = []
        self.baseline_median: float | None = None
        self.last_baseline = float("-inf")
        self.last_sample = float("-inf")
        self.down_until = float("-inf")
        self.down = False

    def update(self, pitch: float, now: float, pointer_idle_s: float) -> bool:
        self.last_sample = now
        self.recent.append((now, pitch))
        while self.recent[0][0] < now - SMOOTH_S:
            self.recent.pop(0)
        current = statistics.median(p for _, p in self.recent)
        if pointer_idle_s < POINTER_WINDOW_S and now - self.last_baseline >= BASELINE_EVERY_S:
            self.last_baseline = now
            self.baseline.append(current)
            del self.baseline[:-BASELINE_SAMPLES]
            self.baseline_median = statistics.median(self.baseline)
        if self.baseline_median is None:
            return False
        if current <= self.baseline_median - DROP_DEG:
            self.down_until = now + HOLD_S
        self.down = now < self.down_until
        return self.down

    def worn(self, now: float) -> bool:
        return now - self.last_sample <= STALE_S

    def ready(self, now: float) -> bool:
        return self.worn(now) and self.baseline_median is not None


class AirPods:
    """Feeds LookDown from CoreMotion. Does nothing when no suitable AirPods are worn."""

    def __init__(self, pointer_idle):
        self._pointer_idle = pointer_idle
        self._lock = threading.Lock()
        self._look = LookDown()
        self._manager = None
        self._queue = None
        self.running = False

    def start(self):
        if self.running:
            return
        import CoreMotion
        from Foundation import NSBundle, NSOperationQueue
        # Without this Info.plist key macOS kills the process on the first motion call.
        if not NSBundle.mainBundle().objectForInfoDictionaryKey_("NSMotionUsageDescription"):
            return
        if self._manager is None:
            self._manager = CoreMotion.CMHeadphoneMotionManager.alloc().init()
            self._queue = NSOperationQueue.alloc().init()
        if not self._manager.isDeviceMotionAvailable():
            return
        self.running = True
        self._manager.startDeviceMotionUpdatesToQueue_withHandler_(self._queue, self._on_motion)

    def stop(self):
        if self.running:
            self.running = False
            self._manager.stopDeviceMotionUpdates()
        with self._lock:
            self._look = LookDown()

    def _on_motion(self, motion, _error):
        if motion is None:
            return
        self.feed(motion.attitude().pitch() * 57.29578, time.time())

    def feed(self, pitch_deg: float, now: float):
        idle = self._pointer_idle()
        with self._lock:
            self._look.update(pitch_deg, now, idle)

    def verdict(self, now: float | None = None) -> bool | None:
        """Looking down or not; None when the AirPods can't tell, so something else should decide."""
        now = now or time.time()
        with self._lock:
            return self._look.down if self._look.ready(now) else None

    def state(self, now: float | None = None) -> str:
        """off / absent (not worn) / learning (worn, the pointer hasn't been used yet) / ready."""
        now = now or time.time()
        if not self.running:
            return "off"
        with self._lock:
            if not self._look.worn(now):
                return "absent"
            return "ready" if self._look.ready(now) else "learning"
