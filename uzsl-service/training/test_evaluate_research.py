"""Synthetic control flow and arithmetic only. No training, real signer claims or saved evidence."""
import copy
import json
from pathlib import Path
from unittest.mock import patch

import pytest

from . import evaluate_research as ev
from .data import load_json
from .intake import check_review, review_template
from .test_data import make_dataset


def fixture():
    classes = load_json(Path(__file__).with_name("baseline_manifest.v1.json"))
    data = make_dataset()
    for row in data["utterances"]:
        row.update(purpose="research-evaluation")
    data["utterances"][-1]["segments"][0]["gloss"] = "internet"
    return data, classes


def test_template_has_no_implicit_permissions_or_word_assignments():
    data, classes = fixture()
    draft = ev.template(data, classes)
    assert draft["status"] == "pending"
    assert draft["mappings"]["bahor"]["textHints"] == [{"outputIndex": 115, "word": "Bahor"}]
    assert draft["mappings"]["bahor"]["outputIndex"] is None
    assert not draft["trainingPermitted"] and not any(item["verified"] for item in draft["consents"])
    assert draft["mappings"]["internet"]["textHints"] == []
    with patch.object(ev, "local_model") as worker, pytest.raises(ValueError):
        ev.evaluate(data, classes, draft, None)
    worker.assert_not_called()
    with pytest.raises(ValueError, match="purpose"):
        ev.template(make_dataset(), classes)
    data["synthetic"] = True
    with pytest.raises(ValueError, match="synthetic"):
        ev.template(data, classes)


def test_only_explicit_matched_outputs_and_distinct_consents_can_be_scored():
    data, classes = fixture()
    draft = ev.template(data, classes)
    review = copy.deepcopy(draft)
    review.update(status="approved_for_evaluation", sourceVerified=True, independentCollectionConfirmed=True,
                  reviewedBy="test-only", evidenceRef="test-only")
    for i, item in enumerate(review["consents"]):
        item.update(consentRecordId=f"fixture-{i}", status="granted", verified=True, scope="landmark_evaluation")
    mapping = review["mappings"]
    mapping["bahor"].update(status="matched", outputIndex=115, word="Bahor")
    mapping["internet"].update(status="outside_catalog")
    assert ev.validate_review(review, draft) == {"bahor": 115, "internet": None}
    with pytest.raises(ValueError):
        check_review(review, review_template(data, classes))
    for change in ({"status": "pending"}, {"trainingPermitted": True}, {"independentCollectionConfirmed": 1},
                   {"recordingsSha256": "f" * 64}, {"sourceVerified": False}, {"schemaVersion": True},
                   {"graphSha256": "a" * 64}, {"preprocessingSha256": "b" * 64},
                   {"consents": None}, {"consents": review["consents"][:-1]}, {"mappings": {}}):
        with pytest.raises(ValueError):
            ev.validate_review({**review, **change}, draft)
    for change in ({"consentRecordId": "fixture-1"}, {"verified": 1}, {"scope": "landmark_training"},
                   {"revokedAt": "2025-01-01"}, {"status": "revoked"}, {"participantPseudonym": "not-recorded"}):
        invalid = copy.deepcopy(review)
        invalid["consents"][0].update(change)
        with pytest.raises(ValueError):
            ev.validate_review(invalid, draft)
    for change in ({"outputIndex": 115}, {"word": "Internet"}, {"status": "pending"},
                   {"status": "matched", "word": "Bahor", "outputIndex": 115},
                   {"status": "matched", "word": "Wrong", "outputIndex": 0},
                   {"status": "matched", "word": "Bahor", "outputIndex": True}):
        invalid = copy.deepcopy(review)
        invalid["mappings"]["internet"].update(change)
        with pytest.raises(ValueError):
            ev.validate_review(invalid, draft)
    data["utterances"][1]["frames"][0]["landmarks"][0] += .0001
    with pytest.raises(ValueError, match="recordingsSha256"):
        ev.validate_review(review, ev.template(data, classes))


def test_report_counts_misses_unusable_and_out_of_catalog_without_leaking_signer_ids():
    entries = [
        ("test-one", "bahor", [115, 1, 2]), ("test-one", "bahor", [1, 115, 2]),
        ("test-one", "bahor", [1, 2, 3]), ("test-two", "bahor", [115, 0, 1]),
        ("test-three", "bahor", None), ("test-three", "internet", [115, 10, 20]),
        ("test-four", "internet", None),
    ]
    stats = ev.summarize({"bahor": 115, "internet": None}, entries)
    assert stats["hitsAtOne"] == 2 and stats["hitsAtThree"] == 3
    assert stats["perClass"]["internet"]["hitsAtOne"] is None
    assert stats["perClass"]["bahor"]["hitsAtThree"] == 3
    assert stats["topOneRate"] == .5
    assert stats["topThreeRate"] == .75
    assert stats["participantMeanTopOneRate"] == pytest.approx(2 / 3)
    assert stats["participantMeanTopThreeRate"] == pytest.approx(5 / 6)
    assert stats["unusable"] == 2 and stats["outsideCatalogScored"] == 1
    assert stats["outsideCatalogWithSuggestions"] == 1 and not stats["automaticUnknownRejection"]
    assert stats["participants"] == 4 and stats["participantsWithScoredKnownSigns"] == 2
    assert stats["perClass"]["internet"]["recall"] is None
    assert stats["perClass"]["bahor"]["precision"] == pytest.approx(2 / 3)
    assert stats["perClass"]["bahor"]["f1"] == pytest.approx(4 / 7)
    assert stats["perClass"]["bahor"]["recall"] == .5
    assert sum(r["count"] for r in stats["perClass"]["bahor"]["firstChoices"]) == 4
    assert "test-" not in json.dumps(stats)
    for top in ([1, 2], [1, 1, 2], [True, 2, 3], [0, 1, 1456], [1, 2, -1], "abc"):
        with pytest.raises(ValueError):
            ev.summarize({"bahor": 115}, [("test", "bahor", top)])
    empty = ev.summarize({"bahor": 115}, [("test", "bahor", None)])
    assert empty["participantMeanTopOneRate"] is None and empty["topOneRate"] is None


def test_transitions_do_not_enter_the_model_and_codes_never_reach_predictor():
    data, _ = fixture()
    for row in data["utterances"]:
        row["segments"][0]["endFrame"] -= 2
        row["segments"].append(dict(kind="transition", startFrame=8, endFrame=10, gloss=""))

    def predict(frames):
        assert len(frames) == 8 and all(set(frame) == {"landmarks", "timestampMs", "handCount"} for frame in frames)
        return [1, 2, 3]

    assert len(list(ev.observations(data, predict))) == 3


def test_invalid_weights_do_not_start_inference(tmp_path):
    path = tmp_path / "wrong.pth"
    path.write_bytes(b"invalid weights")
    with patch.object(ev.subprocess, "Popen") as popen, pytest.raises(ValueError):
        with ev.local_model(path):
            pytest.fail("Incorrect weights accepted")
    popen.assert_not_called()
