"""Dataset integrity, identity, authorization, duplicate, split, and manifest validation.

Mirrors src/services/uzslDatasetIntegrity.ts so TypeScript and Python produce
identical canonical JSON hashes and accept each other's manifests.
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
from typing import Any

from backend.config import DEFAULT_SIGNS
from training.pipeline_v5 import canonical_json_hash
from training.registry_validators import BASELINE_CHECKPOINT_SHA256

DATASET_INTEGRITY_SCHEMA_VERSION = 1
IDENTITY_CLASS_MANIFEST_SCHEMA_VERSION = 1

BASELINE_IDENTITY_REVIEWER = "uzslr-isolated-dynamic-baseline"

RAW_LANDMARK_VECTOR_SIZE = 1662
MIN_SIGN_FRAMES = 8
MIN_HAND_VISIBILITY_RATIO = 0.75
LANDMARK_QUANTIZATION = 1_000_000
INPUT_HASH_FIELDS = ("sampleXYSha256", "sampleModelInputSha256")

DEFAULT_PREPROCESSING = {
    "schemaVersion": "mediapipe-holistic-1662-to-32x708-v1",
    "rawVectorSize": 1662,
    "sequenceFrames": 32,
    "featureChannels": 708,
    "resampling": "timestamp_linear",
}

DEFAULT_SPLIT_POLICY = {
    "strategy": "participant_separated",
    "seed": 1729,
    "trainRatio": 0.7,
    "validationRatio": 0.15,
    "testRatio": 0.15,
    "allowParticipantLeakage": False,
}

SPLIT_NAMES = ("train", "validation", "test")


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_finite_number(value: Any) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and (isinstance(value, int) or math.isfinite(value))
        and abs(value) <= 3.4e38
    )


def _visible_coordinate(value):
    # Below half the smallest positive float32 subnormal the input rounds to zero.
    return _is_finite_number(value) and abs(value) > 2.0**-150


def _float32(value):
    return struct.unpack("<f", struct.pack("<f", value))[0]


def has_sampled_face_reference(frames):
    """Cross-language admission check of x/y at face point 17 in the 32 sampled frames."""
    if len(frames) < 2:
        return False
    for frame in frames:
        if not isinstance(frame, dict) or not _is_finite_number(frame.get("timestampMs")):
            return False
        channels = frame.get("landmarks")
        if (not isinstance(channels, list) or len(channels) != RAW_LANDMARK_VECTOR_SIZE
                or not all(_is_finite_number(v) for v in channels[51:53])):
            return False
    if any(_visible_coordinate(v) for f in (frames[0], frames[-1]) for v in f["landmarks"][51:53]):
        return True
    start = frames[0]["timestampMs"]
    step = (frames[-1]["timestampMs"] - start) / 31
    right = 1
    for i in range(1, 31):
        time = start + step*i
        while right < len(frames)-1 and frames[right]["timestampMs"] < time:
            right += 1
        a, b = frames[right-1], frames[right]
        delta = b["timestampMs"] - a["timestampMs"]
        if delta <= 0:
            return False
        weight = (time - a["timestampMs"]) / delta
        if any(_visible_coordinate(_float32(a["landmarks"][col])*(1-weight) +
                                   _float32(b["landmarks"][col])*weight) for col in (51, 52)):
            return True
    return False


def hand_slot_count(landmarks):
    # Each slot holds 21 XYZ triples. Depth cannot make a missing XY hand visible.
    return sum(any(_visible_coordinate(landmarks[i]) or _visible_coordinate(landmarks[i+1])
                   for i in range(start, start + 63, 3)) for start in (1536, 1599))


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def concept_id_for_class(class_id: str) -> str:
    return f"uzsl:concept:{class_id}"


def sign_definition_id_for_class(class_id: str, version: int = 1) -> str:
    return f"uzsl:signdef:v{version}:{class_id}"


def recognition_class_id_for_class(class_id: str) -> str:
    return f"uzsl:recognition-class:{class_id}"


def sample_id_for(dataset_id: str, utterance_id: str, segment_index: int, class_id: str) -> str:
    digest = canonical_json_hash(
        {
            "datasetId": dataset_id,
            "utteranceId": utterance_id,
            "segmentIndex": segment_index,
            "classId": class_id,
        }
    )
    return f"uzsl:sample:{digest[:16]}"


def build_identity_class_manifest(
    expanded_entries: list[dict[str, Any]] | None = None,
    *,
    manifest_version: str = "baseline-50-identity-v1",
    reviewed_by: str = BASELINE_IDENTITY_REVIEWER,
    baseline_checkpoint_sha256: str = BASELINE_CHECKPOINT_SHA256,
) -> dict[str, Any]:
    classes: list[dict[str, Any]] = []
    for index, class_id in enumerate(DEFAULT_SIGNS):
        classes.append(
            {
                "outputIndex": index,
                "classId": class_id,
                "dictionaryConceptId": concept_id_for_class(class_id),
                "signDefinitionId": sign_definition_id_for_class(class_id),
                "recognitionClassId": recognition_class_id_for_class(class_id),
                "gloss": class_id,
                "isBaseline": True,
                "reviewStatus": "approved",
                "reviewedBy": reviewed_by,
            }
        )
    for offset, entry in enumerate(expanded_entries or []):
        class_id = entry["classId"]
        expanded = {
            "outputIndex": len(DEFAULT_SIGNS) + offset,
            "classId": class_id,
            "dictionaryConceptId": concept_id_for_class(class_id),
            "signDefinitionId": sign_definition_id_for_class(class_id),
            "recognitionClassId": recognition_class_id_for_class(class_id),
            "gloss": entry["gloss"],
            "isBaseline": False,
            "reviewStatus": entry.get("reviewStatus", "pending"),
            "reviewedBy": entry["reviewedBy"],
        }
        if entry.get("description") is not None:
            expanded["description"] = entry["description"]
        classes.append(expanded)
    return {
        "schema": "signal.uzsl.identity-class-manifest",
        "schemaVersion": IDENTITY_CLASS_MANIFEST_SCHEMA_VERSION,
        "language": "uzsl",
        "manifestVersion": manifest_version,
        "reviewedBy": reviewed_by,
        "baselineCheckpointSha256": baseline_checkpoint_sha256,
        "classes": classes,
    }


def validate_identity_class_manifest(
    value: Any, baseline_ids: list[str] | None = None
) -> list[str]:
    baseline_ids = list(baseline_ids if baseline_ids is not None else DEFAULT_SIGNS)
    errors: list[str] = []
    if not isinstance(value, dict):
        return ["Identity class manifest must be an object"]
    manifest = value
    if (
        manifest.get("schema") != "signal.uzsl.identity-class-manifest"
        or manifest.get("schemaVersion") != 1
    ):
        errors.append("Unsupported identity class manifest schema/version")
    if manifest.get("language") != "uzsl":
        errors.append("Identity class manifest language must be uzsl")
    if not str(manifest.get("manifestVersion", "")).strip():
        errors.append("Identity class manifest manifestVersion is required")
    if not str(manifest.get("reviewedBy", "")).strip():
        errors.append("Identity class manifest reviewedBy is required")
    sha = str(manifest.get("baselineCheckpointSha256", ""))
    if len(sha) != 64 or any(c not in "0123456789abcdefABCDEF" for c in sha):
        errors.append("baselineCheckpointSha256 must be a 64-character hex digest")
    elif sha != BASELINE_CHECKPOINT_SHA256:
        errors.append("baselineCheckpointSha256 does not match the pinned production baseline checkpoint")

    classes = manifest.get("classes")
    if not isinstance(classes, list) or not classes:
        errors.append("Identity class manifest must contain at least one class")
        return errors
    if len(classes) < len(baseline_ids):
        errors.append(
            f"Identity class manifest must contain at least {len(baseline_ids)} baseline classes"
        )
    elif [
        c.get("classId") if isinstance(c, dict) else None for c in classes[: len(baseline_ids)]
    ] != baseline_ids:
        errors.append(
            "Identity class manifest must preserve the exact baseline class IDs and order as a prefix"
        )

    seen: dict[str, set[Any]] = {
        "classId": set(),
        "dictionaryConceptId": set(),
        "signDefinitionId": set(),
        "recognitionClassId": set(),
        "outputIndex": set(),
    }
    baseline_set = set(baseline_ids)

    for index, entry in enumerate(classes):
        if not isinstance(entry, dict):
            errors.append(f"classes[{index}] must be an object")
            continue
        if entry.get("outputIndex") != index or not _is_int(entry.get("outputIndex")):
            errors.append(f"classes[{index}].outputIndex must equal its position ({index})")
        class_id = entry.get("classId", "")
        if not isinstance(class_id, str) or not class_id or any(
            c not in "abcdefghijklmnopqrstuvwxyz0123456789_'" for c in class_id
        ):
            errors.append(f"classes[{index}].classId is missing or invalid")
            class_id = ""
        if entry.get("dictionaryConceptId") != concept_id_for_class(class_id):
            errors.append(f"classes[{index}].dictionaryConceptId is not deterministic for classId")
        if entry.get("signDefinitionId") != sign_definition_id_for_class(class_id):
            errors.append(f"classes[{index}].signDefinitionId is not deterministic for classId")
        if entry.get("recognitionClassId") != recognition_class_id_for_class(class_id):
            errors.append(f"classes[{index}].recognitionClassId is not deterministic for classId")
        if not str(entry.get("gloss", "")).strip():
            errors.append(f"classes[{index}].gloss is required")
        if not str(entry.get("reviewedBy", "")).strip():
            errors.append(f"classes[{index}].reviewedBy is required")

        is_baseline = class_id in baseline_set
        if entry.get("isBaseline") is not is_baseline:
            errors.append(f"classes[{index}].isBaseline does not match the baseline class list")
        if entry.get("reviewStatus") != "approved":
            errors.append(f'classes[{index}] must have reviewStatus="approved"')
        if not is_baseline and not str(entry.get("description") or "").strip():
            errors.append(f"Expanded class {class_id} requires a reviewed gesture description")

        for key, bucket in seen.items():
            tracked = entry.get(key)
            if tracked in bucket:
                errors.append(f"Duplicate {key} in identity class manifest: {tracked}")
            bucket.add(tracked)

    return errors


def _ratio_to_basis_points(ratio: Any) -> int:
    if not _is_finite_number(ratio):
        return -1
    return math.floor(float(ratio) * 10000 + 0.5)


def _participant_rank(seed: int, participant_id: str) -> str:
    return _sha256_text(f"{seed}:{participant_id}")


def compute_participant_split(
    participant_ids: list[str], policy: dict[str, Any] | None = None, *,
    prior_assignments: dict[str, str] | None = None,
) -> dict[str, Any]:
    policy = policy if policy is not None else DEFAULT_SPLIT_POLICY
    errors: list[str] = []
    empty = {
        "ok": False,
        "errors": errors,
        "ratiosBasisPoints": {"train": 0, "validation": 0, "test": 0},
        "counts": {"train": 0, "validation": 0, "test": 0},
        "participantsBySplit": {"train": [], "validation": [], "test": []},
        "assignments": {},
    }
    if policy.get("strategy") != "participant_separated" or policy.get("allowParticipantLeakage") is not False:
        errors.append("Split policy must be participant_separated with allowParticipantLeakage=false")
    seed = policy.get("seed")
    if not _is_int(seed):
        errors.append("Split seed must be an integer")

    train_bp = _ratio_to_basis_points(policy.get("trainRatio"))
    validation_bp = _ratio_to_basis_points(policy.get("validationRatio"))
    test_bp = _ratio_to_basis_points(policy.get("testRatio"))
    if train_bp < 0 or validation_bp < 0 or test_bp < 0:
        errors.append("Split ratios must be finite numbers")
    else:
        if validation_bp <= 0 or test_bp <= 0 or train_bp <= 0:
            errors.append("trainRatio, validationRatio, and testRatio must each be > 0")
        if train_bp + validation_bp + test_bp != 10000:
            errors.append(
                "Split ratios must sum exactly to 1.0 in basis points "
                f"(got {train_bp + validation_bp + test_bp})"
            )

    unique_participants = sorted(set(participant_ids))
    for participant in unique_participants:
        if not _is_pseudonym(participant):
            errors.append(f'Participant pseudonym "{participant}" must be an ASCII pseudonymous identifier')
    if len(unique_participants) < 3:
        errors.append(
            "Need at least 3 distinct participants for a participant-separated "
            f"train/validation/test split (found {len(unique_participants)})"
        )
    if errors:
        return empty

    ranked = sorted(unique_participants, key=lambda p: (_participant_rank(int(seed), p), p))
    n = len(ranked)
    validation_count = max(1, (n * validation_bp) // 10000)
    test_count = max(1, (n * test_bp) // 10000)
    train_count = n - validation_count - test_count
    if train_count < 1:
        errors.append(
            f"Dataset cannot support a valid 3-way split: {n} participant(s) leave "
            f"{train_count} for training"
        )
        return empty

    prior = {} if prior_assignments is None else prior_assignments
    if not isinstance(prior, dict) or any(not _is_pseudonym(p) or group not in SPLIT_NAMES
                                          for p, group in prior.items()):
        errors.append("Invalid prior participant assignments")
        return empty
    if not prior.keys() & set(ranked):
        # Preserve the original algorithm exactly for the first cohort.
        train = ranked[:train_count]
        validation = ranked[train_count : train_count + validation_count]
        test = ranked[train_count + validation_count :]
    else:
        # Never move a returning person, even if rounding or withdrawals
        # make the nominal ratios unattainable. Only rank new arrivals.
        groups = {name: [p for p in ranked if prior.get(p) == name] for name in SPLIT_NAMES}
        newcomers = [p for p in ranked if p not in prior]
        targets = dict(train=train_count, validation=validation_count, test=test_count)
        vacant = [name for name in SPLIT_NAMES if not groups[name]]
        if len(newcomers) < len(vacant):
            errors.append("Split history requires additional participants to fill empty groups")
            return empty
        for person in newcomers:
            group = vacant.pop(0) if vacant else max(SPLIT_NAMES, key=lambda k: targets[k] - len(groups[k]))
            groups[group].append(person)
        train, validation, test = (groups[name] for name in SPLIT_NAMES)

    if not train or not validation or not test:
        errors.append("Dataset cannot support a valid 3-way participant split with non-empty groups")
        return empty

    participants_by_split = {
        "train": sorted(train),
        "validation": sorted(validation),
        "test": sorted(test),
    }
    assignments = {}
    for name, people in participants_by_split.items():
        for person in people:
            assignments[person] = name

    seen: dict[str, str] = {}
    for split, people in participants_by_split.items():
        for person in people:
            previous = seen.get(person)
            if previous and previous != split:
                errors.append(f"Participant leakage detected for {person}: {previous} and {split}")
            seen[person] = split
    if errors:
        return empty

    return {
        "ok": True,
        "errors": [],
        "ratiosBasisPoints": {"train": train_bp, "validation": validation_bp, "test": test_bp},
        "counts": {
            "train": len(train),
            "validation": len(validation),
            "test": len(test),
        },
        "participantsBySplit": participants_by_split,
        "assignments": assignments,
    }


def _is_pseudonym(value: Any) -> bool:
    if not isinstance(value, str) or not value:
        return False
    if len(value) > 64:
        return False
    allowed = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"
    return value[0].isalnum() and all(c in allowed for c in value) and value[0].isascii() and value[0].isalnum()


def _quantize(value: float) -> int:
    return math.floor(value * LANDMARK_QUANTIZATION + 0.5)


def _frame_structurally_valid(frame: Any) -> bool:
    if not isinstance(frame, dict):
        return False
    if not _is_finite_number(frame.get("timestampMs")):
        return False
    hand_count = frame.get("handCount")
    if not _is_int(hand_count) or not 0 <= hand_count <= 2:
        return False
    landmarks = frame.get("landmarks")
    if not isinstance(landmarks, list) or len(landmarks) != RAW_LANDMARK_VECTOR_SIZE:
        return False
    return all(_is_finite_number(v) for v in landmarks)


def canonicalize_frames_for_hash(frames: list[dict[str, Any]]) -> list[list[Any]]:
    return [
        [
            math.floor(float(frame["timestampMs"]) + 0.5),
            int(frame["handCount"]),
            [_quantize(float(v)) for v in frame["landmarks"]],
        ]
        for frame in frames
    ]


def compute_sample_content_hash(class_id: str, frames: list[dict[str, Any]]) -> str:
    return canonical_json_hash(
        {"classId": class_id, "frames": canonicalize_frames_for_hash(frames)}
    )


def compute_dataset_content_hash(dataset: dict[str, Any]) -> str:
    # Stream the lexicographically sorted canonical payload. A full corpus can contain
    # tens of millions of numbers. Retain just one converted utterance at a time.
    digest = hashlib.sha256()

    def add(value):
        digest.update(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))

    digest.update(b'{"schema":')
    add(dataset.get("schema"))
    digest.update(b',"schemaVersion":')
    add(dataset.get("schemaVersion"))
    digest.update(b',"utterances":[')
    first = True
    for utterance in dataset.get("utterances") or []:
        if not isinstance(utterance, dict):
            continue
        frames = []
        for frame in utterance.get("frames") or []:
            if not isinstance(frame, dict):
                frames.append([0, 0, []])
                continue
            timestamp = frame.get("timestampMs")
            hand_count = frame.get("handCount")
            landmarks = frame.get("landmarks")
            frames.append(
                [
                    math.floor(float(timestamp) + 0.5) if _is_finite_number(timestamp) else 0,
                    hand_count if _is_int(hand_count) else 0,
                    [
                        _quantize(float(v)) if _is_finite_number(v) else 0
                        for v in landmarks
                    ]
                    if isinstance(landmarks, list)
                    else [],
                ]
            )
        segments = []
        for segment in utterance.get("segments") or []:
            if isinstance(segment, dict):
                segments.append(
                    [
                        segment.get("kind"),
                        segment.get("gloss"),
                        segment.get("startFrame"),
                        segment.get("endFrame"),
                    ]
                )
        if not first:
            digest.update(b",")
        first = False
        add(
            {
                "id": utterance.get("id"),
                "participantId": utterance.get("participantId"),
                "sessionId": utterance.get("sessionId"),
                "segments": segments,
                "frames": frames,
            }
        )
    digest.update(b'],"vectorSize":')
    add(dataset.get("vectorSize"))
    digest.update(b"}")
    return digest.hexdigest()


def _validate_permission(permission: dict[str, Any], source_id: str) -> list[str]:
    errors: list[str] = []
    if permission.get("sourceId") != source_id:
        errors.append(
            f'Permission "{permission.get("permissionId")}" does not belong to source "{source_id}"'
        )
    status = permission.get("status")
    if status == "revoked" or permission.get("revokedAt"):
        errors.append(f'Permission "{permission.get("permissionId")}" is revoked')
    elif status != "active":
        errors.append(
            f'Permission "{permission.get("permissionId")}" is not active (status={status})'
        )
    if permission.get("verified") is not True:
        errors.append(f'Permission "{permission.get("permissionId")}" is unverified')
    if permission.get("mlTrainingPermitted") is not True:
        errors.append(f'Permission "{permission.get("permissionId")}" does not permit ML training')
    basis = permission.get("basis")
    if basis == "verified_license":
        if permission.get("licenseVerified") is not True:
            errors.append(
                f'Permission "{permission.get("permissionId")}" relies on an unverified license'
            )
        if not str(permission.get("licenseId") or "").strip():
            errors.append(f'Permission "{permission.get("permissionId")}" requires a licenseId')
    elif basis == "explicit_permission":
        if not str(permission.get("permissionId") or "").strip():
            errors.append("Explicit permission requires a permissionId")
    else:
        errors.append(f'Permission "{permission.get("permissionId")}" has an unsupported basis')
    return errors


def build_dataset_integrity(payload: dict[str, Any], *,
                            prior_assignments: dict[str, str] | None = None) -> dict[str, Any]:
    """Mirror of buildDatasetIntegrity in TypeScript."""
    synthetic = bool(payload.get("synthetic")) if isinstance(payload, dict) else False
    report: dict[str, Any] = {
        "valid": False,
        "trainingEligible": False,
        "synthetic": synthetic,
        "errors": [],
        "schemaErrors": [],
        "finiteNumberErrors": [],
        "frameChannelErrors": [],
        "handVisibilityErrors": [],
        "minimumUsableFrameErrors": [],
        "identityErrors": [],
        "authorizationErrors": [],
        "duplicateErrors": [],
        "splitErrors": [],
        "usableSampleCount": 0,
        "participantCount": 0,
        "sampleRecords": [],
        "duplicateGroups": [],
    }
    if not isinstance(payload, dict):
        report["schemaErrors"].append("Dataset integrity input must be an object")
        report["errors"] = list(report["schemaErrors"])
        return {"ok": False, "errors": report["errors"], "report": report}

    if (
        payload.get("schema") != "signal.uzsl.dataset-integrity-input"
        or payload.get("schemaVersion") != 1
    ):
        report["schemaErrors"].append("Unsupported dataset integrity input schema/version")
    dataset_id = str(payload.get("datasetId") or "").strip()
    dataset_version = str(payload.get("datasetVersion") or "").strip()
    if not dataset_id or not dataset_version:
        report["schemaErrors"].append("datasetId and datasetVersion are required")

    class_manifest = payload.get("classManifest")
    report["identityErrors"].extend(validate_identity_class_manifest(class_manifest))
    class_by_id: dict[str, dict[str, Any]] = {}
    if isinstance(class_manifest, dict) and isinstance(class_manifest.get("classes"), list):
        for entry in class_manifest["classes"]:
            if isinstance(entry, dict) and isinstance(entry.get("classId"), str):
                class_by_id[entry["classId"]] = entry

    dataset = payload.get("dataset")
    if not isinstance(dataset, dict):
        report["schemaErrors"].append("dataset must be an object")
        dataset = {}
    else:
        if dataset.get("schema") != "signal.uzsl.landmarks" or dataset.get("schemaVersion") != 1:
            report["schemaErrors"].append("Unsupported landmark dataset schema/version")
        if dataset.get("vectorSize") != RAW_LANDMARK_VECTOR_SIZE:
            report["frameChannelErrors"].append("Dataset vectorSize must be 1662")
        utterances_value = dataset.get("utterances")
        if not isinstance(utterances_value, list) or not utterances_value:
            report["schemaErrors"].append("Dataset must contain at least one utterance")

    authorization = payload.get("authorization")
    if not isinstance(authorization, dict):
        authorization = {"sources": [], "permissions": [], "consents": []}
    sources = authorization.get("sources")
    permissions = authorization.get("permissions")
    consents = authorization.get("consents")
    if not isinstance(sources, list) or not isinstance(permissions, list) or not isinstance(consents, list):
        report["authorizationErrors"].append(
            "authorization must provide sources, permissions, and consents arrays"
        )
        sources = sources if isinstance(sources, list) else []
        permissions = permissions if isinstance(permissions, list) else []
        consents = consents if isinstance(consents, list) else []
    if synthetic:
        if any(s.get("synthetic") is not True for s in sources if isinstance(s, dict)):
            report["authorizationErrors"].append(
                "Synthetic dataset input must use synthetic_fixture sources only"
            )
    else:
        if any(
            isinstance(s, dict)
            and (s.get("synthetic") is True or s.get("sourceType") == "synthetic_fixture")
            for s in sources
        ):
            report["authorizationErrors"].append(
                "Synthetic sources cannot be used in a non-synthetic dataset"
            )

    preprocessing_value = payload.get("preprocessing")
    preprocessing = preprocessing_value if isinstance(preprocessing_value, dict) else DEFAULT_PREPROCESSING
    if (
        preprocessing.get("rawVectorSize") != 1662
        or preprocessing.get("sequenceFrames") != 32
        or preprocessing.get("featureChannels") != 708
    ):
        report["frameChannelErrors"].append(
            "Preprocessing configuration must be 1662 raw -> 32x708"
        )

    split_policy_value = payload.get("splitPolicy")
    split_policy = split_policy_value if isinstance(split_policy_value, dict) else DEFAULT_SPLIT_POLICY
    sample_records: list[dict[str, Any]] = []
    used_sources: dict[str, dict[str, Any]] = {}
    used_consents: dict[str, dict[str, Any]] = {}
    participants: set[str] = set()
    utterances = dataset.get("utterances") if isinstance(dataset.get("utterances"), list) else []
    seen_utterance_ids: set[str] = set()
    seen_sample_ids: set[str] = set()

    for utterance_index, utterance in enumerate(utterances):
        prefix = f"utterances[{utterance_index}]"
        if not isinstance(utterance, dict):
            report["schemaErrors"].append(f"{prefix} must be an object")
            continue
        utterance_id = utterance.get("id")
        if not isinstance(utterance_id, str) or not utterance_id.strip():
            report["schemaErrors"].append(f"{prefix}.id is required")
        elif utterance_id in seen_utterance_ids:
            report["schemaErrors"].append(
                f"{prefix}.id duplicates an earlier utterance id: {utterance_id}"
            )
        else:
            seen_utterance_ids.add(utterance_id)
        participant = utterance.get("participantId") if isinstance(utterance.get("participantId"), str) else ""
        if not participant.strip():
            report["schemaErrors"].append(f"{prefix}.participantId is required")
        elif not _is_pseudonym(participant):
            report["schemaErrors"].append(
                f"{prefix}.participantId must be an ASCII pseudonymous identifier"
            )
        else:
            participants.add(participant)
        if not str(utterance.get("sessionId") or "").strip():
            report["schemaErrors"].append(f"{prefix}.sessionId is required")
        if utterance.get("language") != "uzsl":
            report["schemaErrors"].append(f"{prefix}.language must be uzsl")
        if utterance.get("purpose", "collection") != "collection":
            report["authorizationErrors"].append(f"{prefix} recording purpose does not allow training")
        if utterance.get("consentConfirmed") is not True:
            report["authorizationErrors"].append(f"{prefix}.consentConfirmed must be true")
        if utterance.get("boundaryMethod") != "human-marked":
            report["schemaErrors"].append(f"{prefix}.boundaryMethod must be human-marked")

        # Source resolution
        source = None
        source_id_value = utterance.get("sourceId")
        if isinstance(source_id_value, str) and source_id_value:
            source = next(
                (s for s in sources if isinstance(s, dict) and s.get("sourceId") == source_id_value),
                None,
            )
        else:
            source = next(
                (
                    s
                    for s in sources
                    if isinstance(s, dict) and s.get("verificationRef") == utterance.get("source")
                ),
                None,
            )
        resolved_source_id = ""
        if source is None:
            report["authorizationErrors"].append(
                f'{prefix} has no verified source provenance record for "{utterance.get("source") or ""}"'
            )
        else:
            resolved_source_id = str(source.get("sourceId") or "")
            if source.get("verified") is not True:
                report["authorizationErrors"].append(
                    f'{prefix} source "{resolved_source_id}" is unverified'
                )
            if source.get("synthetic") is True and not synthetic:
                report["authorizationErrors"].append(
                    f"{prefix} uses synthetic source in a non-synthetic dataset"
                )

        permission = None
        permission_errors: list[str] = []
        if resolved_source_id:
            permission_id = utterance.get("permissionId")
            if isinstance(permission_id, str) and permission_id:
                found = next(
                    (
                        p
                        for p in permissions
                        if isinstance(p, dict) and p.get("permissionId") == permission_id
                    ),
                    None,
                )
                if found is None:
                    permission_errors.append(
                        f'permissionId "{permission_id}" has no authorization record'
                    )
                else:
                    permission_errors.extend(_validate_permission(found, resolved_source_id))
                    permission = found
            else:
                for_source = [
                    p
                    for p in permissions
                    if isinstance(p, dict) and p.get("sourceId") == resolved_source_id
                ]
                if not for_source:
                    permission_errors.append(
                        f'No permission record exists for source "{resolved_source_id}"'
                    )
                else:
                    for candidate in for_source:
                        permission_errors.extend(_validate_permission(candidate, resolved_source_id))
                    permission = next(
                        (
                            p
                            for p in for_source
                            if p.get("status") == "active"
                            and p.get("verified") is True
                            and p.get("mlTrainingPermitted") is True
                        ),
                        None,
                    )
        report["authorizationErrors"].extend(f"{prefix}: {e}" for e in permission_errors)

        consent = None
        consent_errors: list[str] = []
        if participant:
            consent_id = utterance.get("consentRecordId")
            if isinstance(consent_id, str) and consent_id:
                matching = [
                    c
                    for c in consents
                    if isinstance(c, dict) and c.get("consentRecordId") == consent_id
                ]
            else:
                matching = [
                    c
                    for c in consents
                    if isinstance(c, dict) and c.get("participantPseudonym") == participant
                ]
            if not matching:
                consent_errors.append(
                    f'No consent record exists for participant "{participant}"'
                )
            for candidate in matching:
                if candidate.get("participantPseudonym") != participant:
                    consent_errors.append(
                        f'Consent record "{candidate.get("consentRecordId")}" belongs to a different participant pseudonym'
                    )
                status = candidate.get("status")
                if status == "revoked" or candidate.get("revokedAt"):
                    consent_errors.append(f'Consent for participant "{participant}" is revoked')
                elif status != "granted":
                    consent_errors.append(
                        f'Consent for participant "{participant}" is not granted (status={status})'
                    )
                if candidate.get("verified") is not True:
                    consent_errors.append(f'Consent for participant "{participant}" is unverified')
                scope = candidate.get("scope")
                if scope != "landmark_training":
                    consent_errors.append(
                        f'Consent for participant "{participant}" has unsupported scope'
                    )
            consent = next(
                (
                    c
                    for c in matching
                    if c.get("status") == "granted"
                    and c.get("verified") is True
                    and c.get("scope") == "landmark_training" and not c.get("revokedAt")
                ),
                None,
            )
        report["authorizationErrors"].extend(f"{prefix}: {e}" for e in consent_errors)

        if (
            resolved_source_id
            and permission is not None
            and source is not None
            and source.get("verified") is True
            and consent is not None
        ):
            if resolved_source_id not in used_sources:
                license_id = permission.get("licenseId")
                used_sources[resolved_source_id] = {
                    "sourceId": resolved_source_id,
                    "sourceType": source.get("sourceType"),
                    "verified": True,
                    "permissionId": permission.get("permissionId"),
                    "authorizationBasis": permission.get("basis"),
                    "permissionStatus": "active",
                    "licenseId": license_id if isinstance(license_id, str) and license_id.strip() else None,
                    "licenseVerified": permission.get("licenseVerified") is True
                    if permission.get("basis") == "verified_license"
                    else False,
                }
            consent_record_id = consent.get("consentRecordId")
            if consent_record_id not in used_consents:
                used_consents[consent_record_id] = {
                    "consentRecordId": consent_record_id,
                    "participantPseudonym": consent.get("participantPseudonym"),
                    "status": "granted",
                    "verified": True,
                }

        frames = utterance.get("frames") if isinstance(utterance.get("frames"), list) else []
        if len(frames) < 2:
            report["schemaErrors"].append(f"{prefix} must contain at least two frames")
            continue
        if utterance.get("nominalSampleRateHz") != 10:
            report["schemaErrors"].append(f"{prefix} must declare 10 FPS")
        if len(frames) > 300:
            report["schemaErrors"].append(f"{prefix} exceeds 300 frames")
        last_timestamp = -math.inf
        all_frames_structurally_valid = True
        for frame_index, frame in enumerate(frames):
            f_prefix = f"{prefix}.frames[{frame_index}]"
            if not isinstance(frame, dict):
                report["schemaErrors"].append(f"{f_prefix} must be an object")
                all_frames_structurally_valid = False
                continue
            timestamp = frame.get("timestampMs")
            if not _is_finite_number(timestamp):
                report["finiteNumberErrors"].append(f"{f_prefix}.timestampMs must be finite")
                all_frames_structurally_valid = False
            else:
                timestamp_value = float(timestamp)
                if timestamp_value < 0:
                    report["schemaErrors"].append(f"{f_prefix}.timestampMs must be non-negative")
                if timestamp_value <= last_timestamp:
                    report["schemaErrors"].append(
                        f"{f_prefix}.timestampMs must be strictly increasing"
                    )
                if timestamp_value - last_timestamp < 100:
                    report["schemaErrors"].append(f"{f_prefix} exceeds 10 FPS")
                last_timestamp = timestamp_value
            hand_count = frame.get("handCount")
            if not _is_int(hand_count) or not 0 <= hand_count <= 2:
                report["frameChannelErrors"].append(
                    f"{f_prefix}.handCount must be an integer from 0 to 2"
                )
                all_frames_structurally_valid = False
            landmarks = frame.get("landmarks")
            if not isinstance(landmarks, list) or len(landmarks) != RAW_LANDMARK_VECTOR_SIZE:
                report["frameChannelErrors"].append(
                    f"{f_prefix}.landmarks must contain {RAW_LANDMARK_VECTOR_SIZE} values"
                )
                all_frames_structurally_valid = False
            elif not all(_is_finite_number(v) for v in landmarks):
                report["finiteNumberErrors"].append(
                    f"{f_prefix}.landmarks must contain finite numbers only"
                )
                all_frames_structurally_valid = False
            elif hand_slot_count(landmarks) != hand_count:
                report["frameChannelErrors"].append(f"{f_prefix} handCount conflicts with hand landmarks")
                all_frames_structurally_valid = False

        segments = utterance.get("segments") if isinstance(utterance.get("segments"), list) else []
        if not segments:
            report["schemaErrors"].append(f"{prefix} must contain at least one annotated segment")
            continue
        next_start = 0
        for segment_index, segment in enumerate(segments):
            s_prefix = f"{prefix}.segments[{segment_index}]"
            if not isinstance(segment, dict):
                report["schemaErrors"].append(f"{s_prefix} must be an object")
                continue
            kind = segment.get("kind")
            if kind not in ("sign", "transition", "non-sign"):
                report["schemaErrors"].append(
                    f"{s_prefix}.kind must be sign, transition, or non-sign"
                )
            gloss = segment.get("gloss")
            if kind == "sign" and not (isinstance(gloss, str) and gloss.strip()):
                report["schemaErrors"].append(f"{s_prefix}.gloss is required for signs")
            if kind != "sign" and isinstance(gloss, str) and gloss.strip():
                report["schemaErrors"].append(
                    f"{s_prefix}.gloss must be empty for non-sign segments"
                )
            start_frame = segment.get("startFrame")
            end_frame = segment.get("endFrame")
            if (
                not _is_int(start_frame)
                or start_frame != next_start
                or not _is_int(end_frame)
                or end_frame <= start_frame
                or end_frame > len(frames)
            ):
                report["schemaErrors"].append(
                    f"{s_prefix} must form a valid contiguous frame range"
                )
                continue
            next_start = end_frame
            if kind != "sign":
                continue

            class_entry = class_by_id.get(gloss)
            if class_entry is None:
                report["identityErrors"].append(
                    f'{s_prefix}.gloss "{gloss}" is absent from the identity class manifest'
                )
            segment_frames = frames[start_frame:end_frame]
            hand_visible_frames = sum(
                1
                for frame in segment_frames
                if isinstance(frame, dict)
                and _is_int(frame.get("handCount"))
                and frame.get("handCount") > 0
            )
            usable_frames = sum(1 for frame in segment_frames if _frame_structurally_valid(frame))
            usable_with_hands = sum(
                1
                for frame in segment_frames
                if _frame_structurally_valid(frame) and frame.get("handCount", 0) > 0
            )
            if not has_sampled_face_reference(segment_frames):
                report["minimumUsableFrameErrors"].append(f"{s_prefix} missing face landmark 17 reference")
            if len(segment_frames) < MIN_SIGN_FRAMES:
                report["minimumUsableFrameErrors"].append(
                    f"{s_prefix} sign needs at least {MIN_SIGN_FRAMES} frames (got {len(segment_frames)})"
                )
            if usable_with_hands < MIN_SIGN_FRAMES:
                report["minimumUsableFrameErrors"].append(
                    f"{s_prefix} sign needs at least {MIN_SIGN_FRAMES} usable frames with hands visible "
                    f"(got {usable_with_hands})"
                )
            if segment_frames and hand_visible_frames / len(segment_frames) < MIN_HAND_VISIBILITY_RATIO:
                report["handVisibilityErrors"].append(
                    f"{s_prefix} hands must be visible in at least 75% of sign frames "
                    f"(got {hand_visible_frames}/{len(segment_frames)})"
                )

            sample_id = sample_id_for(
                dataset_id,
                utterance_id if isinstance(utterance_id, str) else "",
                segment_index,
                gloss,
            )
            if sample_id in seen_sample_ids:
                report["identityErrors"].append(f"Duplicate deterministic sampleId: {sample_id}")
            seen_sample_ids.add(sample_id)
            content_hash = ""
            if all_frames_structurally_valid and usable_frames == len(segment_frames):
                content_hash = compute_sample_content_hash(gloss, segment_frames)
            sample_records.append(
                {
                    "sampleId": sample_id,
                    "utteranceId": utterance_id if isinstance(utterance_id, str) else "",
                    "sessionId": utterance.get("sessionId") or "",
                    "segmentIndex": segment_index,
                    "participantPseudonym": participant,
                    "classId": gloss,
                    "signDefinitionId": class_entry.get("signDefinitionId") if class_entry else "",
                    "recognitionClassId": class_entry.get("recognitionClassId") if class_entry else "",
                    "outputIndex": class_entry.get("outputIndex") if class_entry else -1,
                    "frameCount": len(segment_frames),
                    "handVisibleFrameCount": hand_visible_frames,
                    "usableFrameCount": usable_frames,
                    "contentHash": content_hash,
                    "split": None,
                    "sourceId": resolved_source_id,
                    "permissionId": permission.get("permissionId") if permission else "",
                    "consentRecordId": consent.get("consentRecordId") if consent else "",
                }
            )
        if next_start != len(frames):
            report["schemaErrors"].append(f"{prefix} segments must cover every frame")

    by_hash: dict[str, list[dict[str, Any]]] = {}
    for record in sample_records:
        if not record["contentHash"]:
            continue
        by_hash.setdefault(record["contentHash"], []).append(record)
    duplicate_groups: list[dict[str, Any]] = []
    for content_hash in sorted(by_hash):
        group = by_hash[content_hash]
        if len(group) < 2:
            continue
        sorted_group = sorted(group, key=lambda r: r["sampleId"])
        duplicate_groups.append(
            {
                "contentHash": content_hash,
                "sampleIds": [r["sampleId"] for r in sorted_group],
                "utteranceIds": sorted({r["utteranceId"] for r in sorted_group}),
                "occurrences": [
                    {
                        "sampleId": r["sampleId"],
                        "utteranceId": r["utteranceId"],
                        "segmentIndex": r["segmentIndex"],
                        "participantPseudonym": r["participantPseudonym"],
                    }
                    for r in sorted_group
                ],
            }
        )
        report["duplicateErrors"].append(
            f"Duplicate sample content hash {content_hash[:12]} appears {len(group)} times: "
            + ", ".join(r["sampleId"] for r in sorted_group)
        )
    report["duplicateGroups"] = duplicate_groups

    participant_list = sorted(participants)
    report["participantCount"] = len(participant_list)
    split_result = compute_participant_split(participant_list, split_policy, prior_assignments=prior_assignments)
    if not split_result["ok"]:
        report["splitErrors"].extend(split_result["errors"])
    else:
        for record in sample_records:
            split = split_result["assignments"].get(record["participantPseudonym"])
            if not split:
                report["splitErrors"].append(
                    f'Sample {record["sampleId"]} participant "{record["participantPseudonym"]}" has no split assignment'
                )
            else:
                record["split"] = split
        split_by_participant: dict[str, str] = {}
        for record in sample_records:
            if not record["split"]:
                continue
            previous = split_by_participant.get(record["participantPseudonym"])
            if previous and previous != record["split"]:
                report["splitErrors"].append(
                    f'Participant leakage: "{record["participantPseudonym"]}" appears in {previous} and {record["split"]}'
                )
            split_by_participant[record["participantPseudonym"]] = record["split"]

    if not sample_records:
        report["schemaErrors"].append("Dataset contains no labelled sign segments")

    report["sampleRecords"] = sample_records
    report["usableSampleCount"] = len(sample_records)
    report["errors"] = [
        *report["schemaErrors"],
        *report["finiteNumberErrors"],
        *report["frameChannelErrors"],
        *report["handVisibilityErrors"],
        *report["minimumUsableFrameErrors"],
        *report["identityErrors"],
        *report["authorizationErrors"],
        *report["duplicateErrors"],
        *report["splitErrors"],
    ]
    report["valid"] = len(report["errors"]) == 0
    report["trainingEligible"] = report["valid"] and not report["synthetic"] and bool(sample_records)

    if not report["valid"] or not split_result["ok"]:
        return {"ok": False, "errors": report["errors"], "report": report}

    sorted_records = sorted(sample_records, key=lambda r: r["sampleId"])
    samples = [
        {
            "sampleId": r["sampleId"],
            "utteranceId": r["utteranceId"],
            "sessionId": r["sessionId"],
            "participantPseudonym": r["participantPseudonym"],
            "classId": r["classId"],
            "signDefinitionId": r["signDefinitionId"],
            "recognitionClassId": r["recognitionClassId"],
            "outputIndex": r["outputIndex"],
            "frameCount": r["frameCount"],
            "split": r["split"],
            "sourceId": r["sourceId"],
            "permissionId": r["permissionId"],
            "consentRecordId": r["consentRecordId"],
        }
        for r in sorted_records
    ]
    class_distribution: dict[str, int] = {}
    for r in sorted_records:
        class_distribution[r["classId"]] = class_distribution.get(r["classId"], 0) + 1
    ordered_class_distribution = {k: class_distribution[k] for k in sorted(class_distribution)}
    split_assignments = {r["sampleId"]: r["split"] for r in sorted_records}
    participant_split_assignments = {
        p: split_result["assignments"][p]
        for p in participant_list
        if p in split_result["assignments"]
    }
    sample_counts_by_split = {"train": 0, "validation": 0, "test": 0}
    for r in sorted_records:
        if r["split"] in sample_counts_by_split:
            sample_counts_by_split[r["split"]] += 1
    sample_content_sha256 = {r["sampleId"]: r["contentHash"] for r in sorted_records}
    sorted_sources = [used_sources[k] for k in sorted(used_sources)]
    sorted_consents = [used_consents[k] for k in sorted(used_consents)]

    manifest_body = {
        "schema": "signal.uzsl.dataset-integrity-manifest",
        "schemaVersion": 1,
        "datasetId": dataset_id,
        "datasetVersion": dataset_version,
        "synthetic": synthetic,
        "trainingEligible": report["trainingEligible"],
        "classManifest": class_manifest,
        "samples": samples,
        "authorizedSampleIds": [s["sampleId"] for s in samples],
        "sampleCount": len(samples),
        "participantCount": len(participant_list),
        "classDistribution": ordered_class_distribution,
        "sources": sorted_sources,
        "consents": sorted_consents,
        "splitAssignments": split_assignments,
        "participantSplitAssignments": participant_split_assignments,
        "splits": {
            "strategy": "participant_separated",
            "seed": split_policy.get("seed"),
            "ratiosBasisPoints": split_result["ratiosBasisPoints"],
            "counts": split_result["counts"],
            "participantsBySplit": split_result["participantsBySplit"],
            "sampleCountsBySplit": sample_counts_by_split,
        },
        "preprocessing": preprocessing,
        "contentHashes": {
            "datasetSha256": compute_dataset_content_hash(dataset),
            "classManifestSha256": canonical_json_hash(class_manifest),
            "sampleContentSha256": sample_content_sha256,
            "samplesSha256": canonical_json_hash(
                [[r["sampleId"], r["contentHash"]] for r in sorted_records]
            ),
        },
    }
    manifest = dict(manifest_body)
    manifest["manifestSha256"] = canonical_json_hash(manifest_body)
    return {"ok": True, "errors": [], "report": report, "manifest": manifest}


def verify_dataset_integrity_manifest(value: Any) -> list[str]:
    """Mirror of verifyDatasetIntegrityManifest in TypeScript."""
    errors: list[str] = []
    if not isinstance(value, dict):
        return ["Dataset integrity manifest must be an object"]
    manifest = value
    if (
        manifest.get("schema") != "signal.uzsl.dataset-integrity-manifest"
        or manifest.get("schemaVersion") != 1
    ):
        errors.append("Unsupported dataset integrity manifest schema/version")
    if not str(manifest.get("datasetId") or "").strip() or not str(manifest.get("datasetVersion") or "").strip():
        errors.append("datasetId and datasetVersion are required")
    if not isinstance(manifest.get("synthetic"), bool):
        errors.append("synthetic must be a boolean")
    if not isinstance(manifest.get("trainingEligible"), bool):
        errors.append("trainingEligible must be a boolean")
    if manifest.get("synthetic") is True and manifest.get("trainingEligible") is True:
        errors.append("Synthetic datasets are never training eligible")
    manifest_sha = str(manifest.get("manifestSha256") or "")
    if len(manifest_sha) != 64 or any(c not in "0123456789abcdefABCDEF" for c in manifest_sha):
        errors.append("manifestSha256 must be a 64-character hex digest")
    else:
        body = {k: v for k, v in manifest.items() if k != "manifestSha256"}
        if canonical_json_hash(body) != manifest_sha:
            errors.append("manifestSha256 does not match the canonical manifest content")
    errors.extend(validate_identity_class_manifest(manifest.get("classManifest")))

    samples = manifest.get("samples")
    if not isinstance(samples, list):
        errors.append("samples must be an array")
        return errors
    authorized_ids = manifest.get("authorizedSampleIds")
    if not isinstance(authorized_ids, list):
        errors.append("authorizedSampleIds must be an array")
    elif len(authorized_ids) != len(samples):
        errors.append("authorizedSampleIds length must equal samples length")
    if manifest.get("sampleCount") != len(samples):
        errors.append("sampleCount must equal samples length")
    participant_count = manifest.get("participantCount")
    if not _is_int(participant_count) or participant_count < 3:
        errors.append("participantCount must be an integer >= 3")

    class_manifest = manifest.get("classManifest")
    class_by_id: dict[str, dict[str, Any]] = {}
    if isinstance(class_manifest, dict) and isinstance(class_manifest.get("classes"), list):
        for entry in class_manifest["classes"]:
            if isinstance(entry, dict):
                class_by_id[entry.get("classId")] = entry

    seen_sample_ids: set[str] = set()
    split_by_participant: dict[str, str] = {}
    split_counts = {"train": 0, "validation": 0, "test": 0}
    sample_id_re_ok = lambda s: isinstance(s, str) and s.startswith("uzsl:sample:") and len(s) == len("uzsl:sample:") + 16 and all(c in "0123456789abcdef" for c in s[12:])
    for index, sample in enumerate(samples):
        prefix = f"samples[{index}]"
        if not isinstance(sample, dict):
            errors.append(f"{prefix} must be an object")
            continue
        sample_id = sample.get("sampleId")
        if not sample_id_re_ok(sample_id):
            errors.append(f"{prefix}.sampleId is invalid")
        if sample_id in seen_sample_ids:
            errors.append(f"Duplicate sampleId: {sample_id}")
        seen_sample_ids.add(sample_id)
        if not _is_pseudonym(sample.get("participantPseudonym")):
            errors.append(f"{prefix}.participantPseudonym is invalid")
        split = sample.get("split")
        if split not in SPLIT_NAMES:
            errors.append(f"{prefix}.split is invalid")
        else:
            split_counts[split] += 1
            previous = split_by_participant.get(sample.get("participantPseudonym"))
            if previous and previous != split:
                errors.append(
                    f'Participant leakage: "{sample.get("participantPseudonym")}" appears in {previous} and {split}'
                )
            split_by_participant[sample.get("participantPseudonym")] = split
        class_entry = class_by_id.get(sample.get("classId"))
        if class_entry is None:
            errors.append(
                f'{prefix}.classId "{sample.get("classId")}" is absent from classManifest'
            )
        else:
            if sample.get("outputIndex") != class_entry.get("outputIndex"):
                errors.append(f"{prefix}.outputIndex does not match classManifest")
            if sample.get("signDefinitionId") != class_entry.get("signDefinitionId"):
                errors.append(f"{prefix}.signDefinitionId does not match classManifest")
            if sample.get("recognitionClassId") != class_entry.get("recognitionClassId"):
                errors.append(f"{prefix}.recognitionClassId does not match classManifest")
        if (
            not str(sample.get("sourceId") or "").strip()
            or not str(sample.get("permissionId") or "").strip()
            or not str(sample.get("consentRecordId") or "").strip()
        ):
            errors.append(f"{prefix} requires sourceId, permissionId, and consentRecordId")
        split_assignments = manifest.get("splitAssignments")
        if isinstance(split_assignments, dict) and split_assignments.get(sample_id) != split:
            errors.append(f"{prefix}.split disagrees with splitAssignments")

    if not isinstance(manifest.get("splitAssignments"), dict) or set(manifest["splitAssignments"]) != seen_sample_ids:
        errors.append("splitAssignments must contain exactly the listed samples")
    if isinstance(authorized_ids, list):
        if len(set(authorized_ids)) != len(authorized_ids):
            errors.append("authorizedSampleIds contains duplicates")
        for sample_id in authorized_ids:
            if sample_id not in seen_sample_ids:
                errors.append(f"authorizedSampleIds references unknown sample {sample_id}")

    splits = manifest.get("splits")
    if not isinstance(splits, dict):
        errors.append("splits is required")
    else:
        if splits.get("strategy") != "participant_separated":
            errors.append("splits.strategy must be participant_separated")
        if "splitPlan" in manifest:
            plan = manifest["splitPlan"]
            previous = plan.get("previousIntegritySha256") if isinstance(plan, dict) else None
            if (not isinstance(plan, dict) or set(plan) != {"seed", "assignmentsSha256", "previousIntegritySha256"}
                    or not _is_int(plan["seed"]) or not 0 <= plan["seed"] < 2**32
                    or not _is_int(splits.get("seed")) or plan["seed"] != splits["seed"]
                    or plan["assignmentsSha256"] != canonical_json_hash(manifest.get("participantSplitAssignments"))
                    or not isinstance(previous, list)
                    or any(not isinstance(v, str) or len(v) != 64 or any(c not in "0123456789abcdef" for c in v)
                           for v in previous)
                    or len(set(previous)) != len(previous)):
                errors.append("Invalid splitPlan or mismatch with participant assignments")
        bp = splits.get("ratiosBasisPoints")
        if (
            not isinstance(bp, dict)
            or any(not _is_int(bp.get(name)) for name in SPLIT_NAMES)
            or bp.get("train", 0) + bp.get("validation", 0) + bp.get("test", 0) != 10000
            or bp.get("train", 0) <= 0
            or bp.get("validation", 0) <= 0
            or bp.get("test", 0) <= 0
        ):
            errors.append("splits.ratiosBasisPoints must be positive and sum to 10000")
        counts_by_split = splits.get("sampleCountsBySplit")
        if (
            not isinstance(counts_by_split, dict)
            or counts_by_split.get("train") != split_counts["train"]
            or counts_by_split.get("validation") != split_counts["validation"]
            or counts_by_split.get("test") != split_counts["test"]
        ):
            errors.append("splits.sampleCountsBySplit does not match sample split assignments")
        listed: set[str] = set()
        assignments = manifest.get("participantSplitAssignments")
        participants_by_split = splits.get("participantsBySplit")
        if not isinstance(participants_by_split, dict):
            participants_by_split = {}
        counts = splits.get("counts") if isinstance(splits.get("counts"), dict) else {}
        for split in SPLIT_NAMES:
            people = participants_by_split.get(split)
            if not isinstance(people, list) or not people:
                errors.append(f"splits.participantsBySplit.{split} must be non-empty")
                continue
            if counts.get(split) != len(people):
                errors.append(f"splits.counts.{split} does not match participantsBySplit.{split}")
            for person in people:
                if not _is_pseudonym(person):
                    errors.append("Invalid pseudonym in participantsBySplit")
                    continue
                if not isinstance(assignments, dict) or assignments.get(person) != split:
                    errors.append("participantSplitAssignments disagrees with participantsBySplit")
                if person in listed:
                    errors.append(f'Participant "{person}" is listed in more than one split')
                listed.add(person)
                expected = split_by_participant.get(person)
                if expected and expected != split:
                    errors.append(
                        f'Participant "{person}" is listed in {split} but samples are in {expected}'
                    )
        if len(listed) != participant_count or not isinstance(assignments, dict) or set(assignments) != listed:
            errors.append("participantSplitAssignments must contain exactly the listed participants")
        for person in split_by_participant:
            if person not in listed:
                errors.append(f'Participant "{person}" is missing from splits.participantsBySplit')

    hashes = manifest.get("contentHashes")
    if not isinstance(hashes, dict):
        errors.append("contentHashes is required")
    else:
        # Offline intake adds both maps together. Earlier manifests and browser
        # fixtures have neither. Every listed sign must have its own digest.
        if any(field in hashes for field in INPUT_HASH_FIELDS):
            for field in INPUT_HASH_FIELDS:
                index = hashes.get(field)
                if (not isinstance(index, dict) or set(index) != seen_sample_ids
                        or any(not isinstance(d, str) or len(d) != 64
                               or any(c not in "0123456789abcdef" for c in d) for d in index.values())
                        or len(set(index.values())) != len(index)):
                    errors.append(f"contentHashes.{field} requires a unique digest for every sample")
        for field in ("datasetSha256", "classManifestSha256"):
            digest = str(hashes.get(field) or "")
            if len(digest) != 64 or any(c not in "0123456789abcdefABCDEF" for c in digest):
                errors.append(f"contentHashes.{field} must be a 64-character hex digest")
        if isinstance(class_manifest, dict) and isinstance(hashes.get("classManifestSha256"), str):
            if len(hashes["classManifestSha256"]) == 64 and canonical_json_hash(class_manifest) != hashes["classManifestSha256"]:
                errors.append("contentHashes.classManifestSha256 does not match classManifest")
        sample_hashes = hashes.get("sampleContentSha256")
        if not isinstance(sample_hashes, dict):
            errors.append("contentHashes.sampleContentSha256 must be an object")
        else:
            for sample in samples:
                if not isinstance(sample, dict):
                    continue
                digest = sample_hashes.get(sample.get("sampleId"))
                if not isinstance(digest, str) or len(digest) != 64 or any(
                    c not in "0123456789abcdefABCDEF" for c in digest
                ):
                    errors.append(
                        f'Missing or invalid content hash for sample {sample.get("sampleId")}'
                    )
            entries = sorted(sample_hashes.items())
            recomputed = canonical_json_hash([[k, v] for k, v in entries])
            if hashes.get("samplesSha256") != recomputed:
                errors.append("contentHashes.samplesSha256 does not match sampleContentSha256")

    preprocessing = manifest.get("preprocessing")
    if not isinstance(preprocessing, dict):
        errors.append("preprocessing is required")
    elif (
        preprocessing.get("rawVectorSize") != 1662
        or preprocessing.get("sequenceFrames") != 32
        or preprocessing.get("featureChannels") != 708
    ):
        errors.append("preprocessing must preserve the 1662 -> 32x708 contract")

    if manifest.get("trainingEligible") is True:
        sources = manifest.get("sources")
        if not isinstance(sources, list) or not sources:
            errors.append("trainingEligible manifest requires at least one verified source")
        else:
            for source in sources:
                if (
                    not isinstance(source, dict)
                    or source.get("verified") is not True
                    or source.get("permissionStatus") != "active"
                    or not str(source.get("permissionId") or "").strip()
                ):
                    errors.append(
                        f'Source "{source.get("sourceId") if isinstance(source, dict) else source}" is not active and verified'
                    )
                if isinstance(source, dict) and source.get("authorizationBasis") == "verified_license":
                    if source.get("licenseVerified") is not True:
                        errors.append(f'Source "{source.get("sourceId")}" license is not verified')
                    if not str(source.get("licenseId") or "").strip():
                        errors.append(f'Source "{source.get("sourceId")}" requires a licenseId')
        consents = manifest.get("consents")
        if not isinstance(consents, list) or not consents:
            errors.append("trainingEligible manifest requires at least one verified consent record")
        else:
            for consent in consents:
                if (
                    not isinstance(consent, dict)
                    or consent.get("status") != "granted"
                    or consent.get("verified") is not True
                ):
                    errors.append(
                        f'Consent "{consent.get("consentRecordId") if isinstance(consent, dict) else consent}" is not granted and verified'
                    )

    return errors
