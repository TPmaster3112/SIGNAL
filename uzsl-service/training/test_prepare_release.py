"""Release mechanics only. Deliberately non-loadable fixture bytes, no model training."""
import copy
import json

import pytest

from backend import main
from backend.config import DEFAULT_SIGNS
from .evidence import digest
from .prepare_release import DECISIONS, check_approval, package, pending_release


def fixture(tmp_path):
    checkpoint = tmp_path / "fixture.bin"
    checkpoint.write_bytes(b"test only: not a PyTorch archive")
    labels = [*DEFAULT_SIGNS, "fixture_label"]
    report = {
        "legacyCheckpointSha256": main.BASELINE_SHA256, "expandedCheckpointSha256": digest(checkpoint),
        "integrityManifestSha256": "1"*64, "testParticipants": ["test-participant"],
        "testSequences": len(labels), "expandedClassOrder": labels, "newClassesOnly": {"fixture": True},
        "expandedModelAllClasses": {"perClass": {key: {"support": 1} for key in labels}},
        "openSet": {"knownSamples": len(labels), "unknownSamples": 1, "unknownRejectionRate": 0},
    }
    expected = pending_release(report, "2"*64)
    test_fields = dict(expected, approvedBy="test-reviewer", reviewRef="test-ref", status="approved",
                       approvedAt="2024-01-01T12:00:00Z", checks={key: True for key in DECISIONS})
    return checkpoint, report, expected, test_fields


def test_unapproved_or_incomplete_review_cannot_produce_package(tmp_path):
    checkpoint, report, template, test_fields = fixture(tmp_path)
    output = tmp_path / "release"
    assert not any(template["checks"].values())
    for bad in (template, dict(test_fields, approvedBy=""), dict(test_fields, status="pending"),
                dict(test_fields, approvedAt="2099-01-01T12:00:00Z"), dict(test_fields, approvedAt="2024-01-01"),
                dict(test_fields, comparisonSha256="9"*64), dict(test_fields, reviewRef=""),
                dict(test_fields, checks={key: 1 for key in DECISIONS})):
        with pytest.raises(ValueError):
            package(output, checkpoint, report["expandedClassOrder"], bad, template)
        assert not output.exists()
    for key in DECISIONS:
        partial = copy.deepcopy(test_fields)
        partial["checks"][key] = False
        with pytest.raises(ValueError):
            check_approval(partial, template)
    checkpoint.write_bytes(b"changed")
    with pytest.raises(ValueError, match="changed"):
        package(output, checkpoint, report["expandedClassOrder"], test_fields, template)


def test_missing_unknown_or_class_support_prevents_review(tmp_path):
    _, report, _, _ = fixture(tmp_path)
    for open_set in ({"unknownSamples": 0}, {"unknownRejectionRate": None}, {"knownSamples": 1}):
        with pytest.raises(ValueError, match="coverage"):
            pending_release({**report, "openSet": {**report["openSet"], **open_set}}, "1"*64)
    report["expandedModelAllClasses"]["perClass"]["fixture_label"]["support"] = 0
    with pytest.raises(ValueError, match="coverage"):
        pending_release(report,"1"*64)


def test_training_folder_with_operator_pin_still_is_not_a_release(tmp_path, monkeypatch):
    config = tmp_path / "config.json"
    config.write_text(json.dumps({"modelVersion":"expanded","approvalStatus":"experimental"}))
    monkeypatch.setenv("SIGNAL_MODEL_DIR", str(tmp_path))
    monkeypatch.setenv("SIGNAL_APPROVED_RELEASE_SHA256", digest(config))
    with pytest.raises(RuntimeError, match="never an experimental"):
        main._load_model_bundle()


def test_operator_pin_and_all_service_file_hashes_checked_before_deserialization(tmp_path, monkeypatch):
    checkpoint, report, template, test_fields = fixture(tmp_path)
    folder = tmp_path / "private"
    labels = report["expandedClassOrder"]
    pin = package(folder, checkpoint, labels, test_fields, template)
    assert {file.name for file in folder.iterdir()} == {"best_model.pth", "classes.json", "config.json"}
    for file in folder.iterdir():
        assert b"test-reviewer" not in file.read_bytes() and b"test-participant" not in file.read_bytes()
    with pytest.raises(FileExistsError):
        package(folder, checkpoint, labels, test_fields, template)
    monkeypatch.setenv("SIGNAL_MODEL_DIR", str(folder))
    for invalid in ("", "3"*64):
        monkeypatch.setenv("SIGNAL_APPROVED_RELEASE_SHA256", invalid)
        with pytest.raises(RuntimeError, match="release rejected"):
            main._load_model_bundle()
    monkeypatch.setenv("SIGNAL_APPROVED_RELEASE_SHA256", pin)
    verified, actual, mode = main._load_model_bundle()
    assert actual == labels and mode == "expanded"
    for file in folder.iterdir():
        data = file.read_bytes()
        file.write_bytes(data+b" ")
        with pytest.raises(RuntimeError, match="mismatch"):
            main._load_model_bundle()
        file.write_bytes(data)
    assert verified.read() == checkpoint.read_bytes()


def test_approved_package_still_must_preserve_label_contract(tmp_path):
    checkpoint, report, template, test_fields = fixture(tmp_path)
    for i, labels in enumerate((DEFAULT_SIGNS, [*DEFAULT_SIGNS, "unreviewed"], [*DEFAULT_SIGNS, DEFAULT_SIGNS[0]],
                                [*reversed(DEFAULT_SIGNS), "extra"], [*DEFAULT_SIGNS, "name@example.org"])):
        with pytest.raises((RuntimeError, ValueError), match="prefix|class order"):
            package(tmp_path / str(i), checkpoint, labels, test_fields, template)
