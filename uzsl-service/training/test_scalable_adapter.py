import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.config import DEFAULT_SIGNS  # noqa: E402
from training.scalable_adapter import (  # noqa: E402
    check_dataset_source_eligibility,
    validate_scalable_model_spec,
)


class ScalableAdapterTests(unittest.TestCase):
    def test_valid_hybrid_spec_preserves_50_class_baseline(self):
        spec = {
            "architecture_family": "hybrid_hierarchical_embedding",
            "runtime_routing_enabled": False,
            "sequence_length": 32,
            "feature_dim": 708,
            "raw_landmark_dim": 1662,
            "classes": list(DEFAULT_SIGNS) + ["uzsl_test_extra_1"],
            "category_groups": {"greetings": ["assalomu_alaykum"]},
            "embedding_dim": 128,
        }
        res = validate_scalable_model_spec(spec, DEFAULT_SIGNS)
        self.assertTrue(res.valid)
        self.assertEqual(res.class_count, 51)
        self.assertTrue(res.production_isolated)

    def test_rejects_runtime_routing_and_reordered_baseline(self):
        reordered = list(reversed(DEFAULT_SIGNS))
        spec = {
            "architecture_family": "flat_classifier",
            "runtime_routing_enabled": True,
            "sequence_length": 32,
            "feature_dim": 708,
            "classes": reordered,
        }
        res = validate_scalable_model_spec(spec, DEFAULT_SIGNS)
        self.assertFalse(res.valid)
        self.assertTrue(any("runtime_routing_enabled" in err for err in res.errors))
        self.assertTrue(any("exact production baseline order" in err for err in res.errors))

    def test_dataset_source_eligibility_blocks_unlicensed_papers(self):
        eligible, blockers = check_dataset_source_eligibility(
            {
                "sign_language": "uzsl",
                "downloadable": False,
                "license_verified": False,
                "ml_training_permitted": False,
                "participant_separated_ready": False,
            }
        )
        self.assertFalse(eligible)
        self.assertEqual(len(blockers), 4)


if __name__ == "__main__":
    unittest.main()
