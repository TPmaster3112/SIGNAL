import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.config import DEFAULT_SIGNS  # noqa: E402
from training.dataset_acquisition import (  # noqa: E402
    import_authorized_dataset,
    inspect_external_archive,
    map_source_labels_to_signal,
    prepare_experimental_training_job,
)


class DatasetAcquisitionTests(unittest.TestCase):
    def test_inspect_external_archive_distinguishes_holistic_1662_and_hands_63(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            holistic_path = root / "holistic_sample.npy"
            hands_path = root / "fingerspelling_sample.npy"
            np.save(holistic_path, np.zeros((32, 1662), dtype=np.float32))
            np.save(hands_path, np.zeros((30, 63), dtype=np.float32))

            holistic_info = inspect_external_archive(holistic_path)
            self.assertEqual(holistic_info["schema"]["schemaKind"], "raw_holistic_1662")
            self.assertTrue(holistic_info["schema"]["compatibleWithSignalDynamic"])

            hands_info = inspect_external_archive(hands_path)
            self.assertEqual(hands_info["schema"]["schemaKind"], "mediapipe_hands_63")
            self.assertFalse(hands_info["schema"]["compatibleWithSignalDynamic"])

    def test_map_source_labels_normalizes_apostrophes_and_detects_collisions(self):
        mapping = map_source_labels_to_signal(
            ["o\u2018simlik yog\u2018i", "bahor", "BAHOR", "yangi_belgi"]
        )
        self.assertEqual(mapping["exactMatches"]["o\u2018simlik yog\u2018i"], "o'simlik_yog'i")
        self.assertTrue(mapping["hasConflicts"])
        self.assertEqual(len(mapping["classCollisions"]), 1)
        self.assertEqual(mapping["classCollisions"][0]["signalId"], "bahor")
        self.assertEqual(mapping["unmappedLabels"], ["yangi_belgi"])

    def test_import_authorized_dataset_fails_closed_when_unlicensed_or_leaking(self):
        blocked = import_authorized_dataset(
            {
                "sourceId": "cau-500",
                "sign_language": "uzsl",
                "downloadable": False,
                "license_verified": False,
                "ml_training_permitted": False,
                "participant_separated_ready": False,
            },
            samples=[{"sourceLabel": "bahor", "participantId": "p1", "shape": [32, 1662]}],
        )
        self.assertFalse(blocked["imported"])
        self.assertIsNone(blocked["manifest"])

        authorized_meta = {
            "sourceId": "synthetic-test-source",
            "sign_language": "uzsl",
            "downloadable": True,
            "license_verified": True,
            "ml_training_permitted": True,
            "participant_separated_ready": True,
            "license": "CC-BY-4.0",
        }
        leaking = import_authorized_dataset(
            authorized_meta,
            samples=[
                {"sourceLabel": "bahor", "participantId": "p1", "split": "train", "shape": [32, 1662]},
                {"sourceLabel": "bahor", "participantId": "p1", "split": "test", "shape": [32, 1662]},
            ],
        )
        self.assertFalse(leaking["imported"])
        self.assertTrue(any("Participant leakage" in b for b in leaking["blockers"]))

    def test_import_and_training_gate_succeed_only_with_all_prerequisites(self):
        authorized_meta = {
            "sourceId": "synthetic-test-source",
            "sign_language": "uzsl",
            "downloadable": True,
            "license_verified": True,
            "ml_training_permitted": True,
            "participant_separated_ready": True,
            "license": "CC-BY-4.0",
        }
        res = import_authorized_dataset(
            authorized_meta,
            samples=[
                {"sourceLabel": "bahor", "participantId": "p1", "split": "train", "shape": [32, 1662]},
                {"sourceLabel": "yangi_soz", "participantId": "p2", "split": "test", "shape": [32, 1662]},
            ],
        )
        self.assertTrue(res["imported"])
        manifest = res["manifest"]
        self.assertEqual(manifest["sampleCount"], 2)
        self.assertEqual(manifest["participantCount"], 2)

        cfg = {
            "schema": "signal.uzsl.training-config",
            "schemaVersion": 1,
            "sequenceLength": 32,
            "featureDimensions": 708,
            "rawVectorSize": 1662,
            "splits": {
                "strategy": "participant_separated",
                "allowParticipantLeakage": False,
                "trainRatio": 0.7,
                "validationRatio": 0.15,
                "testRatio": 0.15,
            },
            "classManifest": list(DEFAULT_SIGNS) + ["yangi_soz"],
        }
        blocked_job = prepare_experimental_training_job(manifest, cfg, external_worker_configured=False)
        self.assertFalse(blocked_job["ready"])

        ready_job = prepare_experimental_training_job(manifest, cfg, external_worker_configured=True)
        self.assertTrue(ready_job["ready"])
        self.assertEqual(ready_job["job"]["classCount"], 51)


if __name__ == "__main__":
    unittest.main()
