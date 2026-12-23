"""Dataset validation and participant-level splitting for SIGNAL landmarks."""

import json
import math
import re
from pathlib import Path

import numpy as np
from backend.config import DEFAULT_SIGNS
from .dataset_integrity import DEFAULT_SPLIT_POLICY, compute_participant_split, hand_slot_count, has_sampled_face_reference
from .registry_validators import BASELINE_CHECKPOINT_SHA256
from .pipeline_v5 import canonical_json_hash


def _unique_fields(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError(f"Repeated JSON field: {key}")
        obj[key] = value
    return obj


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _number(value):
    return type(value) in (float, int) and -3.4e38 <= value <= 3.4e38 and math.isfinite(value)


def load_json(path: Path):
    with path.open(encoding="utf-8") as source:
        return json.load(source, object_pairs_hook=_unique_fields)


def validate_classes(manifest, *, full_prefix=False):
    if (not isinstance(manifest, dict) or manifest.get("schema") != "signal.uzsl.class-manifest"
            or type(manifest.get("schemaVersion")) is not int or manifest["schemaVersion"] != 1
            or manifest.get("language") != "uzsl"):
        return ["Expected a UzSL class manifest v1"]
    errors = []
    if manifest.get("synthetic", False) is not False:
        errors.append("Class manifest cannot be synthetic")
    if not _text(manifest.get("reviewedBy")) or manifest["reviewedBy"].startswith("REPLACE_"):
        errors.append("Class manifest must identify a qualified reviewer")
    if manifest.get("baselineCheckpointSha256", BASELINE_CHECKPOINT_SHA256) != BASELINE_CHECKPOINT_SHA256:
        errors.append("Incorrect baseline checkpoint digest")
    if manifest.get("preprocessingContract", {"rawVectorSize": 1662, "sequenceFrames": 32, "channels": 708}) != {
            "rawVectorSize": 1662, "sequenceFrames": 32, "channels": 708}:
        errors.append("Incompatible preprocessing contract")
    classes = manifest.get("classes")
    if not isinstance(classes, list) or not classes:
        return errors + ["Class manifest must contain reviewed classes"]
    labels = []
    for index, item in enumerate(classes):
        if (not isinstance(item, dict) or not _text(item.get("id")) or not _text(item.get("gloss"))
                or not re.fullmatch("[a-z0-9_']{1,128}", item["id"])):
            errors.append(f"classes[{index}] needs a valid id and gloss")
            continue
        label = item["id"]
        labels.append(label)
        if not _text(item.get("reviewedBy")) or item["reviewedBy"].startswith("REPLACE_"):
            errors.append(f"Class {label} needs a reviewer")
        if "outputIndex" in item and (type(item["outputIndex"]) is not int or item["outputIndex"] != index):
            errors.append(f"Class {label} has a mismatched outputIndex")
        if item.get("reviewStatus", "approved" if label in DEFAULT_SIGNS else None) != "approved":
            errors.append(f"Class {label} must have reviewStatus=approved")
        if label not in DEFAULT_SIGNS and not _text(item.get("description")):
            errors.append(f"Expanded class {label} needs a reviewed gesture description")
    if len(labels) != len(set(labels)):
        errors.append("Class IDs in manifest must be unique")
    if (full_prefix or len(labels) >= len(DEFAULT_SIGNS) or any(label not in DEFAULT_SIGNS for label in labels)):
        if labels[:len(DEFAULT_SIGNS)] != DEFAULT_SIGNS:
            errors.append("The first 50 class IDs must preserve the production checkpoint order")
    return errors


def validate_inputs(dataset, manifest, *, require_coverage=True, research_evaluation=False):
    errors = []
    if not isinstance(dataset, dict):
        return ["Dataset root must be an object"]
    if not isinstance(manifest, dict):
        return ["Class manifest root must be an object"]
    if dataset.get("synthetic", False) is not False or type(dataset.get("schemaVersion")) is not int:
        errors.append("Invalid or synthetic recording export")
    if dataset.get("schema") != "signal.uzsl.landmarks" or dataset.get("schemaVersion") != 1:
        errors.append("Unsupported landmark dataset schema/version")
    if dataset.get("vectorSize") != 1662:
        errors.append("Dataset vectorSize must be 1662")
    utterances = dataset.get("utterances")
    if not isinstance(utterances, list) or not utterances:
        errors.append("Dataset must contain utterances")
        utterances = []

    errors.extend(validate_classes(manifest))
    if errors:
        return errors
    labels = [item["id"] for item in manifest["classes"]]
    definitions = {item["id"]: canonical_json_hash(item) for item in manifest["classes"]}
    participant_ids = set()
    utterance_ids = set()
    observed_labels = set()
    sign_segment_count = 0
    for utterance_index, utterance in enumerate(utterances):
        prefix = f"utterances[{utterance_index}]"
        if not isinstance(utterance, dict):
            errors.append(f"{prefix} must be an object")
            continue
        uid = utterance.get("id")
        if not _text(uid) or uid in utterance_ids:
            errors.append(f"{prefix}.id must be present and unique")
        else:
            utterance_ids.add(uid)
        participant = utterance.get("participantId")
        if not _text(participant) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{2,39}", participant):
            errors.append(f"{prefix}.participantId must be a pseudonymous code (3–40)")
        else:
            participant_ids.add(participant)
        session = utterance.get("sessionId")
        if not _text(session) or not re.fullmatch(r"[A-Za-z0-9_-]{3,60}", session):
            errors.append(f"{prefix}.sessionId must be a pseudonymous code (3–60)")
        if utterance.get("nominalSampleRateHz") != 10:
            errors.append(f"{prefix}.nominalSampleRateHz must be 10")
        expected = "research-evaluation" if research_evaluation else "collection"
        if utterance.get("purpose", "collection") != expected:
            errors.append(f"{prefix} recording purpose must be {expected}")
        if utterance.get("synthetic", False) is not False:
            errors.append(f"{prefix} cannot be synthetic")
        if utterance.get("language") != "uzsl" or utterance.get("consentConfirmed") is not True:
            errors.append(f"{prefix} must be UzSL data with explicit consent")
        if utterance.get("source") != "SIGNAL browser landmark recorder" or utterance.get("boundaryMethod") != "human-marked":
            errors.append(f"{prefix} must preserve SIGNAL source and human-marked boundary provenance")
        frames = utterance.get("frames")
        segments = utterance.get("segments")
        if not isinstance(frames, list) or len(frames) < 2:
            errors.append(f"{prefix} must contain at least two frames")
            continue
        if len(frames) > 300:
            errors.append(f"{prefix} exceeds 300 frames")
            continue
        timestamps = []
        for frame_index, frame in enumerate(frames):
            if not isinstance(frame, dict):
                errors.append(f"{prefix}.frames[{frame_index}] must be an object")
                continue
            timestamp = frame.get("timestampMs")
            vector = frame.get("landmarks")
            if type(timestamp) is not int or timestamp > 2**53 - 1:
                errors.append(f"{prefix}.frames[{frame_index}] has an invalid timestamp")
            else:
                timestamps.append(float(timestamp))
                if timestamp < 0:
                    errors.append(f"{prefix}.frames[{frame_index}] timestamp must be nonnegative")
            hand_count = frame.get("handCount")
            if type(hand_count) is not int or not 0 <= hand_count <= 2:
                errors.append(f"{prefix}.frames[{frame_index}] handCount must be an integer from 0 to 2")
            if not isinstance(vector, list) or len(vector) != 1662:
                errors.append(f"{prefix}.frames[{frame_index}] must contain a 1662-value vector")
            elif not all(_number(v) for v in vector):
                errors.append(f"{prefix}.frames[{frame_index}] landmarks must be finite float32 numbers")
            else:
                # The recorder zero-fills absent right / left hand slots (21 xyz points each).
                detected = hand_slot_count(vector)
                if hand_count != detected:
                    errors.append(f"{prefix}.frames[{frame_index}] handCount conflicts with hand landmarks")
        if len(timestamps) != len(frames) or any(b <= a for a, b in zip(timestamps, timestamps[1:])):
            errors.append(f"{prefix} timestamps must be strictly increasing")
        elif any(b - a < 100 for a, b in zip(timestamps, timestamps[1:])):
            errors.append(f"{prefix} exceeds 10 FPS")
        if not isinstance(segments, list) or not segments:
            errors.append(f"{prefix} must contain manually labelled segments")
            continue
        next_start = 0
        for segment_index, segment in enumerate(segments):
            if not isinstance(segment, dict):
                errors.append(f"{prefix}.segments[{segment_index}] must be an object")
                continue
            kind = segment.get("kind")
            label = segment.get("gloss")
            if not isinstance(label, str) or label != label.strip():
                errors.append(f"{prefix}.segments[{segment_index}] invalid gloss")
                continue
            if kind not in ("sign", "transition", "non-sign"):
                errors.append(f"{prefix}.segments[{segment_index}] kind must be sign, transition, or non-sign")
            elif kind == "sign":
                sign_segment_count += 1
                if label not in labels:
                    errors.append(f"{prefix}.segments[{segment_index}] class ID {label!r} is absent from the reviewed manifest")
                elif label not in DEFAULT_SIGNS or "definitionSha256" in segment:
                    if segment.get("definitionSha256") != definitions[label]:
                        errors.append(f"{prefix}.segments[{segment_index}] missing or changed sign definition")
                observed_labels.add(label)
            elif label or "definitionSha256" in segment:
                errors.append(f"{prefix}.segments[{segment_index}] non-sign segments cannot have a class gloss or definition")
            start, end = segment.get("startFrame"), segment.get("endFrame")
            if type(start) is not int or type(end) is not int or start != next_start or end <= start or end > len(frames):
                errors.append(f"{prefix}.segments[{segment_index}] frame range must be valid, contiguous, and half-open")
            else:
                if end - start < 2:
                    errors.append(f"{prefix}.segments[{segment_index}] needs at least two frames")
                if kind == "sign":
                    sign_frames = frames[start:end]
                    if not research_evaluation and not has_sampled_face_reference(sign_frames):
                        errors.append(f"{prefix}.segments[{segment_index}] missing face landmark 17 reference")
                    if end - start < 8:
                        errors.append(f"{prefix}.segments[{segment_index}] sign needs at least eight frames")
                    visible = sum(
                        isinstance(frame, dict) and isinstance(frame.get("handCount"), int)
                        and frame["handCount"] > 0 for frame in sign_frames
                    )
                    if visible < 8:
                        errors.append(f"{prefix}.segments[{segment_index}] needs at least eight visible frames")
                    if sign_frames and visible / len(sign_frames) < 0.75:
                        errors.append(f"{prefix}.segments[{segment_index}] hands must be visible in at least 75% of sign frames")
                next_start = end
        if next_start != len(frames):
            errors.append(f"{prefix} segments must cover the complete utterance")

    if not require_coverage:
        return errors
    if len(participant_ids) < 3:
        errors.append("At least three distinct participants are required for train/validation/test splits")
    if sign_segment_count == 0:
        errors.append("Training data must contain at least one manually labelled sign segment")
    if labels and observed_labels - set(labels):
        errors.append("Dataset contains labels missing from the reviewed class manifest")
    if labels and set(labels) - observed_labels:
        errors.append("Every manifest class must have at least one real labeled sign segment")
    return errors


def split_by_participant(utterances, seed):
    result = compute_participant_split(
        sorted({item["participantId"] for item in utterances}), {**DEFAULT_SPLIT_POLICY, "seed": seed}
    )
    if not result["ok"]:
        raise ValueError("; ".join(result["errors"]))
    return partition(utterances, result["participantsBySplit"]), result["participantsBySplit"]


def partition(utterances, participants_by_split):
    return {name: [row for row in utterances if row["participantId"] in people]
            for name, people in participants_by_split.items()}


def extract_examples(utterances, labels, sequence_length=32):
    label_to_index = {label: index for index, label in enumerate(labels)}
    examples, targets, groups = [], [], []
    for utterance in utterances:
        frame_vectors = np.asarray([frame["landmarks"] for frame in utterance["frames"]], dtype=np.float32)
        frame_times = np.asarray([frame["timestampMs"] for frame in utterance["frames"]], dtype=np.float64)
        for segment in utterance["segments"]:
            if segment["kind"] != "sign":
                continue
            start, end = segment["startFrame"], segment["endFrame"]
            sequence = frame_vectors[start:end]
            times = frame_times[start:end]
            sample_times = np.linspace(times[0], times[-1], sequence_length)
            right = np.searchsorted(times, sample_times, side="left").clip(0, len(times) - 1)
            left = np.maximum(right - 1, 0)
            denominator = times[right] - times[left]
            weight = np.divide(sample_times - times[left], denominator,
                               out=np.zeros_like(sample_times), where=denominator > 0)[:, None]
            resampled = sequence[left] * (1 - weight) + sequence[right] * weight
            if sequence_length == 32 and not np.any(resampled[:, 51:53].astype(np.float32)):
                raise ValueError("Missing face landmark 17 after sampling")
            examples.append(resampled)
            targets.append(label_to_index[segment["gloss"]])
            groups.append(utterance["participantId"])
    return np.asarray(examples, dtype=np.float32), np.asarray(targets, dtype=np.int64), groups
