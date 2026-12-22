"""Deterministic roster tests only. No fitting or real collection approvals."""
import copy

import pytest

from .dataset_integrity import (build_dataset_integrity, compute_participant_split,
                                verify_dataset_integrity_manifest)
from .pipeline_v5 import canonical_json_hash
from .test_dataset_integrity import make_input


def people(n):
    return [f"fixture-{i:02}" for i in range(n)]


def test_a_larger_roster_does_not_move_a_returning_signer_between_groups():
    before = compute_participant_split(people(13))
    old = before["assignments"]
    reranked = compute_participant_split(people(14))["assignments"]
    assert sum(reranked[p] != name for p, name in old.items()) == 3
    previous = old.copy()
    for n in range(14, 75):
        result = compute_participant_split(people(n), prior_assignments=previous)
        assert result["ok"] and sum(result["counts"].values()) == n
        assert result == compute_participant_split(people(n)[::-1] * 2, prior_assignments=previous)
        assert all(result["assignments"][p] == split for p, split in previous.items())
        previous = result["assignments"]
        assert all(result["counts"][name] for name in result["counts"])
    assert before["assignments"] == old


def test_returning_signers_are_never_reassigned_to_fill_a_missing_group():
    old = compute_participant_split(people(13))
    group = old["participantsBySplit"]["train"]
    for extra in ([], ["new-1"]):
        result = compute_participant_split(group + extra, prior_assignments=old["assignments"])
        assert not result["ok"] and not result["assignments"]
        assert "history" in result["errors"][0]
    result = compute_participant_split(group + ["new-1", "new-2"], prior_assignments=old["assignments"])
    assert result["ok"] and result["participantsBySplit"]["train"] == group
    assert set(result["assignments"]) == {*group, "new-1", "new-2"}


def test_bad_registry_keys_and_split_names_are_rejected():
    for value in ([], "abc", {"fixture-00": "verify"}, {"name@example.net": "train"}, {"foo": []}):
        assert not compute_participant_split(people(3), prior_assignments=value)["ok"]


def test_a_manifest_checks_all_maps_after_rehashing():
    source = build_dataset_integrity(make_input())["manifest"]
    for edit in (
        lambda m: m.pop("participantSplitAssignments"),
        lambda m: m["participantSplitAssignments"].update(extra="test"),
        lambda m: m["participantSplitAssignments"].update({m["splits"]["participantsBySplit"]["test"][0]: "train"}),
        lambda m: m.update(participantCount=9),
        lambda m: m.pop("splitAssignments"),
        lambda m: m["splitAssignments"].update(extra="test"),
    ):
        modified = copy.deepcopy(source)
        edit(modified)
        modified.pop("manifestSha256")
        modified["manifestSha256"] = canonical_json_hash(modified)
        assert verify_dataset_integrity_manifest(modified)


def test_plans_bind_seed_and_every_predecessor_without_copying_inactive_codes():
    from .intake import coverage, review_template
    from .split_history import SplitHistory

    first = SplitHistory(1729)
    last = first
    for i, roster in enumerate((people(13), people(14)[1:], people(17)), 1):
        result = last.split(roster)
        assert result["ok"]
        plan = last.plan(result)
        assert plan["previousIntegritySha256"] == [str(k)*64 for k in range(1, i)]
        assert plan["assignmentsSha256"] == canonical_json_hash(result["assignments"])
        # Pure split metadata, no recordings, approvals, or authorization evidence.
        header = {"datasetId": "fixture", "datasetVersion": str(i), "manifestSha256": str(i)*64,
                  "participantSplitAssignments": result["assignments"], "splitPlan": plan,
                  "splits": {"seed": 1729, **{key: result[key] for key in (
                      "ratiosBasisPoints", "participantsBySplit", "counts")}}}
        extended = last.extend(header)
        for update in ({"splitPlan": None}, {"participantSplitAssignments": {**result["assignments"], "X": "train"}},
                       {"splits": {**header["splits"], "seed": 73}},
                       {"splitPlan": {**plan, "assignmentsSha256": "0"*64}}):
            with pytest.raises(ValueError):
                last.extend({**header, **update})
        if i == 1:
            legacy = {k: v for k, v in header.items() if k != "splitPlan"}
            assert first.extend(legacy) == extended
        else:
            with pytest.raises(ValueError):
                first.extend(header)
            with pytest.raises(ValueError):
                last.extend({**header, "datasetId": "other"})
            with pytest.raises(ValueError):
                last.extend({**header, "datasetVersion": "1"})
            with pytest.raises(ValueError):
                last.extend({k: v for k, v in header.items() if k != "splitPlan"})
        if i == 2:
            assert "fixture-00" not in result["assignments"]
            assert "fixture-00" in extended.assignments
        last = extended
    expected = first.split(people(13))
    assert last.assignments["fixture-00"] == expected["assignments"]["fixture-00"]
    assert first.assignments == {}
    roster = people(5) + ["brand-new"]
    data = {"utterances": [{"participantId": p, "segments": [{"kind": "sign", "gloss": "bahor"}]} for p in roster]}
    classes = {"classes": [{"id": "bahor"}]}
    report = coverage(data, classes, 1729, history=last)
    assert report["history"] == {"versions": 3, "returningParticipants": 5}
    assert "fixture" not in str(report) and "brand-new" not in str(report)
    review = review_template(data, classes, 1729, history=last)
    assert "fixture-13" not in str(review)
    assert review["splitPlan"] == last.plan(last.split(roster))
    with pytest.raises(ValueError):
        coverage(data, classes, 42, history=last)
    with pytest.raises(ValueError):
        last.require_next("fixture", "2")
    with pytest.raises(ValueError):
        last.require_next("other", "4")
    last.require_next("fixture", "4")


def test_history_rejects_synthetic_and_corrupt_files_without_echoing_identifiers(tmp_path):
    import json
    from .split_history import read_history

    sample = build_dataset_integrity(make_input())["manifest"]
    path = tmp_path / "fixture.json"
    for body in (json.dumps(sample), "null", '{"private-id":1,"private-id":2}', "{}", "[]",
                 json.dumps({**sample, "datasetVersion": "edited"})):
        path.write_text(body)
        with pytest.raises(ValueError, match="previous integrity") as error:
            read_history([path], 1729)
        assert "private-id" not in str(error.value)
    assert read_history([], 1729).assignments == {}


def test_review_cannot_switch_seed_or_remove_its_split_plan():
    from .intake import check_review, review_template
    from .test_intake import baseline, make_dataset
    original = review_template(make_dataset(), baseline(), 1729)
    assert original["splitPlan"]["previousIntegritySha256"] == []
    adjusted = review_template(make_dataset(), baseline(), 123)
    assert adjusted["splitPlan"] != original["splitPlan"]
    for changed in (adjusted, {**original, "splitPlan": None},
                    {k: v for k, v in original.items() if k != "splitPlan"}):
        # This deliberately incomplete record must fail before any rights are processed.
        with pytest.raises(ValueError, match="split"):
            check_review(dict(changed, status="approved_for_training", datasetId="fixture",
                              datasetVersion="1", reviewedBy="test"), original)


def test_manifest_accepts_only_a_consistent_plan_and_locked_sample_maps():
    from .split_history import SplitHistory

    data = make_input()
    standard = build_dataset_integrity(data)["manifest"]
    swapped = {p: {"train": "test", "validation": "train", "test": "validation"}[name]
               for p, name in standard["participantSplitAssignments"].items()}
    built = build_dataset_integrity(data, prior_assignments=swapped)["manifest"]
    assert built["participantSplitAssignments"] == swapped
    assert all(s["split"] == swapped[s["participantPseudonym"]] for s in built["samples"])
    plan = SplitHistory(1729).plan({"ok": True, "assignments": swapped})
    for change in ({}, {"seed": 1}, {"assignmentsSha256": "0"*64},
                   {"previousIntegritySha256": ["A"*64]}, {"previousIntegritySha256": ["a"*64]*2}):
        built["splitPlan"] = {**plan, **change}
        built.pop("manifestSha256")
        built["manifestSha256"] = canonical_json_hash(built)
        assert bool(verify_dataset_integrity_manifest(built)) == bool(change)
