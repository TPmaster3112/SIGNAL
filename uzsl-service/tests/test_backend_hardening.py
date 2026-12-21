import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backend.main as inference_api  # noqa: E402
from tests.test_websocket_inference import FakeWebSocket  # noqa: E402


class BackendHardeningTests(unittest.IsolatedAsyncioTestCase):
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


if __name__ == "__main__":
    unittest.main()
