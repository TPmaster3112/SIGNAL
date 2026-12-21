"""Lightweight scalable experimental model adapter and source provenance validator.

Supports V6 experimental architecture families (flat, hierarchical, embedding, hybrid)
for manifest and feature-schema verification without altering production inference.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

SUPPORTED_ARCHITECTURE_FAMILIES = frozenset(
    {
        "flat_classifier",
        "hierarchical_classifier",
        "embedding_retrieval",
        "hybrid_hierarchical_embedding",
    }
)

PRODUCTION_SEQUENCE_LENGTH = 32
PRODUCTION_FEATURE_DIM = 708
PRODUCTION_RAW_LANDMARK_DIM = 1662


@dataclass(frozen=True)
class ExperimentalAdapterResult:
    valid: bool
    architecture_family: str
    class_count: int
    errors: tuple[str, ...]
    production_isolated: bool = True


def validate_scalable_model_spec(
    spec: dict[str, Any],
    baseline_signs: list[str],
) -> ExperimentalAdapterResult:
    """Validate an experimental scalable recognition specification against V6 & baseline rules."""
    errors: list[str] = []

    family = str(spec.get("architecture_family", "")).strip()
    if family not in SUPPORTED_ARCHITECTURE_FAMILIES:
        errors.append(
            f"Unsupported architecture_family '{family}'. "
            f"Expected one of: {sorted(SUPPORTED_ARCHITECTURE_FAMILIES)}"
        )

    if spec.get("runtime_routing_enabled", False) is not False:
        errors.append("runtime_routing_enabled must be False; production routing is disabled.")

    if spec.get("sequence_length") != PRODUCTION_SEQUENCE_LENGTH:
        errors.append(
            f"sequence_length must be {PRODUCTION_SEQUENCE_LENGTH}, got {spec.get('sequence_length')!r}"
        )

    if spec.get("feature_dim") != PRODUCTION_FEATURE_DIM:
        errors.append(
            f"feature_dim must be {PRODUCTION_FEATURE_DIM}, got {spec.get('feature_dim')!r}"
        )

    if spec.get("raw_landmark_dim", PRODUCTION_RAW_LANDMARK_DIM) != PRODUCTION_RAW_LANDMARK_DIM:
        errors.append(
            f"raw_landmark_dim must be {PRODUCTION_RAW_LANDMARK_DIM}, "
            f"got {spec.get('raw_landmark_dim')!r}"
        )

    classes = spec.get("classes")
    if not isinstance(classes, list) or not all(isinstance(c, str) and c for c in classes):
        errors.append("classes must be a non-empty list of non-empty class ID strings.")
        classes_list: list[str] = []
    else:
        classes_list = classes
        if len(set(classes_list)) != len(classes_list):
            errors.append("classes contains duplicate class IDs.")
        if len(classes_list) < len(baseline_signs):
            errors.append(
                f"classes length ({len(classes_list)}) is smaller than baseline ({len(baseline_signs)})."
            )
        elif classes_list[: len(baseline_signs)] != baseline_signs:
            errors.append("First 50 classes must preserve the exact production baseline order.")

    if family in {"hierarchical_classifier", "hybrid_hierarchical_embedding"}:
        groups = spec.get("category_groups")
        if not isinstance(groups, dict) or not groups:
            errors.append(f"{family} requires a non-empty category_groups mapping.")

    if family in {"embedding_retrieval", "hybrid_hierarchical_embedding"}:
        emb_dim = spec.get("embedding_dim")
        if not isinstance(emb_dim, int) or emb_dim <= 0:
            errors.append(f"{family} requires a positive integer embedding_dim.")

    return ExperimentalAdapterResult(
        valid=len(errors) == 0,
        architecture_family=family,
        class_count=len(classes_list),
        errors=tuple(errors),
        production_isolated=True,
    )


def check_dataset_source_eligibility(source: dict[str, Any]) -> tuple[bool, list[str]]:
    """Verify whether an external UzSL data source is legally and technically eligible for import."""
    blockers: list[str] = []
    if str(source.get("sign_language", "")).lower() != "uzsl":
        blockers.append("Source sign_language is not UzSL.")
    if source.get("downloadable") is not True:
        blockers.append("No public downloadable dataset archive is available.")
    if source.get("license_verified") is not True:
        blockers.append("Dataset license is not verified.")
    if source.get("ml_training_permitted") is not True:
        blockers.append("ML training permission is not verified.")
    if source.get("participant_separated_ready") is not True:
        blockers.append("Participant-separated split metadata is unavailable.")
    return len(blockers) == 0, blockers
