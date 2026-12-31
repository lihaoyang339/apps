"""Temporary macOS power settings for a closed-lid session."""
import atexit
import ctypes
import os
import tempfile
import threading
from pathlib import Path

STATE_DIR = Path("/private/var/run/local.jack.hcipro-lid")

# One privileged process serves the app session. It only accepts on/off via the request directory.
WORKER = r"""
set -eu
PATH=/usr/bin:/bin:/usr/sbin:/sbin
lease=$1
app_pid=$2
app_start=$(/bin/ps -p "$app_pid" -o lstart=)
[ -n "$app_start" ] && [ -d "$lease" ] || exit 1
lock=/private/var/run/local.jack.hcipro-lid
mkdir -m 755 "$lock" || exit 1

sleep_changed=0
battery_changed=0
ac_changed=0
cleanup() {
    if [ "$sleep_changed" = 1 ]; then pmset -a disablesleep 0 || return 1; sleep_changed=0; fi
    if [ "$ac_changed" = 1 ]; then pmset -c lowpowermode "$ac" || return 1; ac_changed=0; fi
    if [ "$battery_changed" = 1 ]; then pmset -b lowpowermode "$battery" || return 1; battery_changed=0; fi
    return 0
}
finish() {
    trap - EXIT HUP INT TERM
    until cleanup; do sleep 2; done
    rm -f "$lock/active" "$lock/ready"
    rmdir "$lock"
    if [ "$1" = 0 ]; then printf "%s\n" restored; fi
}
trap 'finish "$?"' EXIT
trap 'exit 1' HUP INT TERM

enable() {
    settings=$(pmset -g custom)
    ac=$(printf '%s\n' "$settings" | awk '/^[^[:space:]]/ { ac=($0=="AC Power:") } ac && $1=="lowpowermode" {print $2}')
    battery=$(printf '%s\n' "$settings" | awk '/^[^[:space:]]/ { batt=($0=="Battery Power:") } batt && $1=="lowpowermode" {print $2}')
    case "$ac" in 0|2) ac_changed=1; pmset -c lowpowermode 1 ;; esac
    case "$battery" in 0|2) battery_changed=1; pmset -b lowpowermode 1 ;; esac
    if pmset -g | grep -q 'SleepDisabled[[:space:]]*0'; then
        sleep_changed=1
        pmset -a disablesleep 1
    fi
    pmset -g | grep -q 'SleepDisabled[[:space:]]*1' || exit 1
    printf '%s\n' "$lease" > "$lock/active"
}

printf '%s\n' "$lease" > "$lock/ready"
closed=No
while [ -d "$lease" ] && [ "$(/bin/ps -p "$app_pid" -o lstart=)" = "$app_start" ]; do
    if [ -d "$lease/requested" ]; then
        if [ ! -f "$lock/active" ]; then enable; fi
        lid=$(ioreg -rd1 -c IOPMrootDomain | awk '/"AppleClamshellState"/ { print $NF }')
        if [ "$lid" = Yes ] && [ "$closed" != Yes ]; then
            pmset displaysleepnow || true
        fi
        closed=$lid
    elif [ -f "$lock/active" ]; then
        cleanup || exit 1
        rm -f "$lock/active"
        closed=No
    fi
    sleep 1
done
"""

def run_authorized(lease):
    security = ctypes.CDLL("/System/Library/Frameworks/Security.framework/Security")
    libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
    pointer = ctypes.c_void_p
    security.AuthorizationCreate.argtypes = [pointer, pointer, ctypes.c_uint, ctypes.POINTER(pointer)]
    security.AuthorizationExecuteWithPrivileges.argtypes = [
        pointer, ctypes.c_char_p, ctypes.c_uint, ctypes.POINTER(ctypes.c_char_p), ctypes.POINTER(pointer),
    ]
    security.AuthorizationFree.argtypes = [pointer, ctypes.c_uint]
    libc.fgets.argtypes = [pointer, ctypes.c_int, pointer]
    libc.fgets.restype = pointer
    libc.fclose.argtypes = [pointer]

    authorization = pointer()
    error = security.AuthorizationCreate(None, None, 0, ctypes.byref(authorization))
    if error:
        return error
    pipe = pointer()
    args = (ctypes.c_char_p * 6)(b"-c", WORKER.encode(), b"lid-power", os.fsencode(lease),
                                str(os.getpid()).encode(), None)
    try:
        error = security.AuthorizationExecuteWithPrivileges(
            authorization, b"/bin/sh", 0, args, ctypes.byref(pipe),
        )
        if error:
            return error
        line = ctypes.create_string_buffer(256)
        last_line = b""
        while libc.fgets(line, len(line), pipe):
            last_line = line.value.strip()
        return 0 if last_line == b"restored" else 1
    finally:
        if pipe:
            libc.fclose(pipe)
        security.AuthorizationFree(authorization, 0)


class LidPower:
    def __init__(self):
        self._lock = threading.Lock()
        self._lease = None
        self._error = ""
        atexit.register(self.stop)

    def _marker_matches(self, name):
        try:
            return (STATE_DIR / name).read_text().strip() == self._lease.name
        except OSError:
            return False

    def _state(self):
        if self._lease is None:
            return {"phase": "off", "error": self._error}
        requested = (Path(self._lease.name) / "requested").is_dir()
        active = self._marker_matches("active")
        if requested:
            phase = "on" if active else "enabling" if self._marker_matches("ready") else "starting"
        else:
            phase = "stopping" if active else "off"
        return {"phase": phase, "error": "", "active": active}

    def state(self):
        with self._lock:
            return self._state()

    def toggle(self):
        with self._lock:
            phase = self._state()["phase"]
            if phase == "off":
                self._error = ""
                start_worker = self._lease is None
                if start_worker:
                    self._lease = tempfile.TemporaryDirectory(prefix="hcipro-lid-", dir="/private/tmp")
                (Path(self._lease.name) / "requested").mkdir()
                if start_worker:
                    threading.Thread(target=self._run, args=(self._lease.name,), daemon=True).start()
            elif phase == "on":
                (Path(self._lease.name) / "requested").rmdir()
            return self._state()

    def _run(self, lease):
        try:
            result = run_authorized(lease)
            if result not in (0, -60006):
                print(f"合盖运行失败（{result}）", flush=True)
                error = "无法开启合盖运行，请检查管理员授权和系统电源设置"
            else:
                error = ""
        except (AttributeError, OSError):
            error = "无法启动 macOS 电源控制"
        with self._lock:
            self._lease.cleanup()
            self._lease = None
            self._error = error

    def stop(self):
        with self._lock:
            if self._lease is not None:
                self._lease.cleanup()
