"""Verify the operator-pinned, minimal inference package before any model deserialization."""
import hashlib
import json
import re
from pathlib import Path

from backend.config import CHANNELS, DEFAULT_SIGNS, MAX_LEN, MODEL_DIM

SHA = re.compile(r"[a-f0-9]{64}")
LABEL = re.compile(r"[a-z0-9_']{1,128}")


def _require(condition, message):
    if not condition:
        raise RuntimeError(f"Expanded release rejected: {message}")


def verify_release(directory: Path, pin: str, baseline_sha: str, max_bytes: int):
    _require(SHA.fullmatch(pin), "set SIGNAL_APPROVED_RELEASE_SHA256 from a trusted offline release review")
    try:
        config_path = directory / "config.json"
        _require(config_path.stat().st_size <= 512_000, "oversized configuration")
        config_bytes = config_path.read_bytes()
        _require(hashlib.sha256(config_bytes).hexdigest() == pin, "configuration pin mismatch")
        config = json.loads(config_bytes)
        _require(isinstance(config, dict), "invalid configuration")
        _require(config.get("schema") == "signal.uzsl.serving-release" and
                 type(config.get("schemaVersion")) is int and config["schemaVersion"] == 1 and
                 config.get("approvalStatus") == "approved" and config.get("modelVersion") == "expanded",
                 "expected a reviewed serving release, never an experimental training folder")
        _require(config.get("baselineSha256") == baseline_sha, "baseline mismatch")
        for key in ("approvalSha256", "classesSha256", "checkpointSHA256", "integritySha256", "comparisonSha256"):
            _require(isinstance(config.get(key), str) and SHA.fullmatch(config[key]), f"missing {key}")
        _require(config["checkpointSHA256"] != baseline_sha, "baseline cannot be relabelled")
        expected = {"sequenceFrames": MAX_LEN, "rawVectorSize": 1662,
                    "preprocessedChannels": CHANNELS, "modelDim": MODEL_DIM}
        _require(all(config.get(key) == value for key, value in expected.items()), "incompatible feature contract")
        classes = directory / "classes.json"
        _require(classes.stat().st_size <= 512_000, "oversized class manifest")
        data = classes.read_bytes()
        _require(hashlib.sha256(data).hexdigest() == config["classesSha256"], "class manifest mismatch")
        manifest = json.loads(data)
        _require(isinstance(manifest, dict) and manifest.get("schema") == "signal.uzsl.serving-classes"
                 and manifest.get("schemaVersion") == 1 and manifest.get("language") == "uzsl",
                 "invalid serving labels")
        labels = manifest.get("labels")
        _require(isinstance(labels, list) and all(isinstance(i, str) and LABEL.fullmatch(i) for i in labels)
                 and len(labels) > len(DEFAULT_SIGNS) and len(labels) == len(set(labels))
                 and labels[:len(DEFAULT_SIGNS)] == DEFAULT_SIGNS and labels == config.get("labels"),
                 "must keep the ordered 50-class prefix and unique IDs")
        checkpoint = directory / "best_model.pth"
        _require(0 < checkpoint.stat().st_size <= max_bytes, "invalid checkpoint size")
        weights = checkpoint.read_bytes()
        _require(hashlib.sha256(weights).hexdigest() == config["checkpointSHA256"], "checkpoint mismatch")
        return weights, labels
    except (OSError, ValueError, TypeError) as exc:
        raise RuntimeError("Cannot read approved serving release") from exc
