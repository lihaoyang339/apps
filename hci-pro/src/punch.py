"""拳击力度小游戏：从手表加速度里认出一拳，折算成 0–100 的力度分。

手表测不到真正的牛顿值（不知道手臂质量，也不知道打的是什么），所以这里算的是
「这一拳有多猛」的相对强度，而且**只看加速度**——角度、转速都不参与打分：

1. 冲击——峰值线性加速度（|a| 离开 1 g 的最大值），代表打出去那一下有多重；
2. 持续发力——动作期间的加速度积分（冲量），代表力使了多久；
3. 爆发——加速度的变化率（jerk），代表是不是一下子就出去了。

三项各自归一化后加权，再过一条略向上凸的曲线，落到 0–100。同一个人用同样的姿势
打，分数是可比的；换了佩戴位置或换了人，绝对值会变，看趋势和排行榜更有意义。
"""

from __future__ import annotations

import json
import math
import time
from pathlib import Path

# 一拳的门槛。静止时 |a| 只在 1.0 g 附近抖 ±0.05，走路峰值约 0.3–0.6 g。
# 这台手表实测挥动的峰值线性加速度多在 0.6–2.5 g，归一化区间按这个真实量程定，
# 不然再用力也打不到高分。
MIN_PEAK_LINEAR = 0.90      # g，低于这个只算普通晃手，不记成绩
BURST_START_LINEAR = 0.65   # g，超过它开始记录这一拳
BURST_QUIET_S = 0.22        # 安静这么久就认为这一拳打完了
BURST_MAX_S = 1.10          # 最多记这么长，防止一直甩手被算成一拳
COOLDOWN_S = 1.40           # 两轮之间至少隔这么久，避免一拳算成两拳
MAX_BURST_FRAMES = 200

TIERS = (
    (95, "拆迁队长", "#e5484d"),
    (87, "铁拳", "#e2622f"),
    (76, "重炮手", "#d99a1e"),
    (63, "沙袋杀手", "#12a55a"),
    (48, "街头选手", "#1e8fe0"),
    (32, "试探拳", "#5b5fe6"),
    (15, "软绵绵", "#8a8f98"),
    (0, "热身中", "#a2a7b0"),
)


def tier_of(score) -> dict:
    try:
        score = int(round(float(score)))
    except (TypeError, ValueError):
        score = 0
    for floor, name, color in TIERS:
        if score >= floor:
            return {"name": name, "color": color, "floor": floor}
    return {"name": "热身中", "color": "#a2a7b0", "floor": 0}


class PunchDetector:
    """把连续的六轴采样切成一拳一拳，并给每一拳打分。"""

    def __init__(self):
        self.reset()

    def reset(self):
        self._before: list[tuple] = []
        self._active: list[tuple] = []
        self._started = 0.0
        self._hot = 0.0
        self._cooldown_until = 0.0

    @property
    def busy(self) -> bool:
        return bool(self._active)

    def push(self, frame: dict) -> dict | None:
        """喂一帧；凑成完整的一拳时返回成绩，否则返回 None。

        只看加速度：|a| 离开 1 g 多少，就是这一下有多重。陀螺仪不参与任何判断。
        """
        try:
            now = float(frame["timestamp"])
            accel = frame["acceleration"]
            magnitude = math.sqrt(accel[0] ** 2 + accel[1] ** 2 + accel[2] ** 2)
        except (KeyError, TypeError, ValueError, IndexError):
            return None
        linear = abs(magnitude - 1.0)
        sample = (now, linear, magnitude)

        if not self._active:
            self._before.append(sample)
            del self._before[:-14]
            if now >= self._cooldown_until and linear >= BURST_START_LINEAR:
                self._active = list(self._before)
                self._before = []
                self._started = now
                self._hot = now
            return None

        self._active.append(sample)
        if len(self._active) > MAX_BURST_FRAMES:
            self._active = self._active[-MAX_BURST_FRAMES:]
        if linear >= BURST_START_LINEAR:
            self._hot = now
        if now - self._hot < BURST_QUIET_S and now - self._started < BURST_MAX_S:
            return None

        burst, self._active = self._active, []
        self._cooldown_until = now + COOLDOWN_S
        return self._score(burst)

    @staticmethod
    def _score(burst: list[tuple]) -> dict | None:
        if len(burst) < 3:
            return None
        span = burst[-1][0] - burst[0][0]
        if span < 0.06:
            return None

        peak_linear = max(item[1] for item in burst)
        peak_g = max(item[2] for item in burst)
        if peak_linear < MIN_PEAK_LINEAR:
            return None

        impulse = 0.0
        jerk = 0.0
        for before, after in zip(burst, burst[1:]):
            dt = max(1e-3, min(0.2, after[0] - before[0]))
            impulse += (before[1] + after[1]) * 0.5 * dt
            jerk = max(jerk, abs(after[1] - before[1]) / dt)

        def norm(value: float, low: float, high: float) -> float:
            return max(0.0, min(1.0, (value - low) / (high - low)))

        n_hit = norm(peak_linear, 0.70, 4.20)     # 冲击：峰值线性加速度
        n_imp = norm(impulse, 0.08, 0.95)         # 持续发力：加速度积分
        n_snap = norm(jerk, 6.0, 70.0)            # 爆发：加速度变化率
        raw = 0.55 * n_hit + 0.30 * n_imp + 0.15 * n_snap
        score = int(round(100 * (raw ** 0.78)))
        score = max(1, min(100, score))
        return {
            "t": time.time(),
            "score": score,
            "peak_g": round(peak_g, 2),
            "peak_linear": round(peak_linear, 2),
            "impulse": round(impulse, 3),
            "jerk": round(jerk, 1),
            "duration": round(span, 3),
            "tier": tier_of(score)["name"],
        }


class PunchBoard:
    """成绩单：历史记录 + 个人排行榜，存在 Application Support 里。"""

    MAX_RECORDS = 400
    HISTORY_ROWS = 24
    BOARD_ROWS = 10

    def __init__(self, path=None):
        self.path = Path(path) if path else (
            Path.home() / "Library" / "Application Support" / "RingControl" / "punch.json"
        )
        self._records = self._load()

    # ---- 读写 ----
    def _load(self) -> list[dict]:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        items = raw.get("records") if isinstance(raw, dict) else raw
        if not isinstance(items, list):
            return []
        out = []
        for item in items:
            if not isinstance(item, dict):
                continue
            try:
                score = int(item.get("score"))
            except (TypeError, ValueError):
                continue
            if not 0 <= score <= 100:
                continue
            try:
                when = float(item.get("t") or 0)
            except (TypeError, ValueError):
                continue
            out.append({
                "t": when,
                "score": score,
                "peak_g": _round(item.get("peak_g"), 2),
                "impulse": _round(item.get("impulse"), 3),
                "duration": _round(item.get("duration"), 3),
                "tier": str(item.get("tier") or tier_of(score)["name"]),
            })
        return out[-self.MAX_RECORDS:]

    def _save(self):
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            payload = json.dumps({"version": 1, "records": self._records}, ensure_ascii=False)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(payload, encoding="utf-8")
            tmp.replace(self.path)
        except OSError:
            pass

    # ---- 写入 ----
    def add(self, hit: dict) -> dict:
        score = max(1, min(100, int(hit.get("score") or 0)))
        record = {
            "t": round(float(hit.get("t") or time.time()), 1),
            "score": score,
            "peak_g": _round(hit.get("peak_g"), 2),
            "impulse": _round(hit.get("impulse"), 3),
            "duration": _round(hit.get("duration"), 3),
            "tier": tier_of(score)["name"],
        }
        self._records.append(record)
        self._records = self._records[-self.MAX_RECORDS:]
        self._save()
        return record

    def clear(self):
        self._records = []
        self._save()

    # ---- 读取 ----
    def state(self) -> dict:
        records = self._records
        scores = [record["score"] for record in records]
        best = max(scores) if scores else None
        today_start = _today_start()
        today = [record["score"] for record in records if record["t"] >= today_start]
        board = sorted(records, key=lambda record: (-record["score"], record["t"]))[: self.BOARD_ROWS]
        return {
            "records": list(reversed(records[-self.HISTORY_ROWS:])),
            "board": [{"rank": index + 1, **record} for index, record in enumerate(board)],
            "stats": {
                "count": len(records),
                "best": best,
                "average": round(sum(scores) / len(scores), 1) if scores else None,
                "today_best": max(today) if today else None,
                "today_count": len(today),
                "tier": tier_of(best) if best is not None else None,
            },
            "last": records[-1] if records else None,
        }


def _round(value, digits: int) -> float:
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return 0.0


def _today_start() -> float:
    now = time.localtime()
    return time.mktime((now.tm_year, now.tm_mon, now.tm_mday, 0, 0, 0, 0, 0, -1))
