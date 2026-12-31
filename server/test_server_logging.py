import logging
import unittest
from io import StringIO
from unittest.mock import patch

from uvicorn.logging import AccessFormatter, DefaultFormatter

from server_logging import configure_logging


class ServerLoggingTests(unittest.TestCase):
    def setUp(self):
        self.output = StringIO()
        self.server = logging.getLogger("uvicorn")
        self.access = logging.getLogger("uvicorn.access")
        for logger, formatter in [(self.server, DefaultFormatter()), (self.access, AccessFormatter())]:
            handler = logging.StreamHandler(self.output)
            handler.setFormatter(formatter)
            self.enterContext(patch.object(logger, "handlers", [handler]))
            self.enterContext(patch.object(logger, "propagate", False))
            self.addCleanup(logger.setLevel, logger.level)
            logger.setLevel(logging.INFO)
        configure_logging()

    def request(self, path="/health", status=200):
        self.access.info('%s - "%s %s HTTP/%s" %d', "127.0.0.1:8001", "GET", path, "1.1", status)

    def test_server_and_access_timestamps_use_utc_plus_eight(self):
        with patch("time.time", return_value=0), patch("time.time_ns", return_value=0):
            self.server.info("Started")
            self.request("/capabilities?token=secret")
        self.assertEqual(self.output.getvalue().splitlines(), [
            "1970-01-01 08:00:00 | INFO | Started",
            "1970-01-01 08:00:00 | INFO | 200 GET /capabilities | 127.0.0.1:8001",
        ])

    def test_info_hides_successful_health_checks_but_keeps_failures_and_other_paths(self):
        self.request()
        self.request("/health?probe=1")
        self.request("/healthz", 404)
        self.request()
        self.request(status=503)
        self.request(status=503)
        self.request()
        self.request()
        lines = self.output.getvalue().splitlines()
        self.assertEqual([line.split(" | ")[2] for line in lines], [
            "404 GET /healthz", "503 GET /health", "503 GET /health",
        ])

    def test_debug_shows_repeated_checks_without_duplicate_handlers(self):
        self.access.setLevel(logging.DEBUG)
        configure_logging()
        self.request()
        self.request()
        lines = self.output.getvalue().splitlines()
        self.assertEqual(len(lines), 2)
        for line in lines:
            self.assertIn("| DEBUG | 200 GET /health", line)
