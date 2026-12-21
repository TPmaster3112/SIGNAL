import unittest

from backend.config import DEFAULT_SIGNS
from training.registry_validators import (
    BASELINE_CHECKPOINT_SHA256,
    validate_evaluation_report_dict,
    validate_model_registry_entry_dict,
    validate_training_config_dict,
)


class RegistryValidatorsTests(unittest.TestCase):
    def test_validates_training_config_and_rejects_leakage(self):
        cfg = {
            "schema": "signal.uzsl.training-config",
            "schemaVersion": 1,
            "sequenceLength": 32,
            "featureDimensions": 708,
            "rawVectorSize": 1662,
            "classManifest": list(DEFAULT_SIGNS),
            "splits": {
                "strategy": "participant_separated",
                "trainRatio": 0.7,
                "validationRatio": 0.15,
                "testRatio": 0.15,
                "allowParticipantLeakage": False,
            },
        }
        self.assertEqual(validate_training_config_dict(cfg, DEFAULT_SIGNS), [])
        cfg["splits"]["allowParticipantLeakage"] = True
        self.assertTrue(any("Leakage" in e for e in validate_training_config_dict(cfg, DEFAULT_SIGNS)))

    def test_rejects_train_split_as_held_out_evaluation(self):
        report = {
            "schema": "signal.uzsl.evaluation-report",
            "schemaVersion": 1,
            "splitType": "train",
            "accuracy": 0.9,
            "macroPrecision": 0.9,
            "macroRecall": 0.9,
            "macroF1": 0.9,
            "unknownRejectionRate": 0.1,
            "confusionMatrix": [[5, 0], [0, 5]],
        }
        errors = validate_evaluation_report_dict(report, expected_num_classes=2, require_held_out=True)
        self.assertTrue(any("held-out test" in e for e in errors))

    def test_baseline_model_registry_entry_requires_pinned_sha(self):
        entry = {
            "isImmutableBaseline": True,
            "checkpointSha256": BASELINE_CHECKPOINT_SHA256,
            "classManifest": list(DEFAULT_SIGNS),
            "numClasses": 50,
            "approvalStatus": "approved",
        }
        self.assertEqual(validate_model_registry_entry_dict(entry, DEFAULT_SIGNS), [])
        entry["checkpointSha256"] = "0" * 64
        self.assertTrue(any("SHA-256 mismatch" in e for e in validate_model_registry_entry_dict(entry, DEFAULT_SIGNS)))


if __name__ == "__main__":
    unittest.main()
