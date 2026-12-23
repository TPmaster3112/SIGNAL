"""Measure the existing synthetic SIGNAL inference exchange on IPv4 loopback."""
import argparse
from collections import defaultdict
import json
import logging
import math
import socket
from statistics import median
import sys
import time

from websockets.exceptions import WebSocketException
from websockets.sync.client import connect

from check_inference import ORIGIN, exchange


HOST = "127.0.0.1"
OPEN_TIMEOUT = 5
EXCHANGE_TIMEOUT = 30
# Keep library frame/handshake diagnostics out of the CLI's output.
QUIET_LOGGER = logging.Logger("signal-benchmark-websocket", level=logging.CRITICAL + 1)


class _TimedSocket:
    """Observe socket boundaries without decoding or keeping any payloads."""

    def __init__(self, ws, *, frame_gap, clock, sleep):
        self.ws = ws
        self.frame_gap = frame_gap
        self.clock = clock
        self.sleep = sleep
        self.deadline = clock() + EXCHANGE_TIMEOUT
        self.sent = []
        self.ack = []
        self.prediction = None

    def _remaining(self):
        remaining = self.deadline - self.clock()
        if remaining <= 0:
            raise TimeoutError("Synthetic exchange timed out")
        return remaining

    def send(self, payload):
        self._remaining()
        self.sent.append(self.clock())
        self.ws.send(payload)

    def recv(self, *, timeout):
        payload = self.ws.recv(timeout=min(timeout, self._remaining()))
        received = self.clock()
        if len(self.ack) < len(self.sent):
            self.ack.append(received)
        else:
            # exchange() expects just one unsolicited reply, after ACK 32.
            self.prediction = received
        return payload

    def pause(self, _):
        # No pacing before consuming the async prediction or after the last ACK.
        if self.frame_gap and len(self.ack) not in (32, 38):
            if self._remaining() <= self.frame_gap:
                raise TimeoutError("Synthetic exchange timed out")
            self.sleep(self.frame_gap)

    def samples(self):
        if len(self.sent) != 38 or len(self.ack) != 38 or self.prediction is None:
            raise ValueError("Unexpected benchmark exchange shape")
        rtts = [ack - sent for sent, ack in zip(self.sent, self.ack)]
        return {
            "visible_frame_ack": rtts[:32],
            "no_hands_frame_ack": rtts[32:],
            "frame_32_ack": [rtts[31]],
            "prediction_from_frame_32": [self.prediction - self.sent[31]],
            "prediction_from_first_frame": [self.prediction - self.sent[0]],
            "reset_from_first_no_hands_frame": [self.ack[-1] - self.sent[32]],
            "reset_from_final_no_hands_frame": [rtts[-1]],
        }


def measure_exchange(ws, *, frame_gap, clock=time.monotonic, sleep=time.sleep):
    timed = _TimedSocket(ws, frame_gap=frame_gap, clock=clock, sleep=sleep)
    exchange(timed, pause=timed.pause)
    return timed.samples()


def summarize(samples):
    ordered = sorted(samples)

    def ms(seconds):
        return round(seconds * 1000, 3)

    return {"count": len(ordered), "min": ms(ordered[0]), "p50": ms(median(ordered)),
            "p95": ms(ordered[math.ceil(0.95 * len(ordered)) - 1]), "max": ms(ordered[-1])}


def run_session(port, frame_gap):
    started = time.monotonic()
    # Supply an already connected loopback socket; no address resolution of
    # user input, HTTP proxy, or new connection to a redirect target.
    with socket.create_connection((HOST, port), timeout=OPEN_TIMEOUT) as raw_socket:
        remaining = OPEN_TIMEOUT - (time.monotonic() - started)
        if remaining <= 0:
            raise TimeoutError("Opening connection timed out")
        with connect(f"ws://{HOST}:{port}/ws/infer", sock=raw_socket, origin=ORIGIN,
                     proxy=None, open_timeout=remaining, close_timeout=2, ping_interval=None,
                     compression=None, max_size=512_000, logger=QUIET_LOGGER) as ws:
            handshake = time.monotonic() - started
            samples = measure_exchange(ws, frame_gap=frame_gap)
    return {"handshake": [handshake], **samples}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    options = (
        ("port", 8000, 1, 65535), ("runs", 3, 1, 5), ("warmup", 0, 0, 2),
        ("frame-gap-ms", 40, 0, 100),
    )
    for name, default, low, high in options:
        parser.add_argument(f"--{name}", type=int, default=default,
                            help=f"integer from {low} to {high} (default: {default})")
    args = parser.parse_args(argv)
    for name, _, low, high in options:
        if not low <= getattr(args, name.replace("-", "_")) <= high:
            parser.error(f"--{name} must be between {low} and {high}")
    observations = defaultdict(list)
    try:
        for i in range(args.warmup + args.runs):
            samples = run_session(args.port, args.frame_gap_ms / 1000)
            if i >= args.warmup:
                for key, values in samples.items():
                    observations[key].extend(values)
    except (OSError, WebSocketException, ValueError, TypeError, RecursionError) as error:
        print(f"Latency benchmark failed ({type(error).__name__}).", file=sys.stderr)
        return 1

    print(json.dumps({"units": "ms", "runs": args.runs, "warmup": args.warmup,
                      "frame_gap_ms": args.frame_gap_ms,
                      "latency": {key: summarize(values) for key, values in observations.items()}},
                     indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
