"""Read macOS process start time without executing a privileged command."""
from __future__ import annotations

import ctypes
import errno
import sys
import time
from typing import Final

PROC_PIDTBSDINFO: Final = 3


class ProcessInfo(ctypes.Structure):
    """The proc_bsdinfo layout from the macOS sys/proc_info.h header."""

    _fields_ = [
        ("flags_status_xstatus", ctypes.c_uint32 * 3),
        ("pid", ctypes.c_uint32),
        ("owner_and_parent", ctypes.c_uint32 * 8),
        ("command", ctypes.c_char * 16),
        ("name", ctypes.c_char * 32),
        ("process_details", ctypes.c_uint32 * 6),
        ("start_seconds", ctypes.c_uint64),
        ("start_microseconds", ctypes.c_uint64),
    ]


def process_start(pid: int) -> str | None:
    """Return the same local timestamp format as ps -o lstart=."""
    query = ctypes.CDLL("/usr/lib/libproc.dylib", use_errno=True).proc_pidinfo
    query.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int)
    query.restype = ctypes.c_int
    info = ProcessInfo()
    size = ctypes.sizeof(info)
    count = query(pid, PROC_PIDTBSDINFO, 0, ctypes.byref(info), size)
    if count <= 0 and ctypes.get_errno() == errno.ESRCH:
        return None
    if count != size or info.pid != pid or info.start_seconds == 0:
        raise OSError("Process start time is unavailable")
    return time.asctime(time.localtime(int(info.start_seconds)))


def main() -> int:
    """Write a live process identity or fail closed if inspection is unavailable."""
    if sys.platform != "darwin" or len(sys.argv) != 2:
        return 65
    try:
        pid = int(sys.argv[1])
        if not 2 <= pid <= 2**31 - 1:
            return 65
        started = process_start(pid)
    except (OSError, OverflowError, ValueError):
        return 65
    if started is not None:
        print(started)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
