"""Cross-check files as stored, before any TypeScript defaults fill missing fields."""
import json
from pathlib import Path

from backend.config import CHANNELS, DEFAULT_SIGNS, HAND_DISAPPEAR_TOLERANCE, MAX_LEN, MODEL_DIM, NUM_CLASSES
from backend.main import BASELINE_SHA256
from training.registry_validators import (
    validate_model_registry_entry_dict,
    validate_training_config_dict,
)
from training.verify_production_baseline import EXPECTED_CHECKPOINT_SHA256

ROOT = Path(__file__).resolve().parents[2]


def read(relative):
    return json.loads((ROOT / relative).read_text(encoding="utf-8"))


def test_runtime_and_registry_contracts():
    assert (MAX_LEN, CHANNELS, NUM_CLASSES, MODEL_DIM, HAND_DISAPPEAR_TOLERANCE) == (32, 708, 50, 192, 5)
    baseline = read("uzsl-service/training/baseline_manifest.v1.json")
    assert BASELINE_SHA256 == EXPECTED_CHECKPOINT_SHA256 == baseline["baselineCheckpointSha256"]
    assert [entry["id"] for entry in baseline["classes"]] == DEFAULT_SIGNS
    assert [entry["outputIndex"] for entry in baseline["classes"]] == list(range(50))
    registry = read("src/data/uzslModelRegistry.json")
    assert sum(m["isImmutableBaseline"] for m in registry) == 1
    for model in registry:
        assert validate_model_registry_entry_dict(model, DEFAULT_SIGNS) == []
        assert len(model["classManifest"]) == model["numClasses"]
        if model["isImmutableBaseline"]:
            assert model["classManifest"] == DEFAULT_SIGNS
    presets = read("src/data/uzslTrainingPresets.json")
    assert presets
    for preset in presets:
        assert validate_training_config_dict(preset, DEFAULT_SIGNS) == []
        assert preset["numClasses"] == len(preset["classManifest"])


def test_v7_audit_has_disjoint_existing_candidates():
    audit = read("docs/EXPANSION_V7_BATCH_IDS.json")
    ids = [item for batch in audit["batches"] for item in batch["conceptIds"]]
    assert len(set(ids)) == len(ids) == audit["totalUniqueConceptIds"]
    assert not set(DEFAULT_SIGNS).intersection(ids)
    vocabulary = {row["id"]: row["recognitionStatus"] for row in read("src/data/uzslExpandedLexicon.json")}
    for batch in audit["batches"]:
        statuses = [vocabulary[item] for item in batch["conceptIds"]]
        assert len(statuses) == batch["totalCount"]
        assert statuses.count("expansion_candidate") == batch["expansionCandidateCount"]
        assert statuses.count("dictionary") == batch["dictionaryConceptCount"]
