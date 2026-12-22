"""One bounded, synthetic WebSocket smoke test of SIGNAL. No real landmarks or accuracy metric."""
import json
import math
import time

from websockets.sync.client import connect
from websockets.exceptions import WebSocketException

from check_deployment import BASE, ORIGIN

SOCKET = "wss://signal-ls4s.onrender.com/ws/infer"


def expect(ok):
    if not ok:
        raise ValueError("Unexpected inference contract")


def exchange(ws, pause=time.sleep):
    def receive():
        data = json.loads(ws.recv(timeout=10))
        expect(isinstance(data, dict) and "error" not in data)
        return data

    def send(frame, visible, size):
        packet = {"landmarks": frame, "hasBothHands": visible}
        ws.send(json.dumps(packet, separators=(",", ":")))
        ack = receive()
        expect(ack.get("bufferSize") == size and ack.get("handsVisible") is (size > 0))
        expect("prediction" in ack and ack["prediction"] is None and ack.get("confidence") is None)
        return ack

    for i in range(32):
        # Mock values only exercise framing. Do not log the response or the predicted word.
        ack = send([((j + i) % 11) / 10 for j in range(1662)], True, i + 1)
        if i == 0:
            info = ack.get("modelInfo")
            expect(isinstance(info, dict) and info.get("language") == "uzsl" and info.get("sequenceFrames") == 32)
            labels = info.get("classIds")
            expect(isinstance(labels, list) and labels[:50] == BASE["labels"] and
                   len(labels) == info.get("classes") == len(set(labels)))
        else:
            expect("modelInfo" not in ack)
        pause(.04)
    result = receive()
    confidence = result.get("confidence")
    expect(result.get("bufferSize") == 32 and result.get("handsVisible") is True and
           result.get("prediction") in labels and type(confidence) in (int, float)
           and math.isfinite(confidence) and 0 <= confidence <= 1)
    for i in range(6):
        send([0] * 1662, False, 32 if i < 5 else 0)
        pause(.04)


def main():
    try:
        with connect(SOCKET, origin=ORIGIN, open_timeout=20, close_timeout=5, max_size=512_000,
                     compression=None) as socket:
            exchange(socket)
    except (WebSocketException, OSError, ValueError, TypeError) as error:
        print("WebSocket smoke test failed", type(error).__name__)
        return 1
    print("WebSocket handshake, 32-frame inference, label membership and reset verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
