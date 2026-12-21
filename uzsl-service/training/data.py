"""Dataset validation and participant-level splitting for SIGNAL landmarks."""

import json
from pathlib import Path

import numpy as np
from backend.config import DEFAULT_SIGNS


def load_json(path: Path):
    with path.open(encoding="utf-8") as source:
        return json.load(source)


def validate_inputs(dataset, manifest):
    errors = []
    if not isinstance(dataset, dict):
        return ["Dataset root must be an object"]
    if not isinstance(manifest, dict):
        return ["Class manifest root must be an object"]
    if dataset.get("schema") != "signal.uzsl.landmarks" or dataset.get("schemaVersion") != 1:
        errors.append("Unsupported landmark dataset schema/version")
    if dataset.get("vectorSize") != 1662:
        errors.append("Dataset vectorSize must be 1662")
    utterances = dataset.get("utterances")
    if not isinstance(utterances, list) or not utterances:
        errors.append("Dataset must contain utterances")
        utterances = []

    classes = manifest.get("classes")
    if manifest.get("schema") != "signal.uzsl.class-manifest" or manifest.get("schemaVersion") != 1:
        errors.append("Unsupported class manifest schema/version")
    if manifest.get("language") != "uzsl":
        errors.append("Class manifest language must be uzsl")
    if not str(manifest.get("reviewedBy", "")).strip():
        errors.append("Class manifest must identify a qualified reviewer")
    if not isinstance(classes, list) or not classes:
        errors.append("Class manifest must contain reviewed classes")
        classes = []
    labels = []
    for item in classes:
        if not isinstance(item, dict) or not str(item.get("id", "")).strip() or not str(item.get("gloss", "")).strip():
            errors.append("Each manifest class needs nonempty id and gloss")
            continue
        if str(item.get("reviewedBy", "")).strip() == "":
            errors.append(f"Class {item['id']} needs a reviewer")
        labels.append(item["id"])
    if len(labels) != len(set(labels)):
        errors.append("Class IDs in manifest must be unique")
    if len(labels) >= len(DEFAULT_SIGNS) and labels[:len(DEFAULT_SIGNS)] != DEFAULT_SIGNS:
        errors.append("The first 50 class IDs must preserve the production checkpoint order")
    if len(labels) > len(DEFAULT_SIGNS):
        for item in classes:
            if isinstance(item, dict) and item.get("id") in labels[len(DEFAULT_SIGNS):]:
                if not str(item.get("description", "")).strip():
                    errors.append(f"Expanded class {item['id']} needs a reviewed gesture description")
                if item.get("reviewStatus") != "approved":
                    errors.append(f"Expanded class {item['id']} must have reviewStatus=approved")

    participant_ids = set()
    observed_labels = set()
    sign_segment_count = 0
    for utterance_index, utterance in enumerate(utterances):
        prefix = f"utterances[{utterance_index}]"
        if not isinstance(utterance, dict):
            errors.append(f"{prefix} must be an object")
            continue
        participant = str(utterance.get("participantId", "")).strip()
        if not participant:
            errors.append(f"{prefix}.participantId is required")
        participant_ids.add(participant)
        if not str(utterance.get("sessionId", "")).strip():
            errors.append(f"{prefix}.sessionId is required")
        if utterance.get("language") != "uzsl" or utterance.get("consentConfirmed") is not True:
            errors.append(f"{prefix} must be UzSL data with explicit consent")
        if utterance.get("source") != "SIGNAL browser landmark recorder" or utterance.get("boundaryMethod") != "human-marked":
            errors.append(f"{prefix} must preserve SIGNAL source and human-marked boundary provenance")
        frames = utterance.get("frames")
        segments = utterance.get("segments")
        if not isinstance(frames, list) or len(frames) < 2:
            errors.append(f"{prefix} must contain at least two frames")
            continue
        timestamps = []
        for frame_index, frame in enumerate(frames):
            if not isinstance(frame, dict):
                errors.append(f"{prefix}.frames[{frame_index}] must be an object")
                continue
            timestamp = frame.get("timestampMs")
            vector = frame.get("landmarks")
            if not isinstance(timestamp, (int, float)) or not np.isfinite(timestamp):
                errors.append(f"{prefix}.frames[{frame_index}] has an invalid timestamp")
            else:
                timestamps.append(float(timestamp))
                if timestamp < 0:
                    errors.append(f"{prefix}.frames[{frame_index}] timestamp must be nonnegative")
            hand_count = frame.get("handCount")
            if not isinstance(hand_count, int) or not 0 <= hand_count <= 2:
                errors.append(f"{prefix}.frames[{frame_index}] handCount must be an integer from 0 to 2")
            if not isinstance(vector, list) or len(vector) != 1662:
                errors.append(f"{prefix}.frames[{frame_index}] must contain a 1662-value vector")
            else:
                try:
                    numeric_vector = np.asarray(vector, dtype=np.float64)
                    if not np.isfinite(numeric_vector).all():
                        errors.append(f"{prefix}.frames[{frame_index}] contains non-finite landmarks")
                except (TypeError, ValueError):
                    errors.append(f"{prefix}.frames[{frame_index}] landmarks must be numeric")
        if len(timestamps) != len(frames) or any(b <= a for a, b in zip(timestamps, timestamps[1:])):
            errors.append(f"{prefix} timestamps must be strictly increasing")
        if not isinstance(segments, list) or not segments:
            errors.append(f"{prefix} must contain manually labelled segments")
            continue
        next_start = 0
        for segment_index, segment in enumerate(segments):
            if not isinstance(segment, dict):
                errors.append(f"{prefix}.segments[{segment_index}] must be an object")
                continue
            kind = segment.get("kind")
            label = str(segment.get("gloss", "")).strip()
            if kind not in ("sign", "transition", "non-sign"):
                errors.append(f"{prefix}.segments[{segment_index}] kind must be sign, transition, or non-sign")
            elif kind == "sign":
                sign_segment_count += 1
                if label not in labels:
                    errors.append(f"{prefix}.segments[{segment_index}] class ID {label!r} is absent from the reviewed manifest")
                observed_labels.add(label)
            elif label:
                errors.append(f"{prefix}.segments[{segment_index}] non-sign segments cannot have a class gloss")
            start, end = segment.get("startFrame"), segment.get("endFrame")
            if not isinstance(start, int) or not isinstance(end, int) or start != next_start or end <= start or end > len(frames):
                errors.append(f"{prefix}.segments[{segment_index}] frame range must be valid, contiguous, and half-open")
            else:
                if end - start < 2:
                    errors.append(f"{prefix}.segments[{segment_index}] needs at least two frames")
                if kind == "sign":
                    sign_frames = frames[start:end]
                    if end - start < 8:
                        errors.append(f"{prefix}.segments[{segment_index}] sign needs at least eight frames")
                    visible = sum(
                        isinstance(frame, dict) and isinstance(frame.get("handCount"), int)
                        and frame["handCount"] > 0 for frame in sign_frames
                    )
                    if sign_frames and visible / len(sign_frames) < 0.75:
                        errors.append(f"{prefix}.segments[{segment_index}] hands must be visible in at least 75% of sign frames")
                next_start = end
        if next_start != len(frames):
            errors.append(f"{prefix} segments must cover the complete utterance")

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
    participants = sorted({item["participantId"] for item in utterances})
    if len(participants) < 3:
        raise ValueError("Need at least three participants for independent train/validation/test splits")
    rng = np.random.default_rng(seed)
    rng.shuffle(participants)
    train_count = max(1, int(round(len(participants) * 0.70)))
    validation_count = max(1, int(round(len(participants) * 0.15)))
    if train_count + validation_count >= len(participants):
        train_count = len(participants) - 2
        validation_count = 1
    train_people = set(participants[:train_count])
    validation_people = set(participants[train_count:train_count + validation_count])
    test_people = set(participants[train_count + validation_count:])
    assignments = {}
    for name, people in (("train", train_people), ("validation", validation_people), ("test", test_people)):
        assignments[name] = [item for item in utterances if item["participantId"] in people]
    return assignments, {"train": sorted(train_people), "validation": sorted(validation_people), "test": sorted(test_people)}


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
            examples.append(resampled)
            targets.append(label_to_index[segment["gloss"]])
            groups.append(utterance["participantId"])
    return np.asarray(examples, dtype=np.float32), np.asarray(targets, dtype=np.int64), groups
