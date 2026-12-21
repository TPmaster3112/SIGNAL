"""The CAU 500+ investigation must stay blocked until a real dataset exists."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

BLOCK_PATH = Path(__file__).with_name("cau500_access_blocked.json")
PRODUCTION_SHA = "af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065"


class Cau500AccessBlockTest(unittest.TestCase):
    def test_access_block_records_zero_trainable_classes(self) -> None:
        payload = json.loads(BLOCK_PATH.read_text(encoding="utf-8"))
        self.assertEqual(payload["schema"], "signal.uzsl.dataset-access-block")
        self.assertFalse(payload["datasetObtained"])
        self.assertFalse(payload["trainingStarted"])
        self.assertFalse(payload["experimentalModelTrained"])
        self.assertIsNone(payload["heldOutParticipantEvaluation"])
        self.assertEqual(payload["productionCheckpointSha256"], PRODUCTION_SHA)
        self.assertTrue(payload["productionUnchanged"])
        self.assertEqual(payload["counts"]["compatibleUzslClasses"], 0)
        self.assertEqual(payload["counts"]["exactVerifiedMatches"], 0)
        self.assertEqual(payload["counts"]["newTrainableClasses"], 0)
        self.assertEqual(payload["counts"]["publishedSourceClassNames"], 0)
        self.assertFalse(payload["representationMismatch"]["scientificallyValidAdapter"])
        self.assertGreaterEqual(len(payload["blockers"]), 5)
        for source in payload["sources"]:
            self.assertFalse(source["datasetFileAttached"])
            self.assertFalse(source["datasetReleased"])
            self.assertIsNone(source["datasetLicense"])


if __name__ == "__main__":
    unittest.main()
