"""Reads SFU's public course outlines API. Read only, slow on purpose."""
import json
import ssl
import threading
import time
import urllib.error
import urllib.request

import certifi

BASE = "https://www.sfu.ca/bin/wcm/course-outlines?"
PER_SECOND = 5
TRIES = 4


class ApiError(Exception):
    """SFU's API kept failing. What was already fetched stays saved."""


class Api:
    def __init__(self, per_second: float = PER_SECOND, wait=time.sleep):
        self._gap = 1 / per_second
        self._wait = wait
        self._next = 0.0
        self._lock = threading.Lock()
        self._tls = ssl.create_default_context(cafile=certifi.where())

    def get(self, *path: str):
        """The JSON at this path, or None when SFU says it doesn't exist."""
        return self._ask(BASE + "/".join(path), json.loads)

    def page(self, url: str):
        """The page's HTML, or None when it doesn't exist."""
        return self._ask(url, lambda body: body.decode("utf-8"))

    def _ask(self, url: str, read):
        where = url.split("sfu.ca/", 1)[-1]
        for attempt in range(TRIES):
            self._pace()
            try:
                return read(self._read(url))
            except urllib.error.HTTPError as error:
                if error.code == 404:
                    return None
                if error.code < 500 and error.code != 429:
                    raise ApiError(f"{where}: SFU answered {error.code}") from error
                reason = f"SFU answered {error.code}"
            except (OSError, ValueError) as error:  # no connection, timed out, or not JSON
                reason = type(error).__name__
            self._wait(2 ** (attempt + 1))
        raise ApiError(f"{where}: {reason}, {TRIES} times")

    def _read(self, url: str) -> bytes:
        request = urllib.request.Request(url, headers={"User-Agent": "myAdvisor course loader (student project)"})
        with urllib.request.urlopen(request, timeout=30, context=self._tls) as response:
            return response.read()

    def _pace(self) -> None:
        with self._lock:
            now = time.monotonic()
            start = max(now, self._next)
            self._next = start + self._gap
        if start > now:
            self._wait(start - now)
