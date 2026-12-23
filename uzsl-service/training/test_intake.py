"""Synthetic data only. These tests must never train weights or authorize a real dataset."""
import copy
import json
from pathlib import Path
from unittest.mock import patch

import pytest
import torch

from . import train, validate_dataset
from .data import load_json, validate_inputs, split_by_participant
from .dataset_integrity import compute_participant_split, build_dataset_integrity, verify_dataset_integrity_manifest
from .evidence import digest, rejection_report, seal_bundle, verify_candidate
from .intake import (AuthorizedInputs, authorize, check_review, coverage,
                     identity_for, read_exports, review_template, save_private)
from .test_data import make_dataset, make_manifest
from .test_dataset_integrity import make_input


def baseline():
    return load_json(Path(__file__).with_name("baseline_manifest.v1.json"))


def write(path, obj):
    path.write_text(json.dumps(obj, allow_nan=False))
    return path


def test_capture_boundaries_and_recording_provenance():
    for change, expected in (
        ({"sessionId": "person@example.net"}, "sessionId"),
        ({"participantId": "  abc"}, "participantId"),
        ({"nominalSampleRateHz": 30}, "10"),
        ({"consentConfirmed": 1}, "consent"),
        ({"synthetic": True}, "synthetic"),
    ):
        data = make_dataset()
        data["utterances"][0].update(change)
        assert expected in " ".join(validate_inputs(data, make_manifest()))
    data = make_dataset()
    row = data["utterances"][0]
    row["frames"][1]["timestampMs"] = 99
    row["frames"][2]["handCount"] = 0
    row["frames"][3]["landmarks"][1] = True
    row["frames"][4]["landmarks"][1] = "1"
    row["frames"][5]["landmarks"][1] = 1e100
    errors = " ".join(validate_inputs(data, make_manifest()))
    assert "10 FPS" in errors and "conflicts" in errors
    assert errors.count("finite float32") == 3
    row["frames"] *= 31
    assert "300 frames" in " ".join(validate_inputs(data, make_manifest()))


def test_reject_bad_review_metadata_and_shortcut_manifest():
    for update in ({"id": "different"}, {"reviewedBy": None}, {"reviewedBy": False},
                   {"outputIndex": True}, {"gloss": ["x"]}, {"reviewStatus": "pending"}):
        classes = baseline()
        classes["classes"][0].update(update)
        with pytest.raises(ValueError):
            identity_for(classes)
    with pytest.raises(ValueError, match="first 50"):
        identity_for(make_manifest())


def test_multiple_exports_and_duplicate_detection(tmp_path):
    data = make_dataset()
    for index, row in enumerate(data["utterances"]):
        write(tmp_path / f"{index}.json", {**data, "utterances": [row]})
    merged = read_exports(tmp_path, baseline())
    assert len(merged["utterances"]) == 3
    result = coverage(merged, baseline(), 1729)
    assert result["coverageOnly"] is True
    assert result["classes"]["bahor"]["samplesMissing"] == 12
    assert result["classes"]["bahor"]["missingSplits"] == []
    assert result["classes"]["birga"]["participantsMissing"] == 3
    duplicate = copy.deepcopy(data["utterances"][0])
    duplicate["id"] = "other"
    duplicate["participantId"] = "other"
    duplicate["segments"][0]["gloss"] = "birga"
    for frame in duplicate["frames"]:
        frame["timestampMs"] += 900
    write(tmp_path / "dup.json", {**data, "utterances": [duplicate]})
    with pytest.raises(ValueError, match="Duplicate sign coordinates"):
        read_exports(tmp_path, baseline())


def test_enforce_per_export_not_whole_corpus_limit(tmp_path):
    data = make_dataset()
    for item in data["utterances"]:
        item["frames"] = [{**item["frames"][1], "timestampMs": i*100} for i in range(201)]
        item["segments"][0]["endFrame"] = 201
    with pytest.raises(ValueError, match="600"):
        read_exports(write(tmp_path / "all.json", data), baseline())
    (tmp_path / "all.json").unlink()
    for index, row in enumerate(data["utterances"]):
        write(tmp_path / f"{index}.json", {**data, "utterances": [row]})
    assert sum(len(u["frames"]) for u in read_exports(tmp_path, baseline())["utterances"]) == 603


def test_review_template_is_unapproved_and_bound_to_exact_content(tmp_path):
    classes = baseline()
    data = make_dataset()
    template = review_template(data, classes)
    assert template["status"] == "pending" and not template["permissions"][0]["mlTrainingPermitted"]
    assert all(not row["verified"] for row in template["consents"])
    with pytest.raises(ValueError, match="explicitly approve"):
        authorize(data, classes, template, 1729)
    save_private(tmp_path / "review.json", template)
    with pytest.raises(FileExistsError):
        save_private(tmp_path / "review.json", template)
    data["utterances"][0]["frames"][0]["landmarks"][0] += 1e-9
    assert template["recordingsSha256"] != review_template(data, classes)["recordingsSha256"]
    classes["classes"][0]["gloss"] = "different"
    assert template["classesSha256"] != review_template(data, classes)["classesSha256"]


def test_review_record_guards_do_not_trust_flags_alone():
    template = review_template(make_dataset(), baseline())
    # Isolated schema validation fixture. These fictional records never enter training.
    review = copy.deepcopy(template)
    review.update(status="approved_for_training", datasetId="test-only", datasetVersion="test-1", reviewedBy="test")
    review["sources"][0].update(verified=True, verificationRef="test-ref")
    review["permissions"][0].update(permissionId="test-right", status="active", verified=True, mlTrainingPermitted=True)
    for i, consent in enumerate(review["consents"]):
        consent.update(status="granted", verified=True, scope="landmark_training", consentRecordId=f"test-{i}")
    check_review(review, template)
    for key, update in (
        ("consents", {"scope": None}), ("consents", {"revokedAt": "2026-01-01"}),
        ("consents", {"status": "revoked"}), ("consents", {"participantPseudonym": "unmatched"}),
        ("consents", {"consentRecordId": "test-1"}), ("permissions", {"basis": "verified_license"}),
        ("permissions", {"status": "pending"}), ("permissions", {"mlTrainingPermitted": False}),
        ("sources", {"synthetic": True}), ("sources", {"verificationRef": ""}),
    ):
        mutated = copy.deepcopy(review)
        mutated[key][0].update(update)
        with pytest.raises(ValueError):
            check_review(mutated, template)
    with pytest.raises(ValueError, match="coverage"):
        authorize(make_dataset(), baseline(), review, 1729)
    with pytest.raises(ValueError, match="changed"):
        check_review(dict(review, recordingsSha256="0"*64), template)


def test_same_split_for_integrity_training_and_evaluation():
    rows = [{"participantId": f"test-{i}"} for i in range(10)] * 2
    split, participants = split_by_participant(rows, 1729)
    expected = compute_participant_split([f"test-{i}" for i in range(10)])
    assert participants == expected["participantsBySplit"]
    assert all(expected["assignments"][u["participantId"]] == name for name, group in split.items() for u in group)


def test_withheld_classes_are_never_seen_during_fit_or_model_selection():
    classes = baseline()
    classes["classes"].append(dict(id="held_out", gloss="test only", description="fixture",
                                   reviewedBy="test", reviewStatus="approved", evaluationOnly=True))
    identity_for(classes)
    records = [{"segments": [{"kind": "sign", "gloss": "bahor"}, {"kind": "sign", "gloss": "held_out"}]}]
    prepared = AuthorizedInputs(classes, {}, dict(train=records, validation=records, test=records))
    assert len(prepared.model_classes["classes"]) == 50
    for name in prepared.split:
        assert [s["gloss"] for u in prepared.examples_for(name) for s in u["segments"]] == ["bahor"]
    with pytest.raises(ValueError):
        list(prepared.examples_for("train", unknown=True))
    assert next(prepared.examples_for("test", unknown=True))["segments"][0]["gloss"] == "held_out"
    classes["classes"][0]["evaluationOnly"] = True
    with pytest.raises(ValueError):
        identity_for(classes)


def test_uncalibrated_unknown_measurement_does_not_invent_evidence():
    known = torch.tensor([[3., 0.], [1., 1.]])
    assert rejection_report(known)["unknownRejectionRate"] is None
    measured = rejection_report(known, torch.zeros(3, 2))
    assert measured["unknownRejectionRate"] == 1 and measured["knownRejectionRate"] == .5
    assert not measured["productionConnected"] and not measured["calibrated"]
    with pytest.raises(ValueError):
        rejection_report(torch.full((2, 3), float("nan")))


def test_manifest_and_review_required_before_execution(tmp_path, monkeypatch):
    data = write(tmp_path / "data.json", make_dataset())
    classes = write(tmp_path / "classes.json", baseline())
    evidence = write(tmp_path / "unrelated.json", build_dataset_integrity(make_input())["manifest"])
    assert not verify_dataset_integrity_manifest(load_json(evidence))
    monkeypatch.setattr("sys.argv", ["validate", str(data), str(classes), "--integrity-manifest", str(evidence)])
    with pytest.raises(SystemExit):
        validate_dataset.main()
    review = tmp_path / "review.json"
    monkeypatch.setattr("sys.argv", ["validate", str(data), str(classes), "--review-template", str(review)])
    validate_dataset.main()
    command = ["train", str(data), str(classes), str(tmp_path / "experiments")]
    with patch.object(train, "SignLanguageModel") as model:
        monkeypatch.setattr("sys.argv", command)
        with pytest.raises(SystemExit):
            train.main()
        monkeypatch.setattr("sys.argv", command + ["--integrity-manifest", str(evidence), "--authorization", str(review)])
        with pytest.raises(SystemExit, match="Blocked"):
            train.main()
        model.assert_not_called()
    assert not (tmp_path / "experiments").exists()


def test_comparison_refuses_changed_bundle(tmp_path):
    prepared = AuthorizedInputs(baseline(), build_dataset_integrity(make_input())["manifest"], {})
    checkpoint = tmp_path / "best_model.pth"
    checkpoint.write_bytes(b"synthetic test bytes only, not model weights")
    for f in ("metrics.json", "training_history.json", "confusion_matrix.csv", "backend_compatibility.json"):
        (tmp_path / f).write_text("synthetic placeholder for file-integrity test")
    write(tmp_path / "config.json", {"checkpointSHA256": digest(checkpoint),
          "labels": [x["id"] for x in prepared.model_classes["classes"]], "participantSplit": prepared.participants,
          "integrityManifestSha256": prepared.integrity["manifestSha256"]})
    write(tmp_path / "classes.json", prepared.model_classes)
    write(tmp_path / "integrity.json", prepared.integrity)
    seal_bundle(tmp_path, 50)
    verify_candidate(checkpoint, prepared)
    (tmp_path / "metrics.json").write_text("altered")
    with pytest.raises(ValueError, match="does not match"):
        verify_candidate(checkpoint, prepared)


def test_in_memory_review_must_also_validate_consent_and_duplicates():
    for reason in ("consent", "Duplicate sign coordinates", "synthetic"):
        data = make_dataset()
        if reason == "consent":
            data["utterances"][0]["consentConfirmed"] = False
        elif reason == "synthetic":
            data["synthetic"] = True
        else:
            data["utterances"][0]["frames"] = data["utterances"][1]["frames"]
        with pytest.raises(ValueError, match=reason):
            authorize(data, baseline(), {}, 1729)


def test_coverage_cli_accepts_incomplete_intake_and_excludes_identifiers(tmp_path, monkeypatch):
    dataset = make_dataset()
    dataset["utterances"] = dataset["utterances"][:1]
    source = write(tmp_path / "source.json", dataset)
    target = tmp_path / "coverage.json"
    classes = write(tmp_path / "classes.json", baseline())
    monkeypatch.setattr("sys.argv", ["validate", str(source), str(classes), "--coverage", str(target)])
    validate_dataset.main()
    report = load_json(target)
    assert report["schema"] == "signal.uzsl.collection-coverage"
    assert report["coverageOnly"] is True and report["splitErrors"]
    assert report["classes"]["bahor"]["samplesMissing"] == 14
    assert report["classes"]["bahor"]["participantsMissing"] == 2
    assert report["classes"]["bahor"]["evaluationOnly"] is False
    assert target.stat().st_mode & 0o777 == 0o600
    assert all(key not in target.read_text() for key in (
        "signer-0", "session-a", "landmarks", "trainingEligible", "sampleModelInputSha256", "sampleXYSha256",
    ))
    with pytest.raises(ValueError, match="seed"):
        coverage(dataset, baseline(), -1)


def test_recorded_expansion_must_match_its_reviewed_definition():
    from .pipeline_v5 import canonical_json_hash

    manifest = baseline()
    label = dict(id="fixture_label", gloss="Test only", description="Test fixture",
                 reviewStatus="approved", reviewedBy="test", evaluationOnly=True)
    manifest["classes"].append(label)
    data = make_dataset()
    segment = data["utterances"][0]["segments"][0]
    segment["gloss"] = label["id"]
    assert "definition" in " ".join(validate_inputs(data, manifest, require_coverage=False))
    segment["definitionSha256"] = canonical_json_hash(label)
    assert not validate_inputs(data, manifest, require_coverage=False)
    for changed in ({"description": "redefined"}, {"evaluationOnly": False}, {"reviewedBy": "new-test"}):
        altered = copy.deepcopy(manifest)
        altered["classes"][-1].update(changed)
        assert "definition" in " ".join(validate_inputs(data, altered, require_coverage=False))


def test_evaluation_only_is_a_separate_capture_purpose(tmp_path):
    data = make_dataset()
    for row in data["utterances"]:
        row["purpose"] = "research-evaluation"
    path = write(tmp_path / "separate.json", data)
    assert len(read_exports(path, baseline(), research_evaluation=True)["utterances"]) == 3
    with pytest.raises(ValueError, match="purpose"):
        read_exports(path, baseline())
    with pytest.raises(ValueError, match="purpose"):
        authorize(data, baseline(), {}, 1729)
    with pytest.raises(ValueError, match="purpose"):
        read_exports(write(path, make_dataset()), baseline(), research_evaluation=True)
    from .dataset_integrity import build_dataset_integrity
    item = make_input()
    item["dataset"]["utterances"][0]["purpose"] = "research-evaluation"
    assert "recording purpose" in " ".join(build_dataset_integrity(item)["errors"])


def test_uzsl_training_requires_the_center_in_each_sign_but_research_keeps_missed_attempts():
    classes = baseline()
    data = make_dataset()
    row = data["utterances"][0]
    row["segments"].append({"kind": "sign", "gloss": "birga", "startFrame": 10, "endFrame": 20})
    row["frames"].extend([{**frame, "timestampMs": frame["timestampMs"]+2000,
                           "landmarks": frame["landmarks"].copy()} for frame in row["frames"]])
    for frame in row["frames"][10:]:
        frame["landmarks"][51:54] = [0, 1e-50, 1]
    errors = validate_inputs(data, classes, require_coverage=False)
    assert len(errors) == 1 and "segments[1]" in errors[0] and "landmark 17" in errors[0]
    for u in data["utterances"]:
        u["purpose"] = "research-evaluation"
    assert validate_inputs(data, classes, require_coverage=False, research_evaluation=True) == []
    row["frames"][10]["landmarks"][52] = .3
    for u in data["utterances"]:
        u["purpose"] = "collection"
    assert validate_inputs(data, classes, require_coverage=False) == []


def test_integrity_builder_does_not_trust_hand_counts_or_allow_absent_face_anchor():
    for mode, reason in (("no-face", "landmark 17"), ("hand", "handCount conflicts")):
        value = make_input()
        for frame in value["dataset"]["utterances"][0]["frames"]:
            if mode == "no-face":
                frame["landmarks"][51:53] = [0, 0]
            else:
                frame["landmarks"][1536:1599] = [0] * 63
        result = build_dataset_integrity(value)
        assert not result["ok"] and reason in " ".join(result["errors"])


def test_invalid_if_sampling_removes_the_last_face_reference():
    data = make_dataset()
    row = data["utterances"][0]
    row["frames"] = [{**row["frames"][0], "timestampMs": i*100,
                      "landmarks": row["frames"][0]["landmarks"].copy()} for i in range(300)]
    row["segments"][0]["endFrame"] = 300
    row["frames"][1]["landmarks"][52] = .3
    assert "landmark 17" in " ".join(validate_inputs(data, baseline(), require_coverage=False))
    row["frames"][10]["landmarks"][52] = .3
    assert not validate_inputs(data, baseline(), require_coverage=False)


def test_depth_without_xy_cannot_count_toward_hand_visibility():
    from .dataset_integrity import hand_slot_count
    data = make_dataset()
    vector = data["utterances"][0]["frames"][0]["landmarks"]
    vector[1536:] = [0, 1e-70, 0.5] * 42
    assert hand_slot_count(vector) == 0
    assert "handCount conflicts" in " ".join(validate_inputs(data, make_manifest()))
    vector[1597], vector[1599] = .2, .1
    assert hand_slot_count(vector) == 2
    assert not validate_inputs(data, make_manifest())
