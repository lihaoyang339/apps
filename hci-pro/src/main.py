"""Entry point: RingControl.app runs `main.py` from source; PyInstaller builds HCI Pro.app."""
import sys
from pathlib import Path

if sys.argv[1:] == ["--smoke-test"]:
    import platform
    import app, objc, webview, CoreBluetooth, CoreMotion, Quartz, hid, CoreFoundation
    assert (app.ROOT / "ui/index.html").is_file()
    print("HCI Pro", platform.machine(), "OK")
    raise SystemExit(0)

if getattr(sys, "frozen", False):
    # A packaged app has no terminal; keep the same log the source build writes next to main.py.
    log_dir = Path.home() / "Library" / "Logs" / "HCI Pro"
    log_dir.mkdir(parents=True, exist_ok=True)
    sys.stdout = sys.stderr = open(log_dir / "main.log", "w", buffering=1, encoding="utf-8")

from app import main  # noqa: E402

main()
