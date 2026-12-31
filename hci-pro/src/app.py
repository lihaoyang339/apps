"""Desktop HCI Pro app: pywebview window + menu bar item on top of the input service."""
import datetime as dt
import os
import plistlib
import sys
import threading
import time
from pathlib import Path

import objc
import webview
from AppKit import NSApp, NSImage, NSImageLeft, NSMenu, NSMenuItem, NSObject, NSStatusBar, NSVariableStatusItemLength
from PyObjCTools import AppHelper

import health
import hotkey
import shortcuts
from hud import Hud
from lid_frame import show_frame
from lid_power import LidPower
from engine import ACTIONS, MAX_GESTURES, MEDIA_ACTIONS, MODE_ACTIONS, MODES, STATE_SHORT, STATES
from service import RingService

FROZEN = getattr(sys, "frozen", False)
ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
# Packaged: the .app this process runs from. From source: the RingControl.app wrapper.
APP_BUNDLE = Path(sys.executable).resolve().parents[2] if FROZEN else ROOT / "RingControl.app"
LAUNCH_AGENT = Path.home() / "Library" / "LaunchAgents" / "local.jack.ringcontrol.plist"


def autostart_enabled() -> bool:
    return LAUNCH_AGENT.exists()


def set_autostart(on: bool):
    if on:
        LAUNCH_AGENT.parent.mkdir(parents=True, exist_ok=True)
        plist = {
            "Label": "local.jack.ringcontrol",
            "ProgramArguments": ["/usr/bin/open", str(APP_BUNDLE)]
            if FROZEN
            else ["/usr/bin/open", "-n", str(APP_BUNDLE), "--args", "main.py"],
            "RunAtLoad": True,
        }
        LAUNCH_AGENT.write_bytes(plistlib.dumps(plist))
    elif LAUNCH_AGENT.exists():
        LAUNCH_AGENT.unlink()


def migrate_autostart():
    """Keep login launch enabled when the renamed app replaces BS Ring.app."""
    if not FROZEN or not LAUNCH_AGENT.exists():
        return
    try:
        current = plistlib.loads(LAUNCH_AGENT.read_bytes())
        args = current.get("ProgramArguments", [])
        if any("BS Ring.app" in str(arg) or "RingControl.app" in str(arg) for arg in args):
            set_autostart(True)
    except (OSError, ValueError, plistlib.InvalidFileException):
        pass


class Api:
    def __init__(self, service: RingService, on_config_change, lid_power=None):
        self._service = service
        self._on_config_change = on_config_change
        self._lid_power = lid_power

    def state(self):
        s = self._service
        return {
            "status": {
                **s.status,
                "storm_until": s.storm.paused_until if s.storm.paused_until > time.time() else None,
                "accessibility": shortcuts.can_post_events(),
            },
            "config": s.config.to_dict(),
            "actions": ACTIONS,
            "media_actions": MEDIA_ACTIONS,
            "modes": MODES,
            "states": STATES,
            "mode_actions": MODE_ACTIONS,
            "max_gestures": MAX_GESTURES,
            "events": s.events(),
            "autostart": autostart_enabled(),
            "spo2_auto_min": s.spo2_auto_min,
            "coin": s.coin_status(),
            "lid_power": self._lid_power.state() if self._lid_power else None,
            "watch": s.watch_state(),
            "hotkey_label": hotkey.describe(s.config.hotkey),
        }

    def set_config(self, changes):
        if changes.get("mode") in MODES:  # the sidebar's mode list
            self._service.picked_mode(changes["mode"])
        cfg = self._service.update_config(changes)
        self._on_config_change()
        return cfg

    def toggle_lid_power(self):
        return self._lid_power.toggle()

    def sync(self):
        self._service.request_sync()
        return True

    def set_state(self, state):
        return self._service.set_state(state)

    def pause_hotkey(self, paused):
        # While the settings page records a new combo, the old one must not fire.
        self._service.pause_hotkeys(bool(paused))
        return True

    def record_posture(self, pid):
        return self._service.record_posture(str(pid))

    def clear_posture(self, pid):
        self._service.clear_posture(str(pid))
        return True

    def lab_samples(self, since):
        return self._service.lab_samples(float(since or 0))

    def trial(self, label):
        return self._service.trial(label if label in ("real", "false") else None)

    def resume_gestures(self):
        self._service.resume_gestures()
        return True

    def set_input_device(self, device):
        return self._service.select_input_device(str(device))

    def record_watch_gesture(self, gesture_id):
        return self._service.record_watch_gesture(str(gesture_id))

    def clear_watch_gesture(self, gesture_id):
        return self._service.clear_watch_gesture(str(gesture_id))

    def watch_sample_wave(self, gesture_id, index=-1):
        return self._service.watch_sample_wave(str(gesture_id), index)

    def trim_watch_sample(self, gesture_id, index, start, end):
        return self._service.trim_watch_sample(str(gesture_id), index, start, end)

    def add_watch_gesture(self, name):
        return self._service.add_watch_gesture(str(name))

    def update_watch_gesture(self, gesture_id, changes):
        return self._service.update_watch_gesture(str(gesture_id), changes or {})

    def delete_watch_gesture(self, gesture_id):
        return self._service.delete_watch_gesture(str(gesture_id))

    def reset_watch_gestures(self):
        return self._service.reset_watch_gestures()

    def set_watch_enabled(self, enabled):
        return self._service.set_watch_enabled(bool(enabled))

    def set_watch_boot_action(self, action, press="short"):
        return self._service.set_watch_boot_action(str(action), str(press))

    def set_watch_mode(self, mode):
        return self._service.set_watch_mode(str(mode))

    def set_watch_threshold(self, value):
        return self._service.set_watch_threshold(value)

    def reconnect_watch(self):
        return self._service.reconnect_watch()

    def punch_state(self):
        return self._service.punch_state()

    def punch_arm(self, on):
        return self._service.set_punch_armed(bool(on))

    def punch_clear(self):
        return self._service.clear_punch()

    def watch_frames(self, since):
        return self._service.watch_frames(since)

    def apps(self):
        return shortcuts.installed_apps()

    def open_accessibility(self):
        shortcuts.open_accessibility_settings()
        return True

    def measure(self, kind="spo2"):
        self._service.request_measure("hr" if kind == "hr" else "spo2")
        return True

    def calibrate_presence(self):
        self._service.calibrate_presence()
        return True

    def set_lamp(self, mode):
        return self._service.set_lamp(mode)

    def set_coin(self, on):
        return self._service.set_coin(bool(on))

    def arm_coin(self):
        return self._service.arm_coin()

    def set_coin_config(self, changes):
        return self._service.set_coin_config(changes or {})

    def set_spo2_auto(self, minutes):
        return self._service.set_spo2_auto_min(minutes)

    def vitals(self, date):
        t0, t1 = health.day_bounds(date)
        return self._service.store.vitals(t0, t1)

    def set_autostart(self, on):
        set_autostart(bool(on))
        return autostart_enabled()

    def days(self):
        lo, hi = self._service.store.data_range()
        if lo is None:
            return []
        d, end = dt.date.fromtimestamp(lo), dt.date.fromtimestamp(hi)
        out = []
        while d <= end:
            out.append(d.isoformat())
            d += dt.timedelta(days=1)
        return out

    def day(self, date):
        store = self._service.store
        return {"summary": health.day_summary(store, date), "sleep": health.sleep_for(store, date)}

    def hr_samples(self, date):
        t0, t1 = health.day_bounds(date)
        return self._service.store.hr(t0, t1)


class MenuTarget(NSObject):
    def initWithApp_(self, app):
        self = objc.super(MenuTarget, self).init()
        self.app = app
        return self

    def show_(self, _sender):
        self.app.show_window()

    def toggle_(self, _sender):
        self.app.toggle_gestures()

    def resume_(self, _sender):
        self.app.service.resume_gestures()

    def mode_(self, _sender):
        self.app.hud.show(STATES[self.app.service.cycle_state()])

    def coin_(self, _sender):
        self.app.service.set_coin(not self.app.service.coin_enabled)
        self.app._refresh_menu()

    def sync_(self, _sender):
        self.app.service.request_sync()

    def measure_(self, _sender):
        self.app.service.request_measure("spo2")

    def measureHr_(self, _sender):
        self.app.service.request_measure("hr")

    def quit_(self, _sender):
        self.app.quit()


class DesktopApp:
    def __init__(self):
        migrate_autostart()
        self.service = RingService()
        self.service.on_config_change = lambda: self._refresh_menu()
        self.hud = Hud()
        self.service.on_hud = self.hud.show
        self.quitting = False
        self.lid_power = LidPower()
        self._lid_frame = None
        self._frame_on = False
        self.window = webview.create_window(
            "HCI Pro",
            str(ROOT / "ui" / "index.html"),
            js_api=Api(self.service, self._refresh_menu, self.lid_power),
            width=1120,
            height=780,
            min_size=(920, 640),
        )
        self.window.events.closing += self._on_closing

    def _on_closing(self):
        if self.quitting:
            return True
        self.window.hide()
        return False

    def show_window(self):
        self.window.show()
        NSApp.activateIgnoringOtherApps_(True)

    def toggle_gestures(self):
        self.service.update_config({"enabled": not self.service.config.enabled})
        self._refresh_menu()

    def quit(self):
        self.quitting = True
        self.lid_power.stop()
        self.service.stop()
        self.window.destroy()

    def _build_status_item(self):
        self.target = MenuTarget.alloc().initWithApp_(self)
        self.item = NSStatusBar.systemStatusBar().statusItemWithLength_(NSVariableStatusItemLength)
        icon = NSImage.alloc().initWithContentsOfFile_(str(ROOT / "ui" / "img" / "menubar.png"))
        icon.setSize_((18, 18))
        icon.setTemplate_(True)  # macOS draws it white on a dark menu bar, black on a light one
        self.item.button().setImage_(icon)
        self.item.button().setImagePosition_(NSImageLeft)
        menu = NSMenu.alloc().init()
        menu.setAutoenablesItems_(False)
        for title, sel in (("打开 HCI Pro 控制台", "show:"), ("", "toggle:"), ("", "mode:"), ("掷硬币模式", "coin:"), ("立即恢复手势（解除乱触暂停）", "resume:"), ("立即同步戒指数据", "sync:"), ("测一次心率", "measureHr:"), ("测一次血氧", "measure:")):
            mi = NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(title, sel, "")
            mi.setTarget_(self.target)
            menu.addItem_(mi)
        menu.addItem_(NSMenuItem.separatorItem())
        mi = NSMenuItem.alloc().initWithTitle_action_keyEquivalent_("退出", "quit:", "q")
        mi.setTarget_(self.target)
        menu.addItem_(mi)
        self.toggle_item = menu.itemAtIndex_(1)
        self.mode_item = menu.itemAtIndex_(2)
        self.coin_item = menu.itemAtIndex_(3)
        self.item.setMenu_(menu)
        self._refresh_menu()

    def _refresh_menu(self):
        if not hasattr(self, "toggle_item"):
            return

        def update():
            on = self.service.config.enabled
            self.toggle_item.setTitle_("手势控制：" + ("已开启" if on else "已关闭"))
            self.toggle_item.setState_(1 if on else 0)
            state = self.service.config.state
            self.mode_item.setTitle_(f"当前：{STATES[state]}（点击切换到下一个）")
            coin = self.service.coin_enabled
            self.coin_item.setTitle_("掷硬币模式：" + ("已开启" if coin else "已关闭"))
            self.coin_item.setState_(1 if coin else 0)
            self.item.button().setTitle_(f" {STATE_SHORT[state]}" if STATE_SHORT[state] else "")
            self.item.button().setAlphaValue_(1.0 if on else 0.45)

        AppHelper.callAfter(update)

    def _sync_lid_frame(self):
        if self.quitting:
            return
        try:
            active = bool(self.lid_power.state().get("active"))
            if active != self._frame_on:
                self._lid_frame = show_frame(self.window.native, self._lid_frame, active)
                self._frame_on = active
        finally:
            AppHelper.callLater(1, self._sync_lid_frame)

    def _started(self):
        AppHelper.callAfter(self._sync_lid_frame)
        AppHelper.callAfter(self._build_status_item)
        AppHelper.callAfter(self.window.show)
        AppHelper.callAfter(lambda: NSApp.activateIgnoringOtherApps_(True))
        self.service.start()
        if os.environ.get("RINGCONTROL_SELFTEST"):
            threading.Timer(12, self._selftest).start()

    def _selftest(self):
        # Reads the rendered window back through the JS bridge so it can be checked headlessly.
        probe = """JSON.stringify({
          conn: document.getElementById('ov-conn').textContent,
          battery: document.getElementById('ov-battery').textContent,
          steps: document.getElementById('ov-steps').textContent,
          sync: document.getElementById('ov-sync').textContent,
          overviewPoints: document.querySelectorAll('#ov-hr-chart circle').length,
          sleep: document.getElementById('ov-sleep').innerText.slice(0, 80),
          mapping: [...document.querySelectorAll('#g-mapping select')].map(s => s.value),
          gestureState: document.querySelector('#mode-list button.on')?.textContent,
          dayOptions: document.querySelector('.date-nav select')?.options.length,
          events: document.querySelectorAll('#ov-events li').length
        })"""
        print("SELFTEST overview", self.window.evaluate_js(probe), flush=True)
        self.window.evaluate_js("document.querySelector('[data-page=watch-actions]').click()")
        time.sleep(1)
        devices = """JSON.stringify({
          source: document.getElementById('device-summary').textContent,
          selected: document.querySelector('#device-seg button.on')?.textContent,
          ringNavHidden: document.getElementById('ring-nav').hidden,
          watchNavHidden: document.getElementById('watch-nav').hidden,
          watchState: document.getElementById('watch-device-state').textContent,
          watchGestures: document.querySelectorAll('#watch-gestures .watch-gesture').length,
          watchAdd: !!document.getElementById('watch-add-form'),
          watchModeButtons: document.querySelectorAll('#watch-sidebar-modes button').length,
          watchActionRows: document.querySelectorAll('#watch-action-mapping .map-row').length,
          imuStudio: document.getElementById('imu-studio-frame')?.getAttribute('src'),
          watchApi: typeof window.pywebview?.api,
          threshold: document.getElementById('watch-threshold').value,
          pageVisible: document.getElementById('page-watch-actions').classList.contains('active')
        })"""
        print("SELFTEST watch workspace", self.window.evaluate_js(devices), flush=True)
        debug = """JSON.stringify({
          modesCount: document.querySelectorAll('#watch-sidebar-modes button').length,
          modesHTML: document.getElementById('watch-sidebar-modes').innerHTML.slice(0, 160),
          switchHidden: document.getElementById('watch-mode-switch').hidden,
          modesType: typeof WATCH_MODES,
          modesKeys: typeof WATCH_MODES === 'object' ? Object.keys(WATCH_MODES) : null,
          gestureNames: [...document.querySelectorAll('#watch-gestures .watch-gesture input')].map(i => i.value),
          actionModeText: document.getElementById('watch-action-mode').textContent,
          uiError: document.getElementById('device-summary').textContent
        })"""
        print("SELFTEST watch debug", self.window.evaluate_js(debug), flush=True)
        self.window.evaluate_js("document.querySelector('[data-page=overview]').click()")
        for page, sel in (("hr", "#hr-chart circle"), ("sleep", "#sleep-chart rect"), ("steps", "#steps-chart rect")):
            self.window.evaluate_js(f"document.querySelector('[data-page={page}]').click()")
            time.sleep(2)
            self.window.evaluate_js(f"document.querySelector('[data-for={page}] [data-d=\"-1\"]').click()")
            time.sleep(2)
            n = self.window.evaluate_js(f"document.querySelectorAll('{sel}').length")
            cards = self.window.evaluate_js(f"document.getElementById('{page}-cards').innerText.replace(/\\n/g, ' ').slice(0, 120)")
            print(f"SELFTEST {page}: {n} marks | {cards}", flush=True)
        self.window.evaluate_js("document.querySelector('[data-page=overview]').click()")
        before = self.service.config.state
        for st in ("off", before if before != "off" else "music"):
            self.window.evaluate_js(f"document.querySelector('#mode-list button[data-k={st}]').click()")
            time.sleep(3)
            print(f"SELFTEST mode {st}: state={self.service.config.state}", flush=True)
        for _ in range(120):
            if not self.service.status["syncing"]:
                break
            time.sleep(1)
        time.sleep(3)
        self.window.evaluate_js("document.getElementById('btn-sync').click()")
        time.sleep(2)
        print("SELFTEST sync clicked, syncing =", self.service.status["syncing"], flush=True)
        for _ in range(120):
            if not self.service.status["syncing"]:
                break
            time.sleep(1)
        self.window.evaluate_js("document.querySelector('[data-page=spo2]').click()")
        time.sleep(1)
        self.window.evaluate_js("document.querySelector('#page-spo2 .measure-btn').click()")
        for _ in range(100):
            time.sleep(1)
            if not self.service.status["measuring"] and _ > 3:
                break
        time.sleep(3)
        spo2 = self.window.evaluate_js(
            "JSON.stringify({cards: document.getElementById('spo2-cards').innerText.replace(/\\n/g, ' '), "
            "points: document.querySelectorAll('#spo2-chart circle').length, "
            "rows: document.querySelectorAll('#spo2-table tr').length, auto: document.getElementById('spo2-auto').value})"
        )
        print("SELFTEST spo2", spo2, "| last_vitals =", self.service.status["last_vitals"], flush=True)
        self.window.evaluate_js("document.querySelector('[data-page=hr]').click()")
        time.sleep(1)
        self.window.evaluate_js("document.querySelector('#page-hr .measure-btn').click()")
        for _ in range(90):
            time.sleep(1)
            if not self.service.status["measuring"] and _ > 3:
                break
        card = self.window.evaluate_js("document.getElementById('ov-hr').textContent + ' | ' + document.getElementById('ov-hr-sub').textContent")
        print("SELFTEST hr measure", self.service.status["last_hr_measure"], "| overview card:", card, flush=True)
        self.window.evaluate_js("document.querySelector('[data-page=sleep]').click()")
        time.sleep(2)
        note = self.window.evaluate_js("document.getElementById('sleep-cards').innerText.replace(/\\n/g, ' ') + ' | ' + document.getElementById('sleep-note').textContent.slice(0, 30)")
        print("SELFTEST sleep today", note, flush=True)

    def run(self):
        self._install_dock_reopen()
        webview.start(self._started)

    def _install_dock_reopen(self):
        # Clicking the Dock icon while the window is hidden should bring the console back.
        from webview.platforms.cocoa import BrowserView

        def reopen(_delegate, _app, _has_visible):
            self.show_window()
            return True

        objc.classAddMethods(
            BrowserView.AppDelegate,
            [objc.selector(reopen, selector=b"applicationShouldHandleReopen:hasVisibleWindows:", signature=b"Z@:@Z")],
        )


def main():
    DesktopApp().run()


if __name__ == "__main__":
    main()
