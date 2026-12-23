"""Verify the deployed isolated-sign transport with one artificial 8-frame clip."""
import json
import re
import struct
from urllib.request import Request, build_opener

from check_deployment import BASE, DATA, ORIGIN, RENDER, NoRedirects, read

LAYOUT = json.loads((DATA / "uzslClipLayout.json").read_text(encoding="utf-8"))


def require(ok):
    if not ok:
        raise ValueError("Unexpected isolated clip response")


def synthetic_probe():
    result = bytearray()
    for i in range(8):
        result.extend(struct.pack("<I", i * 105))
        for x in LAYOUT["xOffsets"]:
            # One hand plus selected face points. Only the shape and protocol are tested.
            point = (0., 0.) if x >= 1599 else ((x % 32 + i + 1) / 64, (i + 1) / 10)
            result.extend(struct.pack("<ff", *point))
    return bytes(result)


def verify():
    url = RENDER + "clip"
    info = json.loads(read(url, 512_000, origin=True))
    require(isinstance(info, dict) and info.get("language") == "uzsl" and info.get("sequenceFrames") == 32)
    require(info.get("format") == LAYOUT["format"] and info.get("layoutSha256") == LAYOUT["layoutSha256"])
    labels, key = info.get("classIds"), info.get("modelKey")
    require(isinstance(labels, list) and labels[:50] == BASE["labels"] and
            all(isinstance(s, str) and re.fullmatch("[a-z0-9_']{1,128}", s) for s in labels) and
            len(set(labels)) == len(labels) == info.get("classes"))
    require(info.get("modelVersion") == ("baseline-50" if len(labels) == 50 else "expanded"))
    require(isinstance(key, str) and re.fullmatch("[a-f0-9]{64}", key))
    opener = build_opener(NoRedirects)
    preflight = Request(url, method="OPTIONS", headers={
        "Origin": ORIGIN, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-signal-model",
    })
    with opener.open(preflight, timeout=15) as response:
        require(response.status == 200 and response.headers.get("Access-Control-Allow-Origin") == ORIGIN)
        require("POST" in response.headers.get("Access-Control-Allow-Methods", ""))
        allowed = response.headers.get("Access-Control-Allow-Headers", "").lower()
        require("x-signal-model" in allowed and "content-type" in allowed)
    request = Request(url, data=synthetic_probe(), headers={
        "Origin": ORIGIN, "Content-Type": "application/octet-stream", "X-Signal-Model": key,
    })
    with opener.open(request, timeout=25) as response:
        require(response.status == 200 and response.headers.get("Access-Control-Allow-Origin") == ORIGIN)
        require("no-store" in response.headers.get("Cache-Control", ""))
        raw = response.read(4097)
    require(len(raw) <= 4096)
    data = json.loads(raw)
    require(isinstance(data, dict) and set(data) == {"modelKey", "indices"} and data["modelKey"] == key)
    ids = data["indices"]
    require(isinstance(ids, list) and len(ids) == 3 and
            all(type(i) is int and 0 <= i < len(labels) for i in ids) and len(set(ids)) == 3)


if __name__ == "__main__":
    try:
        verify()
    except (OSError, ValueError, TypeError) as error:
        print("Isolated clip smoke test failed", type(error).__name__)
        raise SystemExit(1)
    print("Clip model binding, browser preflight and three distinct suggestions verified.")
