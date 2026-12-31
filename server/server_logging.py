"""Console logs for the single-worker Uvicorn server."""

import logging
from datetime import datetime, timedelta, timezone

from uvicorn.logging import AccessFormatter, DefaultFormatter

LOG_TIMEZONE = timezone(timedelta(hours=8))
LOG_PREFIX = "%(asctime)s | %(levelname)s | "


class ServerFormatter(logging.Formatter):
    def formatTime(self, record, datefmt=None):
        return datetime.fromtimestamp(record.created, LOG_TIMEZONE).strftime("%Y-%m-%d %H:%M:%S")


class AccessLogFilter(logging.Filter):
    def filter(self, record):
        # Uvicorn passes client, method, request target, HTTP version and status.
        match record.args:
            case client, method, str(target), _, int(status):
                path = target.partition("?")[0]
                record.request = f"{status} {method} {path} | {client}"
            case _:
                record.request = record.getMessage()
                return True

        # Uvicorn emits all HTTP accesses at INFO, including every Docker probe.
        if method == "GET" and path == "/health" and 200 <= status < 300:
            record.levelno = logging.DEBUG
            record.levelname = "DEBUG"
            return logging.getLogger(record.name).isEnabledFor(logging.DEBUG)
        return True


def configure_logging():
    # Uvicorn installs its handlers before loading main:app. Reuse the default
    # handlers to respect --log-level, --no-access-log and the stdout/stderr split.
    for handler in logging.getLogger("uvicorn").handlers:
        if isinstance(handler.formatter, DefaultFormatter):
            handler.setFormatter(ServerFormatter(LOG_PREFIX + "%(message)s"))
    for handler in logging.getLogger("uvicorn.access").handlers:
        if isinstance(handler.formatter, AccessFormatter):
            handler.setFormatter(ServerFormatter(LOG_PREFIX + "%(request)s"))
            handler.addFilter(AccessLogFilter())
