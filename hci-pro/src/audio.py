"""Which processes are currently playing audio (CoreAudio process objects, macOS 14+)."""
import ctypes
import struct

_ca = ctypes.CDLL("/System/Library/Frameworks/CoreAudio.framework/CoreAudio")
_cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")


def _fourcc(s: str) -> int:
    return struct.unpack(">I", s.encode())[0]


class _Addr(ctypes.Structure):
    _fields_ = [("selector", ctypes.c_uint32), ("scope", ctypes.c_uint32), ("element", ctypes.c_uint32)]


_ca.AudioObjectGetPropertyDataSize.argtypes = [ctypes.c_uint32, ctypes.POINTER(_Addr), ctypes.c_uint32, ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32)]
_ca.AudioObjectGetPropertyData.argtypes = [ctypes.c_uint32, ctypes.POINTER(_Addr), ctypes.c_uint32, ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32), ctypes.c_void_p]
_cf.CFStringGetCString.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_long, ctypes.c_uint32]
_cf.CFRelease.argtypes = [ctypes.c_void_p]

SYSTEM_OBJECT = 1
GLOBAL, MAIN = _fourcc("glob"), 0
PROCESS_LIST = _fourcc("prs#")
IS_RUNNING_OUTPUT = _fourcc("piro")
BUNDLE_ID = _fourcc("pbid")
PID = _fourcc("ppid")


def _get(obj: int, selector: int, ctype):
    addr = _Addr(selector, GLOBAL, MAIN)
    val = ctype()
    size = ctypes.c_uint32(ctypes.sizeof(val))
    if _ca.AudioObjectGetPropertyData(obj, ctypes.byref(addr), 0, None, ctypes.byref(size), ctypes.byref(val)):
        return None
    return val


def playing_processes() -> list[str]:
    """Bundle ids of processes currently sending audio to an output device."""
    addr = _Addr(PROCESS_LIST, GLOBAL, MAIN)
    size = ctypes.c_uint32(0)
    if _ca.AudioObjectGetPropertyDataSize(SYSTEM_OBJECT, ctypes.byref(addr), 0, None, ctypes.byref(size)):
        return []
    ids = (ctypes.c_uint32 * (size.value // 4))()
    if _ca.AudioObjectGetPropertyData(SYSTEM_OBJECT, ctypes.byref(addr), 0, None, ctypes.byref(size), ids):
        return []
    out = []
    for obj in ids:
        running = _get(obj, IS_RUNNING_OUTPUT, ctypes.c_uint32)
        if not running or not running.value:
            continue
        name = ""
        ref = _get(obj, BUNDLE_ID, ctypes.c_void_p)
        if ref and ref.value:
            buf = ctypes.create_string_buffer(512)
            if _cf.CFStringGetCString(ref.value, buf, 512, 0x08000100):
                name = buf.value.decode()
            _cf.CFRelease(ref.value)
        if not name:
            pid = _get(obj, PID, ctypes.c_int32)
            name = f"pid:{pid.value}" if pid else "?"
        out.append(name)
    return out


if __name__ == "__main__":
    print(playing_processes())
