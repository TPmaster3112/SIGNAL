"""Keep participant roles stable across trusted private dataset versions.

This is evidence of consistency with supplied records. It cannot authenticate a
reviewer or determine whether an operator omitted a prior collection.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from .data import load_json
from .dataset_integrity import (DEFAULT_SPLIT_POLICY, INPUT_HASH_FIELDS, compute_participant_split,
                                verify_dataset_integrity_manifest)
from .pipeline_v5 import canonical_json_hash


def valid_review_code(value):
    return (isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}", value)
            and not value.startswith("REPLACE_"))


@dataclass(frozen=True)
class SplitHistory:
    seed: int
    dataset_id: str | None = None
    versions: tuple[str, ...] = ()
    hashes: tuple[str, ...] = ()
    assignments: dict[str, str] = field(default_factory=dict, repr=False)
    input_owners: dict[tuple[str, str], str] = field(default_factory=dict, repr=False)

    def check_input(self, field, digest, participant):
        if self.input_owners.get((field, digest), participant) != participant:
            raise ValueError("The same sign input was assigned to a different participant in a previous version")

    def __post_init__(self):
        if type(self.seed) is not int or not 0 <= self.seed < 2**32:
            raise ValueError("Invalid split seed")

    def split(self, people):
        return compute_participant_split(people, {**DEFAULT_SPLIT_POLICY, "seed": self.seed},
                                         prior_assignments=self.assignments)

    def plan(self, result):
        return {"seed": self.seed, "previousIntegritySha256": list(self.hashes),
                "assignmentsSha256": canonical_json_hash(result["assignments"]) if result["ok"] else None}

    def require_next(self, dataset_id, version):
        if (not valid_review_code(dataset_id) or not valid_review_code(version)
                or self.dataset_id is not None and self.dataset_id != dataset_id or version in self.versions):
            raise ValueError("Split history requires the same datasetId and a new datasetVersion")

    def extend(self, manifest):
        """Replay a verified manifest in chronological order, including temporarily absent people."""
        self.require_next(manifest["datasetId"], manifest["datasetVersion"])
        actual = manifest["participantSplitAssignments"]
        expected = self.split(list(actual))
        groups = manifest["splits"]
        if (not expected["ok"] or actual != expected["assignments"]
                or type(groups["seed"]) is not int or groups["seed"] != self.seed
                or any(groups[key] != expected[key] for key in ("counts", "ratiosBasisPoints", "participantsBySplit"))):
            raise ValueError("Previous participant groups do not reproduce the locked split")
        # Only the original cohort can predate splitPlan.
        if self.hashes or "splitPlan" in manifest:
            if canonical_json_hash(manifest.get("splitPlan")) != canonical_json_hash(self.plan(expected)):
                raise ValueError("Incomplete or inconsistent split history")
        owners = self.input_owners.copy()
        hashes = manifest.get("contentHashes", {})
        if owners or any(field in hashes for field in INPUT_HASH_FIELDS):
            if not all(field in hashes for field in INPUT_HASH_FIELDS):
                raise ValueError("Missing sign input history")
            for sample in manifest["samples"]:
                person = sample["participantPseudonym"]
                for field in INPUT_HASH_FIELDS:
                    digest = hashes[field][sample["sampleId"]]
                    self.check_input(field, digest, person)
                    owners[field, digest] = person
        return SplitHistory(self.seed, manifest["datasetId"], self.versions + (manifest["datasetVersion"],),
                            self.hashes + (manifest["manifestSha256"],), {**self.assignments, **actual}, owners)


def read_history(paths, seed):
    history = SplitHistory(seed)
    for position, path in enumerate(paths or (), 1):
        try:
            manifest = load_json(path)
            if (verify_dataset_integrity_manifest(manifest) or manifest["trainingEligible"] is not True
                    or manifest["synthetic"] is not False
                    or not re.fullmatch("[0-9a-f]{64}", manifest.get("reviewSha256", ""))):
                raise ValueError("Expected an intake manifest with a review digest")
            history = history.extend(manifest)
        except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError, OverflowError, RecursionError):
            # Do not copy potentially private pseudonyms, paths or JSON keys to logs.
            raise ValueError(f"Invalid previous integrity manifest #{position}. Check eligibility, dataset, "
                             "version, seed and chronological order from the first version") from None
    return history


def add_history_argument(parser):
    parser.add_argument("--previous-integrity", type=Path, action="append", default=[],
                        help="Prior private intake integrity.json. Repeat from first to most recent version.")
