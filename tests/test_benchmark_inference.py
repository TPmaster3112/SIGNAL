import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import unittest

from websockets.exceptions import ConnectionClosedOK
from websockets.sync.server import serve

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from check_deployment import BASE, ORIGIN


class FakeClock:
    now = 0.0

    def read(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


class FixtureProtocol:
    """Small synthetic peer with 32 visible-frame ACKs and six hand-loss ACKs."""

    def __init__(self, *, bad_prediction=False):
        self.received = 0
        self.bad_prediction = bad_prediction

    def receive_frame(self, raw):
        packet = json.loads(raw)
        self.received += 1
        assert len(packet["landmarks"]) == 1662
        assert packet["hasBothHands"] is (self.received <= 32)
        size = self.received if self.received <= 32 else (32 if self.received < 38 else 0)
        ack = {"handsVisible": size > 0, "bufferSize": size, "bufferFull": size == 32,
               "prediction": None, "confidence": None}
        if self.received == 1:
            ack["modelInfo"] = {"language": "uzsl", "sequenceFrames": 32, "classes": 50,
                                "classIds": BASE["labels"]}
        yield json.dumps(ack)
        if self.received == 32:
            result = {**ack, "prediction": BASE["labels"][0], "confidence": 0.75}
            if self.bad_prediction:
                result["prediction"] = "private-prediction-canary"
            yield json.dumps(result)


class TimedPeer:
    def __init__(self, clock, *, ack_seconds=0.005, prediction_seconds=0.012):
        self.clock = clock
        self.protocol = FixtureProtocol()
        self.pending = []
        self.ack_seconds = ack_seconds
        self.prediction_seconds = prediction_seconds

    def send(self, raw):
        assert not self.pending
        messages = self.protocol.receive_frame(raw)
        self.pending = list(zip(messages, (self.ack_seconds, self.prediction_seconds)))

    def recv(self, *, timeout):
        raw, delay = self.pending.pop(0)
        if delay > timeout:
            self.clock.advance(timeout)
            raise TimeoutError("timed fixture")
        self.clock.advance(delay)
        return raw


class MeasurementsTest(unittest.TestCase):
    def test_frame_32_prediction_excludes_pacing_and_reset_includes_five_gaps(self):
        from benchmark_inference import measure_exchange

        clock = FakeClock()
        samples = measure_exchange(TimedPeer(clock), frame_gap=0.04,
                                   clock=clock.read, sleep=clock.advance)
        self.assertEqual(len(samples["visible_frame_ack"]), 32)
        self.assertEqual(len(samples["no_hands_frame_ack"]), 6)
        self.assertAlmostEqual(samples["visible_frame_ack"][0], 0.005)
        self.assertAlmostEqual(samples["no_hands_frame_ack"][-1], 0.005)
        self.assertAlmostEqual(samples["frame_32_ack"][0], 0.005)
        self.assertAlmostEqual(samples["prediction_from_frame_32"][0], 0.017)
        self.assertAlmostEqual(samples["prediction_from_first_frame"][0], 1.412)
        self.assertAlmostEqual(samples["reset_from_first_no_hands_frame"][0], 0.230)
        self.assertAlmostEqual(samples["reset_from_final_no_hands_frame"][0], 0.005)
        self.assertAlmostEqual(clock.now, 1.642)

    def test_absolute_exchange_deadline_limits_many_slow_responses(self):
        from benchmark_inference import measure_exchange

        clock = FakeClock()
        with self.assertRaises(TimeoutError):
            measure_exchange(TimedPeer(clock, ack_seconds=8), frame_gap=0,
                             clock=clock.read, sleep=clock.advance)
        self.assertEqual(clock.now, 30)

    def test_summary_reports_median_and_nearest_rank_p95_in_ms(self):
        from benchmark_inference import summarize

        raw_samples = [0.005, 0.001, 0.004, 0.002]
        self.assertEqual(summarize(raw_samples),
                         {"count": 4, "min": 1.0, "p50": 3.0, "p95": 5.0, "max": 5.0})


class CliTest(unittest.TestCase):
    def run_cli(self, *args):
        return subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "benchmark_inference.py"), *args],
            capture_output=True, text=True, timeout=12,
            env={**os.environ, "ALL_PROXY": "http://127.0.0.1:1",
                 "HTTP_PROXY": "http://127.0.0.1:1", "HTTPS_PROXY": "http://127.0.0.1:1",
                 "NO_PROXY": "", "no_proxy": ""},
        )

    def run_with_peer(self, *, bad_prediction=False, args=()):
        requests = []
        errors = []

        def handler(ws):
            fixture = FixtureProtocol(bad_prediction=bad_prediction)
            requests.append((ws.request.path, ws.request.headers["Origin"]))
            try:
                frames = 32 if bad_prediction else 38
                for _ in range(frames):
                    for response in fixture.receive_frame(ws.recv(timeout=2)):
                        ws.send(response)
            except (AssertionError, TimeoutError, ConnectionClosedOK) as exc:
                errors.append(type(exc).__name__)

        with serve(handler, "127.0.0.1", 0, origins=[ORIGIN], compression=None) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                port = server.socket.getsockname()[1]
                result = self.run_cli("--port", str(port), "--frame-gap-ms", "0", *args)
            finally:
                server.shutdown()
                thread.join(timeout=3)
        self.assertFalse(thread.is_alive())
        self.assertEqual(errors, [])
        return result, requests

    def test_real_local_websocket_returns_aggregate_and_excludes_warmup(self):
        result, requests = self.run_with_peer(args=("--runs", "2", "--warmup", "1"))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertEqual(requests, [("/ws/infer", ORIGIN)] * 3)
        report = json.loads(result.stdout)
        self.assertEqual((report["runs"], report["warmup"], report["frame_gap_ms"]), (2, 1, 0))
        self.assertEqual(report["units"], "ms")
        expected_counts = {
            "handshake": 2, "visible_frame_ack": 64, "no_hands_frame_ack": 12,
            "frame_32_ack": 2, "prediction_from_frame_32": 2, "prediction_from_first_frame": 2,
            "reset_from_first_no_hands_frame": 2, "reset_from_final_no_hands_frame": 2,
        }
        self.assertEqual({key: metric["count"] for key, metric in report["latency"].items()},
                         expected_counts)
        for metric in report["latency"].values():
            self.assertGreaterEqual(metric["min"], 0)
            self.assertLessEqual(metric["p50"], metric["max"])
            self.assertLessEqual(metric["p95"], metric["max"])
        self.assertNotIn(BASE["labels"][0], result.stdout)  # fixture only; never report the word
        self.assertNotIn("landmarks", result.stdout)

    def test_bad_prediction_is_rejected_without_echoing_response(self):
        result, _ = self.run_with_peer(bad_prediction=True, args=("--runs", "1"))
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("ValueError", result.stderr)
        self.assertNotIn("private-prediction-canary", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_cli_rejects_unbounded_flags_and_remote_endpoints(self):
        for args in [("--runs", "0"), ("--runs", "6"), ("--warmup", "3"),
                     ("--frame-gap-ms", "101"), ("--frame-gap-ms", "nan"),
                     ("--port", "65536"), ("--port", "0"),
                     ("--url", "wss://example.invalid/ws/infer")]:
            with self.subTest(args=args):
                result = self.run_cli(*args)
                self.assertEqual(result.returncode, 2)
                self.assertIn("error:", result.stderr)


if __name__ == "__main__":
    unittest.main()
