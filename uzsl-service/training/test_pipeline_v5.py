import unittest

from training.pipeline_v5 import (
    canonical_json_hash,
    validate_artifact_manifest_dict,
    validate_experiment_record_dict,
)


class PipelineV5Tests(unittest.TestCase):
    def test_canonical_hash_is_deterministic(self):
        a = {"b": 2, "a": 1, "nested": {"y": True, "x": False}}
        b = {"nested": {"x": False, "y": True}, "a": 1, "b": 2}
        self.assertEqual(canonical_json_hash(a), canonical_json_hash(b))

    def test_artifact_manifest_validation_checks_hash_size_and_classes(self):
        valid = {
            "artifactId": "ckpt-1",
            "kind": "checkpoint",
            "pathOrRef": "experiments/run-1/best_model.pth",
            "format": "pth",
            "sizeBytes": 1024,
            "sha256": "a" * 64,
            "classCount": 50,
            "compatibilityStatus": "verified",
        }
        self.assertEqual(validate_artifact_manifest_dict(valid, expected_class_count=50), [])
        bad = {**valid, "classCount": 60, "sizeBytes": 0}
        errors = validate_artifact_manifest_dict(bad, expected_class_count=50)
        self.assertEqual(len(errors), 2)

    def test_experiment_record_rejects_dry_run_claiming_real_weights(self):
        rec = {
            "schema": "signal.uzsl.experiment-record",
            "schemaVersion": 1,
            "executionMode": "dry_run",
            "didTrainRealWeights": True,
            "datasetSha256": "a" * 64,
            "vocabularyManifestHash": "b" * 64,
            "trainingConfigHash": "c" * 64,
        }
        errors = validate_experiment_record_dict(rec)
        self.assertTrue(any("dry_run" in e for e in errors))


if __name__ == "__main__":
    unittest.main()
