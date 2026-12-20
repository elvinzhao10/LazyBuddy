"""Own one bounded reducer subprocess for a single project read."""
# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
# How to run: imported by project-dashboard-bridge.py for read requests.
from __future__ import annotations

import os
import re
import select
import signal
import struct
import subprocess
import time
from pathlib import Path
from types import FrameType, TracebackType
from typing import BinaryIO, Final

LIMIT: Final = 8 * 1024 * 1024
WORKER: Final = str(Path(__file__).with_name("project-read-reducer.mjs"))


class ReducerError(Exception):
    """A reducer transport failure with the existing public error code."""


class ReadReducer:
    """Mutable request lifetime: lazy child acquisition and mandatory reaping."""

    def __init__(self) -> None:
        self.active = False
        self.child: subprocess.Popen[bytes] | None = None
        self.previous_signals = {}

    def __enter__(self) -> ReadReducer:
        self.active = True
        for number in (signal.SIGTERM, signal.SIGINT):
            self.previous_signals[number] = signal.signal(number, self.interrupt)
        return self

    def __exit__(self, kind: type[BaseException] | None, error: BaseException | None,
                 traceback: TracebackType | None) -> None:
        try:
            self.close()
        finally:
            self.active = False
            for number, handler in self.previous_signals.items():
                signal.signal(number, handler)
            self.previous_signals.clear()

    def interrupt(self, number: int, frame: FrameType | None) -> None:
        self.close()
        signal.signal(number, signal.SIG_DFL)
        os.kill(os.getpid(), number)

    def close(self) -> None:
        child, self.child = self.child, None
        if child is None:
            return
        child.kill()
        try:
            child.wait(timeout=1)
        except subprocess.TimeoutExpired as error:
            raise ReducerError("MODEL_TIMEOUT") from error
        finally:
            child.stdin.close()
            child.stdout.close()

    @staticmethod
    def readable(stream: BinaryIO, size: int, deadline: float) -> bytes:
        result = bytearray()
        while len(result) < size:
            left = deadline - time.monotonic()
            if left <= 0 or not select.select([stream], [], [], left)[0]:
                raise ReducerError("MODEL_TIMEOUT")
            chunk = os.read(stream.fileno(), size - len(result))
            if not chunk:
                raise ReducerError("MODEL_REJECTED")
            result.extend(chunk)
        return bytes(result)

    def exchange(self, node: str, payload: bytes) -> bytes:
        if self.child is None:
            self.child = subprocess.Popen([node, WORKER], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                          stderr=subprocess.DEVNULL, bufsize=0)
            os.set_blocking(self.child.stdin.fileno(), False)
            os.set_blocking(self.child.stdout.fileno(), False)
        child = self.child
        deadline = time.monotonic() + 8
        request = struct.pack(">I", len(payload)) + payload
        sent = 0
        while sent < len(request):
            left = deadline - time.monotonic()
            if left <= 0 or not select.select([], [child.stdin], [], left)[1]:
                raise ReducerError("MODEL_TIMEOUT")
            try:
                sent += os.write(child.stdin.fileno(), request[sent:])
            except BrokenPipeError as error:
                raise ReducerError("MODEL_REJECTED") from error
        header = self.readable(child.stdout, 5, deadline)
        size = struct.unpack(">I", header[1:])[0]
        if size > LIMIT:
            raise ReducerError("OUTPUT_TOO_LARGE")
        response = self.readable(child.stdout, size, deadline)
        if header[0] == 1:
            code = response.decode("ascii", errors="replace")
            raise ReducerError(code if re.fullmatch(r"[A-Z][A-Z0-9_]{0,127}", code) else "MODEL_REJECTED")
        if header[0] != 0:
            raise ReducerError("MODEL_REJECTED")
        return response
