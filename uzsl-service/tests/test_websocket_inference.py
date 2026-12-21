import asyncio
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import WebSocketDisconnect

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backend.main as inference_api  # noqa: E402


class FakeWebSocket:
    def __init__(self, messages, inference_active, pause_after_messages=False):
        self.headers = {}
        self.messages = iter(messages)
        self.inference_active = inference_active
        self.pause_after_messages = pause_after_messages
        self.messages_drained = asyncio.Event()
        self.allow_disconnect = asyncio.Event()
        self.prediction_sent = asyncio.Event()
        self.inference_overlap_replies = 0
        self.replies = []
        self.close_calls = []
        self.accepted = False

    async def accept(self):
        self.accepted = True

    async def receive_text(self):
        try:
            message = next(self.messages)
        except StopIteration:
            self.messages_drained.set()
            if self.pause_after_messages:
                await self.allow_disconnect.wait()
            raise WebSocketDisconnect(code=1000) from None
        await asyncio.sleep(0.001)
        return message

    async def send_json(self, message):
        if self.inference_active():
            self.inference_overlap_replies += 1
        self.replies.append(message)
        if message.get('prediction') is not None:
            self.prediction_sent.set()
        await asyncio.sleep(0)

    async def close(self, **kwargs):
        self.close_calls.append(kwargs)


class WebSocketInferenceTests(unittest.IsolatedAsyncioTestCase):
    async def test_shared_semaphore_limits_inference_across_connections(self):
        active = 0
        max_active = 0
        async def fake_run_in_threadpool(_classify, _frames):
            nonlocal active, max_active
            active += 1
            max_active = max(max_active, active)
            await asyncio.sleep(0.03)
            active -= 1
            return "bahor", 0.9

        payload = json.dumps({'landmarks': [0.0] * 1662, 'hasBothHands': True})
        sockets = [FakeWebSocket([payload] * 32, lambda: active > 0, pause_after_messages=True) for _ in range(2)]
        old_semaphore = inference_api.inference_semaphore
        inference_api.inference_semaphore = asyncio.Semaphore(1)
        try:
            with patch.object(inference_api, 'run_in_threadpool', fake_run_in_threadpool):
                tasks = [asyncio.create_task(inference_api.websocket_infer(socket)) for socket in sockets]
                await asyncio.gather(*(socket.messages_drained.wait() for socket in sockets))
                await asyncio.sleep(0.7)
                for socket in sockets:
                    socket.allow_disconnect.set()
                await asyncio.gather(*tasks)
        finally:
            inference_api.inference_semaphore = old_semaphore
        self.assertEqual(max_active, 1)

    async def test_oversized_message_closes_with_payload_too_large(self):
        socket = FakeWebSocket([" " * (inference_api.MAX_MESSAGE_BYTES + 1)], lambda: False)
        await inference_api.websocket_infer(socket)
        self.assertEqual(socket.close_calls[0]["code"], 1009)

    async def test_receives_frames_during_single_inference_and_keeps_wire_shape(self):
        active = 0
        max_active = 0

        async def fake_run_in_threadpool(_classify, frames):
            nonlocal active, max_active
            active += 1
            max_active = max(max_active, active)
            self.assertEqual(len(frames), inference_api.BUFFER_SIZE)
            await asyncio.sleep(0.04)
            active -= 1
            return 'bahor', 0.9

        payload = json.dumps({'landmarks': [0.0] * 1662, 'hasBothHands': True})
        no_hands_payload = json.dumps({'landmarks': [0.0] * 1662, 'hasBothHands': False})
        socket = FakeWebSocket([payload] * 80 + [no_hands_payload] * 7, lambda: active > 0)
        with patch.object(inference_api, 'run_in_threadpool', fake_run_in_threadpool):
            await inference_api.websocket_infer(socket)

        self.assertEqual(max_active, 1)
        self.assertGreater(socket.inference_overlap_replies, 0)
        self.assertTrue(any(
            reply.get('handsVisible') is True and 'bufferSize' in reply
            and 'prediction' in reply and 'confidence' in reply
            for reply in socket.replies
        ))
        self.assertTrue(any(
            reply.get('prediction') == 'bahor' and reply.get('confidence') == 0.9
            for reply in socket.replies
        ))
        self.assertTrue(any(
            reply.get('handsVisible') is False and reply.get('bufferSize') == 0
            for reply in socket.replies
        ))

    async def test_drops_prediction_after_its_entire_window_has_been_replaced(self):
        active = 0
        max_active = 0
        calls = 0

        async def fake_run_in_threadpool(_classify, frames):
            nonlocal active, max_active, calls
            active += 1
            calls += 1
            call_number = calls
            max_active = max(max_active, active)
            self.assertEqual(len(frames), inference_api.BUFFER_SIZE)
            await asyncio.sleep(0.6 if call_number == 1 else 0.002)
            active -= 1
            return ('stale-word' if call_number == 1 else 'fresh-word'), 0.9

        payload = json.dumps({'landmarks': [0.0] * 1662, 'hasBothHands': True})
        socket = FakeWebSocket([payload] * 100, lambda: active > 0, pause_after_messages=True)
        with patch.object(inference_api, 'run_in_threadpool', fake_run_in_threadpool):
            task = asyncio.create_task(inference_api.websocket_infer(socket))
            await asyncio.wait_for(socket.messages_drained.wait(), timeout=5)
            await asyncio.wait_for(socket.prediction_sent.wait(), timeout=5)
            socket.allow_disconnect.set()
            await task

        predictions = [reply['prediction'] for reply in socket.replies if reply.get('prediction')]
        self.assertNotIn('stale-word', predictions)
        self.assertIn('fresh-word', predictions)
        self.assertEqual(max_active, 1)

    async def test_long_hand_loss_discards_an_inference_already_in_progress(self):
        inference_started = asyncio.Event()
        release_inference = asyncio.Event()

        async def fake_run_in_threadpool(_classify, _frames):
            inference_started.set()
            await release_inference.wait()
            return 'stale-word', 0.9

        hands = json.dumps({'landmarks': [0.0] * 1662, 'hasBothHands': True})
        no_hands = json.dumps({'landmarks': [0.0] * 1662, 'hasBothHands': False})
        socket = FakeWebSocket([hands] * 32 + [no_hands] * 7, lambda: False,
                               pause_after_messages=True)
        with patch.object(inference_api, 'run_in_threadpool', fake_run_in_threadpool):
            task = asyncio.create_task(inference_api.websocket_infer(socket))
            await asyncio.wait_for(inference_started.wait(), timeout=1)
            await asyncio.wait_for(socket.messages_drained.wait(), timeout=1)
            release_inference.set()
            await asyncio.sleep(0)
            socket.allow_disconnect.set()
            await task

        self.assertFalse(any(reply.get('prediction') == 'stale-word' for reply in socket.replies))
        self.assertTrue(any(
            reply.get('handsVisible') is False and reply.get('bufferSize') == 0
            for reply in socket.replies
        ))


if __name__ == '__main__':
    unittest.main()
