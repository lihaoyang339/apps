"""BS Ring 2 protocol helpers (reverse-engineered from the official app's HCI log).

All packets on the command channel are 20 bytes and start with a command id. The ring keeps
local wall-clock time, so ring timestamps are "local time encoded as a Unix epoch".
"""
import asyncio
import struct
import time
from dataclasses import dataclass

from bleak import BleakScanner
from bleak.backends.corebluetooth.CentralManagerDelegate import CentralManagerDelegate
from bleak.backends.device import BLEDevice
from CoreBluetooth import CBUUID

RING_NAME = "BS Ring 2"
CMD_SERVICE = "000056ff-0000-1000-8000-00805f9b34fb"
CMD_CHAR = "000033f3-0000-1000-8000-00805f9b34fb"
RESP_CHAR = "000033f4-0000-1000-8000-00805f9b34fb"
BATTERY_CHAR = "00002a19-0000-1000-8000-00805f9b34fb"
HID_VID, HID_PID = 0x05AC, 0x0220

CMD_TIME = 0x01
CMD_REALTIME = 0x03  # reply: today's step total; the app polls it every 5s (also a keepalive)
CMD_STEPS_HISTORY = 0x10  # byte 1 = days ago; the reply also carries 0x11 sleep records
EVT_SLEEP_HISTORY = 0x11
CMD_HR_HISTORY = 0x16  # byte 1 = days ago
CMD_GESTURE = 0x1B
CMD_HR_MEASURE = 0x14  # 14 <seconds u32> <mode>: heart-rate-only measurement; readings come back as 0x14
CMD_HR_MEASURE_STOP = 0x15
EVT_HR_MEASURE_DONE = 0x27
CMD_TEMP_HISTORY = 0x39  # byte 1 = days ago; one record per worn quarter-hour, always ending with 23:45
CMD_FACTORY = 0x50  # 50 01 / 50 00: factory test mode, streams raw sensor packets (~1.6 Hz) while on
CMD_MEASURE = 0x23  # 23 01: one-off SpO2 (+HR/BP/fatigue) measurement, ~30s
EVT_LIVE_HR = 0x24  # also the final measurement result once bytes 2-5 are filled
EVT_MEASURE_DONE = 0x28

SLEEP_DEEP, SLEEP_LIGHT = 99, 40  # per-minute quality codes; the official app maps them to stages 3 / 2


def pkt(*parts: bytes) -> bytes:
    return b"".join(parts).ljust(20, b"\x00")


def u32(b: bytes, i: int) -> int:
    return int.from_bytes(b[i : i + 4], "little")


def local_epoch() -> int:
    # The official app sends "now" shifted by the UTC offset; the ring reports times the same way.
    now = time.time()
    return int(now + time.localtime(now).tm_gmtoff)


def ring_to_epoch(ring_ts: int) -> int:
    return ring_ts - time.localtime(ring_ts).tm_gmtoff


def time_sync() -> bytes:
    return pkt(bytes([CMD_TIME]), struct.pack("<I", local_epoch()))


def gesture_mode(on: bool) -> bytes:
    return pkt(bytes.fromhex("1b01010000001600080001"), b"\x01" if on else b"\x00")


def history_request(cmd: int, days_ago: int) -> bytes:
    return pkt(bytes([cmd, days_ago]))


def measure_request() -> bytes:
    return pkt(bytes([CMD_MEASURE, 0x01]))


def factory_mode(on: bool) -> bytes:
    return pkt(bytes([CMD_FACTORY, 0x01 if on else 0x00]))


def parse_accel(p: bytes) -> tuple[int, int, int] | None:
    """Factory-mode stream packet 50 00 00 ...: bytes 11-16 are X/Y/Z, int16 LE, ~1024 per g."""
    if len(p) < 17 or p[0] != CMD_FACTORY or p[1] != 0x00 or not any(p[3:17]):
        return None
    return struct.unpack("<hhh", p[11:17])


def hr_measure_request(seconds: int = 60) -> bytes:
    # What the official app's "measure heart rate" button sends: setHeartRateMode(true, 60, 0).
    return pkt(bytes([CMD_HR_MEASURE]), struct.pack("<I", seconds), b"\x00")


def pulse_light(on: bool) -> bytes:
    """Found by scanning, meaning unknown (maybe "find my ring"): 04 01 makes the green light blink
    in a steady rhythm, on or off the finger, until 3b 01. 04 00 does not stop it. Seen 2026-11-10."""
    return pkt(b"\x04\x01" if on else b"\x3b\x01")


def hr_measure_stop() -> bytes:
    return pkt(bytes([CMD_HR_MEASURE_STOP]))


def parse_hr_reading(p: bytes) -> "Sample | None":
    """0x14 notification during a heart-rate measurement: ring timestamp + bpm (0 while settling)."""
    if len(p) < 6 or p[0] != CMD_HR_MEASURE or not 30 <= p[5] <= 220:
        return None
    return Sample(ring_to_epoch(u32(p, 1)), p[5])


def init_sequence(gestures: bool = True) -> list[bytes]:
    # Same order the official app used right before enabling gestures.
    return [
        time_sync(),
        pkt(b"Hd6114186-6d48-4a67"),
        pkt(bytes.fromhex("190000173b010f01")),
        time_sync(),
        pkt(b"\x0c"),
        pkt(b"\x21zh-CN"),
        pkt(bytes([CMD_REALTIME])),
        gesture_mode(gestures),
    ]


@dataclass(frozen=True)
class Sample:
    t: int  # Unix epoch seconds
    value: int


def parse_hr_history(packets: list[bytes]) -> list[Sample]:
    """0x16 replies: f0 header, aa per-record headers, a0 chunks of 12 bpm values 10s apart."""
    out = []
    for p in packets:
        if len(p) < 20 or p[0] != CMD_HR_HISTORY or p[1] != 0xA0:
            continue
        t0 = ring_to_epoch(u32(p, 2))
        for i, bpm in enumerate(p[8:20]):
            if 30 <= bpm <= 220:
                out.append(Sample(t0 + i * 10, bpm))
    return out


def parse_steps_history(packets: list[bytes], now: float | None = None) -> list[Sample]:
    """0x10 replies: one record per 15 minutes, 15 per-minute step counts."""
    limit = (now or time.time()) + 3600
    out = []
    for p in packets:
        if len(p) < 20 or p[0] != CMD_STEPS_HISTORY:
            continue
        t0 = ring_to_epoch(u32(p, 1))
        vals = p[5:20]
        # Days without data come back as one all-zero placeholder slot (sometimes dated later
        # today); real records only exist for quarter-hours with steps, so skip empty ones.
        if t0 > limit or not any(vals):
            continue
        out.extend(Sample(t0 + i * 60, v) for i, v in enumerate(vals))
    return out


def parse_sleep_history(packets: list[bytes], now: float | None = None) -> list[Sample]:
    """0x11 records (sent with the 0x10 reply): one per sleeping quarter-hour, 15 per-minute codes."""
    limit = (now or time.time()) + 3600
    out = []
    for p in packets:
        if len(p) < 20 or p[0] != EVT_SLEEP_HISTORY:
            continue
        t0 = ring_to_epoch(u32(p, 1))
        if t0 > limit:
            continue
        out.extend(Sample(t0 + i * 60, v) for i, v in enumerate(p[5:20]) if v)
    return out


@dataclass(frozen=True)
class Temp:
    t: int
    skin: int  # hundredths of a degree C
    body: int


TEMP_RANGE = (2500, 4500)


TEMP_LAST_SLOT = 23 * 3600 + 45 * 60


def is_temp_end(p: bytes) -> bool:
    """Every 0x39 reply ends with the day's 23:45 slot: a reading, or all zeros if the ring wasn't worn."""
    return len(p) >= 5 and p[0] == CMD_TEMP_HISTORY and u32(p, 1) % 86400 == TEMP_LAST_SLOT


def parse_temp_history(packets: list[bytes], now: float | None = None) -> list[Temp]:
    """0x39 replies: ring time, then (skin, body) int16 pairs in 0.01 C, the same pair three times."""
    limit = (now or time.time()) + 3600
    out = []
    for p in packets:
        if len(p) < 9 or p[0] != CMD_TEMP_HISTORY:
            continue
        t = ring_to_epoch(u32(p, 1))
        skin, body = struct.unpack("<hh", p[5:9])
        if t > limit or not all(TEMP_RANGE[0] <= v <= TEMP_RANGE[1] for v in (skin, body)):
            continue
        out.append(Temp(t, skin, body))
    return out


@dataclass(frozen=True)
class Vitals:
    t: int
    hr: int
    systolic: int
    diastolic: int
    spo2: int
    fatigue: int


def parse_vitals(p: bytes, now: float | None = None) -> Vitals | None:
    """A 0x24 packet with an SpO2 value is a finished measurement (manual or the ring's own)."""
    if len(p) < 6 or p[0] != EVT_LIVE_HR or not 70 <= p[4] <= 100:
        return None
    return Vitals(int(now or time.time()), p[1], p[2], p[3], p[4], p[5])


CMD_BATTERY = 0x0B  # reply `0b <percent> <1 while charging>`; also pushed by the ring on every 1% change


def parse_battery(p: bytes) -> tuple[int, bool] | None:
    if len(p) >= 3 and p[0] == CMD_BATTERY and p[1] <= 100:
        return p[1], p[2] == 1
    return None


def parse_today_steps(p: bytes) -> int | None:
    if len(p) >= 9 and p[0] == CMD_REALTIME:
        return u32(p, 5)
    return None


def parse_live_hr(p: bytes) -> int | None:
    if len(p) >= 2 and p[0] == EVT_LIVE_HR and 30 <= p[1] <= 220:
        return p[1]
    return None


async def find_ring(timeout: float = 15) -> BLEDevice | None:
    # Once macOS has the ring connected as an HID device it stops advertising,
    # so first ask CoreBluetooth for already-connected peripherals.
    manager = CentralManagerDelegate()
    await asyncio.wait_for(manager.wait_until_ready(), 10)
    connected = manager.central_manager.retrieveConnectedPeripheralsWithServices_(
        [CBUUID.UUIDWithString_(CMD_SERVICE[4:8])]
    )
    for p in connected:
        if (p.name() or "") == RING_NAME:
            return BLEDevice(p.identifier().UUIDString(), p.name(), (p, manager))
    return await BleakScanner.find_device_by_name(RING_NAME, timeout=timeout)
