#!/usr/bin/env python3
import asyncio
import json
import math
import struct
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import serial
from bleak import BleakClient, BleakScanner
from serial.tools import list_ports


HOST = "127.0.0.1"
HTTP_PORT = 8777
ROOT = Path(__file__).resolve().parent
TELEMETRY_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"
BOOT_BUTTON_UUID = "6e400005-b5a3-f393-e0a9-e50e24dcca9e"
SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
DEFAULT_BLE_NAME = "ESP32-C3 IMU"
BLE_FRAME = struct.Struct("<BBHI6h")
BLE_GYRO_SCALES = {0xA1: 131.0, 0xA2: 65.5}

state_lock = threading.Lock()
state_condition = threading.Condition(state_lock)
state_revision = 0
state = {
    "connected": False,
    "connecting": False,
    "mode": None,
    "target": None,
    "error": None,
    "timestamp": None,
    "bootEvents": [],
    "sampleRate": 0,
    "accel": None,
    "raw": None,
    "gyro": None,
    "gyroRaw": None,
    "magnitude": None,
    "roll": None,
    "pitch": None,
    "sensorOk": None,
    "sensorFailures": None,
    "latencyMs": None,
    "deviceSampleMs": None,
    "droppedFrames": None,
    "receivedFrames": None,
    "protocol": None,
}

rate_lock = threading.Lock()
rate_window_start = time.monotonic()
rate_samples = 0
last_sample_monotonic = 0.0


def publish(**values):
    global state_revision
    with state_condition:
        state.update(values)
        state_revision += 1
        state_condition.notify_all()


def snapshot():
    with state_lock:
        return dict(state)


def emit_sample(values, source):
    global rate_window_start, rate_samples, last_sample_monotonic
    now = time.time()
    last_sample_monotonic = time.monotonic()
    with rate_lock:
        rate_samples += 1
        elapsed = time.monotonic() - rate_window_start
        if elapsed >= 1.0:
            rate = rate_samples / elapsed
            rate_samples = 0
            rate_window_start = time.monotonic()
        else:
            with state_lock:
                rate = state["sampleRate"]
    publish(
        connected=True,
        connecting=False,
        mode=source,
        error=None,
        timestamp=now,
        sampleRate=rate,
        **values,
    )


def parse_ble_payload(payload):
    fields = {}
    for item in payload.strip().split(","):
        if "=" in item:
            key, value = item.split("=", 1)
            fields[key] = float(value)
    return {
        "accel": [fields["x"], fields["y"], fields["z"]],
        "raw": None,
        "gyro": [
            fields.get("gx"),
            fields.get("gy"),
            fields.get("gz"),
        ],
        "gyroRaw": None,
        "magnitude": fields["mag"],
        "roll": fields["roll"],
        "pitch": fields["pitch"],
        "sensorOk": bool(int(fields.get("ok", 1))),
        "sensorFailures": int(fields.get("fail", 0)),
        "latencyMs": None,
    }


def parse_ble_notification(payload):
    if len(payload) != BLE_FRAME.size or payload[0] not in BLE_GYRO_SCALES:
        return {**parse_ble_payload(payload.decode("ascii")), "protocol": "BLE 文本"}
    version, status, sequence, sample_ms, *axes = BLE_FRAME.unpack(payload)
    corrected = bool(status & 0x80)
    failures = status & 0x7F if corrected else status
    raw, gyro_counts = axes[:3], axes[3:]
    x, y, z = accel = [value / 16384 for value in raw]
    return {
        "accel": accel, "raw": raw,
        "gyro": [value / BLE_GYRO_SCALES[version] for value in gyro_counts],
        "gyroRaw": None if corrected else gyro_counts,
        "magnitude": math.hypot(x, y, z),
        "roll": math.degrees(math.atan2(y, z)),
        "pitch": math.degrees(math.atan2(x, math.hypot(y, z))),
        "sensorOk": failures == 0, "sensorFailures": failures,
        "latencyMs": None, "deviceSampleMs": sample_ms,
        "sequence": sequence, "protocol": f"BLE 六轴 v{version & 0x0F}",
    }


class FrameCounter:
    def __init__(self, bits):
        self.mask = (1 << bits) - 1
        self.previous = None
        self.received = 0
        self.dropped = 0

    def track(self, values):
        sequence = values.pop("sequence", None)
        if sequence is None:
            return
        if self.previous is not None:
            advance = (sequence - self.previous) & self.mask
            if 0 < advance <= self.mask // 2:
                self.dropped += advance - 1
        self.previous = sequence
        self.received += 1
        values.update(droppedFrames=self.dropped, receivedFrames=self.received)


def parse_usb_line(line):
    parts = line.split(",")
    head = parts[0]
    if (head, len(parts)) in (("D2", 19), ("D3", 20), ("D3", 23)):
        return {
            "accel": [float(parts[2]), float(parts[3]), float(parts[4])],
            "roll": float(parts[5]),
            "pitch": float(parts[6]),
            "magnitude": float(parts[7]),
            "raw": [int(parts[8]), int(parts[9]), int(parts[10])],
            "gyroRaw": [int(parts[11]), int(parts[12]), int(parts[13])],
            "gyro": [float(parts[14]), float(parts[15]), float(parts[16])],
            "sensorOk": bool(int(parts[17])),
            "sensorFailures": int(parts[18]),
            "latencyMs": None,
            "sequence": int(parts[1]),
            "deviceSampleMs": int(parts[19]) if head == "D3" else None,
            "protocol": "USB " + head,
        }
    if len(parts) != 11 or parts[0] != "D":
        return None
    return {
        "accel": [float(parts[2]), float(parts[3]), float(parts[4])],
        "roll": float(parts[5]),
        "pitch": float(parts[6]),
        "magnitude": float(parts[7]),
        "raw": [int(parts[8]), int(parts[9]), int(parts[10])],
        "gyro": None,
        "gyroRaw": None,
        "sensorOk": True,
        "sensorFailures": 0,
        "latencyMs": None,
        "protocol": "USB D",
    }


def find_serial_port():
    ports = list(list_ports.comports())
    for port in ports:
        if "usbmodem" in port.device.lower() or port.vid == 0x303A:
            return port.device
    return None


def usb_worker(stop_event, config):
    port_name = config.get("port") or find_serial_port()
    if not port_name:
        raise RuntimeError("没有找到 ESP32 串口")
    publish(target=port_name)
    with serial.Serial(
        port_name,
        115200,
        timeout=0.1,
        write_timeout=0.2,
        exclusive=True,
    ) as port:
        port.dtr = False
        port.rts = False
        port.reset_input_buffer()
        buffer = bytearray()
        counter = FrameCounter(32)
        next_keepalive = 0.0
        supports_keepalive = False
        while not stop_event.is_set():
            now = time.monotonic()
            if supports_keepalive and now >= next_keepalive:
                port.write(b"K")
                next_keepalive = now + 1.0
            chunk = port.read(port.in_waiting or 1)
            if not chunk:
                continue
            buffer.extend(chunk)
            while b"\n" in buffer:
                line, _, remainder = buffer.partition(b"\n")
                buffer = bytearray(remainder)
                try:
                    values = parse_usb_line(line.strip().decode("ascii", "ignore"))
                except (TypeError, ValueError):
                    values = None
                if values and not stop_event.is_set():
                    supports_keepalive = values.get("protocol") == "USB D3"
                    counter.track(values)
                    emit_sample(values, "usb")


def ble_worker(stop_event, config):
    async def run():
        wanted = config.get("name") or DEFAULT_BLE_NAME

        def matches(device, advertisement):
            return wanted in (advertisement.local_name, device.name) or (
                wanted == DEFAULT_BLE_NAME and SERVICE_UUID in advertisement.service_uuids
            )

        while not stop_event.is_set():
            try:
                device = await BleakScanner.find_device_by_filter(matches, timeout=4.0)
                if stop_event.is_set():
                    return
                if device is None:
                    raise RuntimeError(f"等待 {wanted} 广播，正在重试")
                publish(target=device.address, connecting=True, error=None)
                counter = FrameCounter(16)
                last_frame = time.monotonic()

                def notification(_, data):
                    nonlocal last_frame
                    if stop_event.is_set():
                        return
                    try:
                        values = parse_ble_notification(data)
                    except (ValueError, KeyError, OverflowError, struct.error):
                        return
                    last_frame = time.monotonic()
                    counter.track(values)
                    emit_sample(values, "ble")

                def boot_button(_, data):
                    if not stop_event.is_set() and len(data) == 1 and 1 <= data[0] <= 5:
                        with state_lock:
                            events = state["bootEvents"]
                            seq = events[-1][0] + 1 if events else 1
                            state["bootEvents"] = events[-23:] + [(seq, time.monotonic(), data[0])]

                async with BleakClient(device, timeout=8) as client:
                    if stop_event.is_set():
                        return
                    await client.start_notify(TELEMETRY_UUID, notification)
                    if client.services.get_characteristic(BOOT_BUTTON_UUID):
                        try:
                            await client.start_notify(BOOT_BUTTON_UUID, boot_button)
                        except Exception as exc:
                            print(f"BOOT notification unavailable: {exc}", flush=True)
                    last_frame = time.monotonic()
                    while not stop_event.is_set() and client.is_connected:
                        if time.monotonic() - last_frame > 2.5:
                            raise RuntimeError("BLE 已连接，但没有收到有效数据")
                        await asyncio.sleep(0.15)
                if not stop_event.is_set():
                    raise RuntimeError("BLE 已断开，正在重连")
            except Exception as exc:
                if stop_event.is_set():
                    return
                publish(connected=False, connecting=True, error=str(exc), timestamp=None,
                        sampleRate=0, deviceSampleMs=None, droppedFrames=None, receivedFrames=None)
                await asyncio.sleep(0.8)

    asyncio.run(run())


def wifi_worker(stop_event, config):
    base_url = (config.get("url") or "http://192.168.4.1").rstrip("/")
    endpoint = base_url + "/api"
    publish(target=base_url)
    failures = 0
    while not stop_event.is_set():
        started = time.monotonic()
        try:
            with urllib.request.urlopen(endpoint, timeout=1.5) as response:
                data = json.load(response)
            if not data.get("ok"):
                raise RuntimeError(data.get("error") or "ESP32 没有有效数据")
            failures = 0
            emit_sample(
                {
                    "accel": data["accel"],
                    "raw": data["raw"],
                    "gyro": data.get("gyro"),
                    "gyroRaw": data.get("gyroRaw"),
                    "magnitude": data["mag"],
                    "roll": data["roll"],
                    "pitch": data["pitch"],
                    "sensorOk": data.get("sensorOk"),
                    "sensorFailures": data.get("sensorFailures"),
                    "latencyMs": data.get("ageMs"),
                    "deviceSampleMs": data.get("sampleMs"),
                },
                "wifi",
            )
        except Exception:
            failures += 1
            if failures >= 5:
                raise RuntimeError(f"无法连接 Wi-Fi 数据源 {endpoint}")
        elapsed = time.monotonic() - started
        stop_event.wait(max(0.01, 0.033 - elapsed))


class SessionController:
    def __init__(self):
        self._lock = threading.Lock()
        self._stop_event = None
        self._thread = None

    def connect(self, config):
        global last_sample_monotonic, rate_window_start, rate_samples
        mode = config.get("mode")
        workers = {"usb": usb_worker, "ble": ble_worker, "wifi": wifi_worker}
        if mode not in workers:
            raise ValueError("连接方式必须是 usb、ble 或 wifi")
        self.disconnect()
        with self._lock:
            stop_event = threading.Event()
            self._stop_event = stop_event
            last_sample_monotonic = 0.0
            with rate_lock:
                rate_window_start = time.monotonic()
                rate_samples = 0
            publish(
                connected=False,
                connecting=True,
                mode=mode,
                target=None,
                error=None,
                timestamp=None,
                sampleRate=0,
                accel=None,
                raw=None,
                gyro=None,
                gyroRaw=None,
                magnitude=None,
                roll=None,
                pitch=None,
                sensorOk=None,
                sensorFailures=None,
                latencyMs=None,
                deviceSampleMs=None,
                droppedFrames=None,
                receivedFrames=None,
                protocol=None,
            )

            def run():
                try:
                    workers[mode](stop_event, config)
                except Exception as exc:
                    if not stop_event.is_set():
                        publish(
                            connected=False,
                            connecting=False,
                            sampleRate=0,
                            error=str(exc),
                        )
                finally:
                    if not stop_event.is_set():
                        publish(connected=False, connecting=False, sampleRate=0)

            self._thread = threading.Thread(target=run, daemon=True)
            self._thread.start()
            if mode != "ble":
                threading.Thread(
                    target=self._watch_samples,
                    args=(stop_event,),
                    daemon=True,
                ).start()

    @staticmethod
    def _watch_samples(stop_event):
        while not stop_event.wait(0.25):
            with state_lock:
                connected = state["connected"]
            if not connected or not last_sample_monotonic:
                continue
            stale_seconds = time.monotonic() - last_sample_monotonic
            if stale_seconds > 2.5:
                publish(
                    connected=False,
                    connecting=False,
                    sampleRate=0,
                    error=f"数据流已中断，超过 {stale_seconds:.1f} 秒没有收到样本",
                )
                stop_event.set()
                return

    def disconnect(self):
        with self._lock:
            stop_event = self._stop_event
            thread = self._thread
            self._stop_event = None
            self._thread = None
        if stop_event:
            stop_event.set()
        if thread and thread.is_alive():
            thread.join(timeout=2.0)
        publish(connected=False, connecting=False, mode=None, target=None, error=None)


controller = SessionController()


class QuietHTTPServer(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        error = sys.exc_info()[1]
        if isinstance(error, (BrokenPipeError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)


class Handler(BaseHTTPRequestHandler):
    def send_json(self, code, payload):
        body = json.dumps(payload, separators=(",", ":")).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/events":
            self.stream_events()
            return
        if path == "/api/state":
            self.send_json(200, snapshot())
            return
        if path == "/api/options":
            serial_keywords = ("usbmodem", "usbserial", "wchusb", "slab")
            ports = [
                {"device": p.device, "description": p.description}
                for p in list_ports.comports()
                if any(keyword in p.device.lower() for keyword in serial_keywords)
                or p.vid == 0x303A
            ]
            self.send_json(
                200,
                {
                    "ports": ports,
                    "preferredPort": find_serial_port(),
                    "bleName": "ESP32-C3 IMU",
                    "wifiUrl": "http://192.168.4.1",
                },
            )
            return

        file_path = ROOT / "index.html"
        if path not in ("/", "/index.html") or not file_path.exists():
            self.send_error(404)
            return
        body = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            self.send_json(400, {"message": "请求格式错误"})
            return
        if self.path == "/api/connect":
            try:
                controller.connect(payload)
                self.send_json(200, {"message": "开始连接"})
            except Exception as exc:
                self.send_json(400, {"message": str(exc)})
            return
        if self.path == "/api/disconnect":
            controller.disconnect()
            self.send_json(200, {"message": "已断开"})
            return
        self.send_error(404)

    def stream_events(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        last_revision = -1
        last_keepalive = time.monotonic()
        try:
            while True:
                with state_condition:
                    if state_revision == last_revision:
                        state_condition.wait(timeout=0.5)
                    revision = state_revision
                    current = dict(state) if revision != last_revision else None
                if current is not None:
                    data = json.dumps(current, separators=(",", ":")).encode()
                    self.wfile.write(b"data: " + data + b"\n\n")
                    self.wfile.flush()
                    last_revision = revision
                    last_keepalive = time.monotonic()
                elif time.monotonic() - last_keepalive >= 5:
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
                    last_keepalive = time.monotonic()
        except (BrokenPipeError, ConnectionResetError, OSError):
            return

    def log_message(self, format, *args):
        return


def main():
    server = QuietHTTPServer((HOST, HTTP_PORT), Handler)
    print(f"IMU Studio: http://{HOST}:{HTTP_PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        controller.disconnect()
        server.server_close()


if __name__ == "__main__":
    main()
