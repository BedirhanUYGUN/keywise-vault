from collections import defaultdict, deque
from threading import Lock
from time import time

from app.core.config import get_settings


_WINDOWS: dict[str, deque[float]] = defaultdict(deque)
_LOCK = Lock()
_MAX_KEYS = 10_000


def _prune_expired_windows(now: float) -> None:
    expired_keys = []
    for key, queue in _WINDOWS.items():
        if not queue or queue[-1] < now:
            expired_keys.append(key)
    for key in expired_keys:
        _WINDOWS.pop(key, None)


def _enforce_key_cap() -> None:
    if len(_WINDOWS) <= _MAX_KEYS:
        return
    oldest_keys = sorted(
        _WINDOWS,
        key=lambda item: _WINDOWS[item][-1] if _WINDOWS[item] else 0,
    )[: len(_WINDOWS) - _MAX_KEYS]
    for key in oldest_keys:
        _WINDOWS.pop(key, None)


def check_rate_limit(key: str, *, limit: int, window_seconds: int) -> bool:
    settings = get_settings()
    if settings.APP_ENV.strip().lower() == "test":
        return True

    now = time()
    threshold = now - window_seconds

    with _LOCK:
        _prune_expired_windows(threshold)
        _enforce_key_cap()

        queue = _WINDOWS[key]
        while queue and queue[0] < threshold:
            queue.popleft()

        if len(queue) >= limit:
            return False

        queue.append(now)
        return True
