"""Arithmetic fixtures for aggregate diagnostics, without recordings or model weights."""
import json

import pytest
import torch

from backend.config import DEFAULT_SIGNS
from .compare_models import class_metrics


def test_scoring_never_truncates_or_counts_ambiguous_classes():
    for truth, answers, labels in ((["a"], [], ["a"]), ([], ["a"], ["a"]),
                                    (["a"], ["a"], ["a", "a"]), (["other"], ["a"], ["a"])):
        with pytest.raises(ValueError):
            class_metrics(truth, answers, labels)


def inputs():
    # Each existing class gets one arithmetic example. The same participant
    # accounts for almost all correct answers. The other has no correct answers.
    labels = [*DEFAULT_SIGNS, "new_label"]
    truth = [*DEFAULT_SIGNS, DEFAULT_SIGNS[0], "new_label", "control_a", "control_a", "control_b"]
    people = ["private-A"] * 50 + ["private-B", "private-B", "private-B", "private-A", "private-A"]
    old = torch.zeros(len(truth), 50)
    new = torch.zeros(len(truth), 51)
    for logits in (old, new):
        logits[:50].diagonal().fill_(10)
        logits[50, 1] = 9
        logits[52, 3] = 8
    new[50, 50] = 10
    new[51, 50] = 10
    new[54, 50] = 9
    return labels, ["control_a", "control_b"], truth, people, old, new


def summary(*args):
    from .comparison_summary import summarize
    return summarize(*args, legacy_digest="1"*64, candidate_digest="2"*64)


def test_stage_specific_counts_rejections_and_participant_balance():
    data = inputs()
    report = summary(*data)
    assert report["calibrated"] is False and report["productionConnected"] is False
    assert "private-" not in json.dumps(report)
    classes = report["classes"]
    assert set(classes) == set(data[0] + data[1])
    first = classes[DEFAULT_SIGNS[0]]
    assert first["samples"] == first["participants"] == 2
    assert first["expanded"]["predicted"] == {DEFAULT_SIGNS[0]: 1, "new_label": 1}
    assert first["expanded"]["accepted"] == {DEFAULT_SIGNS[0]: 1}
    assert first["legacy"]["accepted"] == {DEFAULT_SIGNS[0]: 1, DEFAULT_SIGNS[1]: 1}
    assert classes["new_label"]["legacy"] is None
    assert classes["control_a"]["expanded"]["accepted"] == {DEFAULT_SIGNS[3]: 1}
    assert classes["control_a"]["expanded"]["predicted"] == {DEFAULT_SIGNS[3]: 1, DEFAULT_SIGNS[0]: 1}
    assert classes["control_b"]["expanded"]["accepted"] == {"new_label": 1}
    assert classes["control_b"]["legacy"]["accepted"] == {}
    signer = report["bySigner"]
    assert signer["base"]["participants"] == 2
    assert signer["base"]["expanded"] == signer["base"]["legacy"] == {"mean": .5, "minimum": 0}
    assert signer["new"]["expanded"] == {"mean": 1, "minimum": 1}
    assert signer["new"]["legacy"] is None
    assert signer["unknown"]["legacy"] == {"mean": .5, "minimum": 0}
    assert signer["unknown"]["expanded"] == {"mean": .25, "minimum": 0}


def test_no_evidence_is_not_perfect_rejection():
    labels, _, truth, groups, old, new = inputs()
    value = summary(labels, [], truth[:52], groups[:52], old[:52], new[:52])
    assert value["bySigner"]["unknown"] is None
    assert not any(row["group"] == "unknown" for row in value["classes"].values())
    value = summary(DEFAULT_SIGNS, [], truth[:50], groups[:50], old[:50], old[:50])
    assert value["bySigner"]["new"] is None


def test_reject_mismatched_labels_incomplete_controls_and_bad_tensors():
    data = inputs()
    labels, held, truth, people, old, new = data
    for i, bad in ((0, labels[::-1]), (1, [*held, labels[0]]), (1, [*held, "missing"]),
                   (2, truth[:-1]), (3, people[1:]), (4, old[:-1]), (5, new[:, :-1]),
                   (5, new * float("inf")), (4, old.to(torch.int64)), (5, new.flatten())):
        args = list(data)
        args[i] = bad
        with pytest.raises(ValueError):
            summary(*args)


def test_training_and_comparison_share_the_same_scoring_rules():
    from .train import metrics_for
    training = metrics_for([0, 0, 1], [0, 0, 0], 3)
    report = class_metrics(["a", "a", "b"], ["a", "a", "a"], ["a", "b", "c"])
    assert training["perClass"] == list(report["perClass"].values())
    assert training["perClass"][1]["f1"] == 0 and training["perClass"][2]["f1"] is None
    assert training["macroF1"] == report["macroF1"]
    for predicted in ([0], [-1, 0, 1], [0, 0, 3], [0, 0, 0.6], [0, True, 2]):
        with pytest.raises(ValueError):
            metrics_for([0, 0, 1], predicted, 3)


def test_comparison_keeps_class_order_and_scores_both_models_on_identical_features(monkeypatch):
    # Test wiring with in-memory arithmetic stubs. No model, files or approval artifact.
    from types import SimpleNamespace
    import numpy as np
    from . import compare_models as runner

    labels, controls, truth, groups, old, new = inputs()
    calls = []
    prepared = SimpleNamespace(
        model_classes={"classes": [{"id": label} for label in labels]}, unknown_labels=controls,
        participants={"test": ["private-A", "private-B"]},
        integrity={"splits": {"seed": 1729}, "manifestSha256": "3"*64, "contentHashes": {"datasetSha256": "4"*64}},
        examples_for=lambda split, unknown=False: (split, unknown),
    )

    def extract(source, names, length=32):
        assert source[0] == "test" and length == 32
        block = slice(52, None) if source[1] else slice(0, 52)
        assert names == (controls if source[1] else labels)
        raw = np.zeros((len(truth[block]), length, 1662), dtype=np.float32)
        return raw, np.array([names.index(y) for y in truth[block]]), groups[block]

    def predict(key, count, features):
        assert features.shape == (55, 32, 708)
        calls.append((key, count, features.data_ptr()))
        return {"old": old, "new": new}[key]

    monkeypatch.setattr(runner, "extract_examples", extract)
    monkeypatch.setattr(runner, "verify_reference", lambda *args: None)
    monkeypatch.setattr(runner, "verify_candidate", lambda *args: None)
    monkeypatch.setattr(runner, "digest", lambda key: {"old": "1"*64, "new": "2"*64}[key])
    monkeypatch.setattr(runner, "predict", predict)
    result = runner.compare(prepared, "old", "new")
    assert calls == [("old", 50, calls[0][2]), ("new", 51, calls[0][2])]
    assert result["summary"] == summary(*inputs())
    assert result["openSet"]["unknownRejectionRate"] == 1/3
    assert result["testSequences"] == 52
    assert result["commonLegacyClasses"]["testSequences"] == 51
    assert result["expandedModelAllClasses"]["perClass"]["new_label"]["precision"] == .5
    assert result["newClassesOnly"]["perClass"]["new_label"]["precision"] == 1
    prepared.participants = {"test": ["private-A"]}
    with pytest.raises(ValueError, match="Non-test"):
        runner.compare(prepared, "old", "new")


def test_incompatible_known_and_control_vocabulary_is_not_scored():
    from .evidence import rejection_report
    with pytest.raises(ValueError):
        rejection_report(torch.zeros(2, 50), torch.zeros(2, 51))
