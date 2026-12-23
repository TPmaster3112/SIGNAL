"""Non-training probes for identical observations across different raw records."""
import copy

import numpy as np
import pytest
import torch

from backend.preprocess import Preprocess
from .data import extract_examples
from .dataset_integrity import build_dataset_integrity, verify_dataset_integrity_manifest
from .intake import authorize, read_exports
from .pipeline_v5 import canonical_json_hash
from .split_history import SplitHistory
from .test_data import make_dataset
from .test_dataset_integrity import make_input
from .test_intake import baseline, write


def repeated(mode):
    data = make_dataset()
    original = data["utterances"][0]
    duplicate = copy.deepcopy(original)
    duplicate.update(id="private-copy", participantId="private-other")
    duplicate["segments"][0]["gloss"] = "birga"
    for frame in duplicate["frames"]:
        frame["timestampMs"] *= 2
        vector = frame["landmarks"]
        if mode == "pose":
            vector[1404] += .06  # pose
            vector[1601] -= .5  # depth
        elif mode == "scale":
            frame["landmarks"] = [2 * value for value in vector]
        else:
            vector[1599] += .05
    data["utterances"].append(duplicate)
    return data


@pytest.mark.parametrize("mode", ["pose", "scale"])
def test_identical_classifier_inputs_are_rejected_before_review_and_training(tmp_path, mode):
    data = repeated(mode)
    raw, _, _ = extract_examples(data["utterances"], ["bahor", "birga"])
    assert not np.array_equal(raw[0], raw[-1])
    preprocess = Preprocess(32)
    assert torch.equal(preprocess(torch.from_numpy(raw[0])), preprocess(torch.from_numpy(raw[-1])))
    for call in (lambda: read_exports(write(tmp_path / "fixture.json", data), baseline()),
                 lambda: authorize(data, baseline(), {}, 1729)):
        with pytest.raises(ValueError, match="Duplicate .*input") as exc:
            call()
        assert "private" not in str(exc.value)


def test_genuinely_different_xy_passes_even_if_signers_have_the_same_session_code(tmp_path):
    data = repeated("distinct")
    result = read_exports(write(tmp_path / "fixture.json", data), baseline())
    assert len(result["utterances"]) == 4


def test_non_informative_input_cannot_count_toward_coverage(tmp_path):
    data = make_dataset()
    for frame in data["utterances"][0]["frames"]:
        frame["landmarks"] = [.5] * 1662
    with pytest.raises(ValueError, match="empty model input"):
        read_exports(write(tmp_path / "fixture.json", data), baseline())


def test_independent_research_uses_different_channels(tmp_path):
    data = repeated("pose")
    for row in data["utterances"]:
        row["purpose"] = "research-evaluation"
    result = read_exports(write(tmp_path / "fixture.json", data), baseline(), research_evaluation=True)
    assert len(result["utterances"]) == 4


def fixture_version(history, version, mode):
    # Replay only low-level synthetic manifests. read_history must never accept them for training.
    from .sign_inputs import sign_input_hashes
    data = make_input()
    data["datasetVersion"] = f"fixture-{version}"
    rows = data["dataset"]["utterances"]
    if mode == "other":
        for row in rows:
            for frame in row["frames"]:
                frame["landmarks"][1599] += .03
    if mode in {"swap", "scale", "depth"}:
        rows[0]["frames"], rows[-1]["frames"] = rows[-1]["frames"], rows[0]["frames"]
        for frame in rows[0]["frames"]:
            if mode == "scale":
                frame["landmarks"] = [value * 2 for value in frame["landmarks"]]
            if mode == "depth":
                frame["landmarks"][1538] += .01
    m = build_dataset_integrity(data, prior_assignments=history.assignments)["manifest"]
    m["contentHashes"].update(sign_input_hashes(rows, dataset_id=data["datasetId"]))
    m["splitPlan"] = history.plan(history.split(list(m["participantSplitAssignments"])))
    del m["manifestSha256"]
    m["manifestSha256"] = canonical_json_hash(m)
    assert m["synthetic"] and not m["trainingEligible"]
    assert not verify_dataset_integrity_manifest(m)
    return m, rows


def test_input_ownership_survives_a_missing_version_without_exposing_signers():
    from .sign_inputs import sign_input_hashes
    first = SplitHistory(1729)
    original, rows = fixture_version(first, 1, "original")
    one = first.extend(original)
    second, _ = fixture_version(one, 2, "other")
    two = one.extend(second)
    same, _ = fixture_version(two, 3, "original")
    assert two.extend(same).versions == ("fixture-1", "fixture-2", "fixture-3")
    assert len(two.input_owners) == 2 * len(one.input_owners)
    assert not first.input_owners
    assert "signer" not in repr(two)
    for mode in ("depth", "swap", "scale"):
        changed, different = fixture_version(two, 3, mode)
        for call in (lambda: two.extend(changed), lambda: sign_input_hashes(different, history=two)):
            with pytest.raises(ValueError, match="different participant") as err:
                call()
            assert "signer" not in str(err.value)
    # Same inputs under the original participant codes remain usable.
    sign_input_hashes(rows, history=two)


def test_input_map_compatibility_and_invalid_indexes():
    from .dataset_integrity import INPUT_HASH_FIELDS
    start = SplitHistory(1729)
    m, _ = fixture_version(start, 1, "original")
    legacy = copy.deepcopy(m)
    for field in INPUT_HASH_FIELDS:
        legacy["contentHashes"].pop(field)
    del legacy["manifestSha256"]
    legacy["manifestSha256"] = canonical_json_hash(legacy)
    assert not verify_dataset_integrity_manifest(legacy)
    assert not start.extend(legacy).input_owners
    new = start.extend(m)
    next_record, _ = fixture_version(new, 2, "other")
    for field in INPUT_HASH_FIELDS:
        next_record["contentHashes"].pop(field)
    with pytest.raises(ValueError, match="Missing sign input history"):
        new.extend(next_record)
    for field in INPUT_HASH_FIELDS:
        first, second = m["authorizedSampleIds"][:2]
        for edit in (lambda h: h.pop(field), lambda h: h[field].pop(first),
                     lambda h: h[field].update(extra="a"*64),
                     lambda h: h[field].update({first: h[field][second]}),
                     lambda h: h[field].update({first: ["bad"]})):
            changed = copy.deepcopy(m)
            edit(changed["contentHashes"])
            del changed["manifestSha256"]
            changed["manifestSha256"] = canonical_json_hash(changed)
            assert verify_dataset_integrity_manifest(changed)


def test_same_xy_with_irregular_retiming_cannot_pad_the_coverage_report(tmp_path, monkeypatch):
    from .validate_dataset import main
    data = repeated("pose")
    data["utterances"][-1]["frames"][-1]["timestampMs"] += 750
    raw, _, _ = extract_examples(data["utterances"], ["bahor", "birga"])
    preprocess = Preprocess(32)
    assert not torch.equal(preprocess(torch.from_numpy(raw[0])), preprocess(torch.from_numpy(raw[-1])))
    source = write(tmp_path / "exports.json", data)
    classes = write(tmp_path / "manifest.json", baseline())
    coverage = tmp_path / "coverage.json"
    review = tmp_path / "review.json"
    monkeypatch.setattr("sys.argv", ["validate_dataset", str(source), str(classes),
                                     "--coverage", str(coverage), "--review-template", str(review)])
    with pytest.raises(SystemExit) as stopped:
        main()
    assert stopped.value.code == 2
    assert not coverage.exists() and not review.exists()


def test_real_segment_positions_and_non_sign_intervals_do_not_change_key_binding():
    from .dataset_integrity import INPUT_HASH_FIELDS, sample_id_for
    from .sign_inputs import sign_input_hashes
    rows = make_dataset()["utterances"]
    for row in rows:
        row["segments"] = [
            {"kind": "non-sign", "gloss": "", "startFrame": 0, "endFrame": 1},
            {"kind": "sign", "gloss": "bahor", "startFrame": 1, "endFrame": 9},
            {"kind": "transition", "gloss": "", "startFrame": 9, "endFrame": 10},
        ]
    hashes = sign_input_hashes(rows, dataset_id="fixture")
    for field in INPUT_HASH_FIELDS:
        assert set(hashes[field]) == {sample_id_for("fixture", row["id"], 1, "bahor") for row in rows}
    rows[0]["frames"][0]["landmarks"][1599] += .5
    assert hashes == sign_input_hashes(rows[::-1], dataset_id="fixture")
