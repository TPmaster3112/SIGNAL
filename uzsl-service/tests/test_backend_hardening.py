import asyncio
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backend.main as inference_api  # noqa: E402
from tests.test_websocket_inference import FakeWebSocket  # noqa: E402


class BackendHardeningTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_a_valid_public_render_revision_is_exposed(self):
        for value in ("", "arbitrary-env-text", "a" * 40, "a" * 40 + "\n"):
            with patch.dict(os.environ, {"RENDER_GIT_COMMIT": value}):
                response = await inference_api.health()
            self.assertEqual(response.get("sourceRevision"), value if value == "a" * 40 else None)

    async def test_ready_endpoint_returns_503_when_model_unloaded(self):
        with patch.object(inference_api, "model", None), patch.object(
            inference_api, "preprocess", None
        ):
            response = await inference_api.ready()
            self.assertEqual(response.status_code, 503)
            body = json.loads(response.body)
            self.assertFalse(body["ready"])
            self.assertIn("error", body)

    async def test_ready_endpoint_returns_200_payload_when_model_loaded(self):
        with patch.object(inference_api, "model", object()), patch.object(
            inference_api, "preprocess", object()
        ):
            body = await inference_api.ready()
            self.assertIsInstance(body, dict)
            self.assertTrue(body["ready"])
            self.assertEqual(body["classes"], 50)

    def test_classify_rejects_uninitialized_model_and_invalid_inputs(self):
        with patch.object(inference_api, "model", None), patch.object(
            inference_api, "preprocess", None
        ):
            with self.assertRaisesRegex(RuntimeError, "not initialized"):
                inference_api.classify([[0.0] * 1662] * inference_api.BUFFER_SIZE)

        with patch.object(inference_api, "model", object()), patch.object(
            inference_api, "preprocess", object()
        ):
            with self.assertRaisesRegex(ValueError, "Expected sequence shape"):
                inference_api.classify([[0.0] * 1662] * 4)

            bad_seq = [[0.0] * 1662 for _ in range(inference_api.BUFFER_SIZE)]
            bad_seq[0][0] = float("nan")
            with self.assertRaisesRegex(ValueError, "non-finite"):
                inference_api.classify(bad_seq)

    async def test_websocket_rejects_nan_landmarks(self):
        nan_vec = [0.0] * 1662
        nan_vec[5] = float("nan")
        payload = json.dumps({"landmarks": nan_vec, "hasBothHands": True})
        socket = FakeWebSocket([payload], lambda: False)
        await inference_api.websocket_infer(socket)
        self.assertTrue(any("error" in reply for reply in socket.replies))
        self.assertFalse(any(reply.get("bufferSize", 0) > 0 for reply in socket.replies))


class WebsocketBoundaryTests(unittest.IsolatedAsyncioTestCase):
    async def test_vocabulary_is_sent_once_per_socket_with_first_valid_ack(self):
        packet = json.dumps({"hasBothHands": False, "landmarks": [0] * 1662})
        labels = [*inference_api.DEFAULT_SIGNS, "test_only"]
        with patch.object(inference_api, "active_signs", labels), patch.object(
            inference_api, "active_model_version", "expanded"
        ):
            expected = {"language": "uzsl", "modelVersion": "expanded", "sequenceFrames": 32,
                        "classes": 51, "classIds": labels}
            health = await inference_api.health()
            self.assertEqual({key: health[key] for key in expected}, expected)
            for _ in range(2):
                socket = FakeWebSocket(["null", packet, packet], lambda: False)
                await inference_api.websocket_infer(socket)
                self.assertIn("error", socket.replies[0])
                self.assertEqual(socket.replies[1]["modelInfo"], expected)
                self.assertEqual(socket.replies[1]["bufferSize"], 0)
                self.assertNotIn("modelInfo", socket.replies[2])

    async def test_failed_handshake_releases_capacity(self):
        socket = FakeWebSocket([], lambda: False)
        with patch.object(socket, "accept", side_effect=OSError("lost peer")):
            with self.assertRaises(OSError):
                await inference_api.websocket_infer(socket)
        self.assertEqual(inference_api.active_connections, 0)

    async def test_browser_origin_is_checked_before_accept(self):
        for origin, allowed in (("https://tpmaster3112.github.io", True), ("http://localhost:5173", True),
                                ("https://outside.example", False), ("null", False)):
            socket = FakeWebSocket([], lambda: False)
            socket.headers = {"origin": origin}
            await inference_api.websocket_infer(socket)
            self.assertEqual(socket.accepted, allowed)
            if not allowed:
                self.assertEqual(socket.close_calls[0]["code"], 1008)

    async def test_rejects_coercion_and_malformed_frames_without_changing_buffer(self):
        def frame(value, visible=True):
            return json.dumps({"hasBothHands": visible, "landmarks": [value] + [0]*1661})
        invalid = [frame(True), frame("1"), frame(10**350), frame(1e45), frame(1, "true"), "{", "null"]
        socket = FakeWebSocket([*invalid, frame(.1)], lambda: False)
        await inference_api.websocket_infer(socket)
        self.assertEqual(sum("error" in reply for reply in socket.replies), len(invalid))
        self.assertEqual(socket.replies[-1].get("bufferSize"), 1)

    async def test_no_prediction_or_landmark_logging(self):
        packet = json.dumps({"hasBothHands": True, "landmarks": [0]*1662})
        socket = FakeWebSocket([packet]*32, lambda: False, pause_after_messages=True)
        with patch("builtins.print") as logged, patch.object(
                inference_api, "run_in_threadpool", AsyncMock(return_value=("bahor", 0.92))):
            task = asyncio.create_task(inference_api.websocket_infer(socket))
            try:
                await asyncio.wait_for(socket.prediction_sent.wait(), 4)
            finally:
                socket.allow_disconnect.set()
                await task
            logged.assert_not_called()


if __name__ == "__main__":
    unittest.main()
