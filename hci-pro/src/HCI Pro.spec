# PyInstaller spec: builds dist/HCI Pro.app
from PyInstaller.utils.hooks import collect_submodules

hidden = (
    collect_submodules("bleak.backends.corebluetooth")
    + collect_submodules("webview.platforms")
    + ["CoreBluetooth", "CoreMotion", "Quartz", "AppKit", "Foundation", "WebKit", "libdispatch", "objc", "hid"]
)

a = Analysis(
    ["main.py"],
    pathex=["."],
    datas=[("ui", "ui")],
    hiddenimports=hidden,
    excludes=["tkinter", "pytest", "PIL"],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="HCI Pro", console=False, argv_emulation=False)
coll = COLLECT(exe, a.binaries, a.datas, name="HCI Pro")
app = BUNDLE(
    coll,
    name="HCI Pro.app",
    icon="assets/AppIcon.icns",
    bundle_identifier="local.jack.bsring2",  # retain the signed identity so Bluetooth / Accessibility grants survive the rename
    version="2.8.1",
    info_plist={
        "CFBundleDisplayName": "HCI Pro",
        "CFBundleShortVersionString": "2.8.1",
        "LSMinimumSystemVersion": "14.0",
        "NSHighResolutionCapable": True,
        "NSBluetoothAlwaysUsageDescription": "连接黑鲨 Ring 2 和 MPU-6050 手表，读取手势、运动、心率、睡眠和血氧。",
        "NSAppleEventsUsageDescription": "发送媒体键来切歌。",
        "NSMotionUsageDescription": "读取 AirPods 的头部角度，判断你是否在低头写字。只在这台 Mac 上处理。",
    },
)
