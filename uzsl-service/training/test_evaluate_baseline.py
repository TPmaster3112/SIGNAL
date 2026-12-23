"""Synthetic fixtures verify program behavior only; they are not a measured signer cohort."""
import copy
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from . import evaluate_baseline as ev
from .data import load_json
from .intake import check_review, review_template

CLASSES = load_json(Path(__file__).with_name("baseline_manifest.v1.json"))

def fixture():
    rows = []
    for j in range(3):
        frames = []
        for i in range(8):
            v = [0.0] * 1662
            v[51] = .5
            v[52] = .4
            v[1536] = .1 + j * .05 + i * .02
            v[1537] = .3
            frames.append({"timestampMs": i * 100, "landmarks": v, "handCount": 1})
        rows.append({"id": f"fixture-{j}", "participantId": f"person-{j}", "sessionId": "session-a",
                     "purpose": "baseline-evaluation", "language": "uzsl", "consentConfirmed": True,
                     "source": "SIGNAL browser landmark recorder", "boundaryMethod": "human-marked",
                     "nominalSampleRateHz": 10, "frames": frames,
                     "segments": [{"kind": "sign", "gloss": "bahor" if j < 2 else "internet",
                                   "startFrame": 0, "endFrame": 8}]})
    return {"schema": "signal.uzsl.landmarks", "schemaVersion": 1, "vectorSize": 1662,
            "utterances": rows}

def approve(draft):
    approved = copy.deepcopy(draft)
    approved.update(status="approved_for_evaluation", sourceVerified=True, independentCollectionConfirmed=True,
                    reviewedBy="fixture-reviewer", evidenceRef="fixture-evidence")
    for i, row in enumerate(approved["consents"]):
        row.update(consentRecordId=f"fixture-consent-{i}", status="granted", verified=True, scope="landmark_evaluation")
    approved["mappings"]["bahor"].update(status="matched", outputIndex=1, word="bahor")
    approved["mappings"]["internet"].update(status="outside_catalog")
    return approved

class BaselineEvaluationTests(unittest.TestCase):
    def test_pending_review_never_loads_model_and_no_training_approval(self):
        data = fixture()
        draft = ev.template(data, CLASSES)
        self.assertFalse(draft["trainingPermitted"])
        self.assertEqual(draft["mappings"]["bahor"]["outputIndex"], None)
        with patch.object(ev, "local_model") as model, self.assertRaises(ValueError):
            ev.evaluate(data, CLASSES, draft, None)
        model.assert_not_called()
        approved = approve(draft)
        self.assertEqual(ev.validate(approved, draft), {"bahor": 1, "internet": None})
        with self.assertRaises(ValueError):
            check_review(approved, review_template(data, CLASSES))

    def test_changed_recordings_or_consent_or_model_are_blocked(self):
        data = fixture()
        draft = ev.template(data, CLASSES)
        approved = approve(draft)
        for changes in ({"trainingPermitted": True}, {"independentCollectionConfirmed": False},
                        {"checkpointSha256": "0"*64}, {"graphSha256": "0"*64}):
            with self.assertRaises(ValueError):
                ev.validate({**approved, **changes}, draft)
        revoked = copy.deepcopy(approved)
        revoked["consents"][0]["status"] = "revoked"
        with self.assertRaises(ValueError):
            ev.validate(revoked,draft)
        data["utterances"][0]["frames"][0]["landmarks"][51] = .6
        with self.assertRaises(ValueError):
            ev.validate(approved, ev.template(data, CLASSES))

    def test_existing_external_model_consent_never_authorizes_baseline(self):
        from . import evaluate_research
        data = fixture()
        ev.template(data, CLASSES)
        with self.assertRaisesRegex(ValueError, "purpose"):
            evaluate_research.template(data, CLASSES)
        for row in data["utterances"]:
            row["purpose"] = "research-evaluation"
        with self.assertRaisesRegex(ValueError, "purpose"):
            ev.template(data, CLASSES)

    def test_duplicate_xy_even_if_depth_changed_is_blocked(self):
        data = fixture()
        data["utterances"][1]["frames"] = copy.deepcopy(data["utterances"][0]["frames"])
        for frame in data["utterances"][1]["frames"]:
            frame["landmarks"][1538] = .99
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            ev.template(data, CLASSES)

    def test_report_counts_unknown_and_unusable_without_private_identifiers(self):
        stats = ev.score({"bahor":1,"internet":None}, [
            ("private-person-1","bahor",[1,2,3]), ("private-person-2","bahor",[2,1,4]),
            ("private-person-3","bahor",None), ("private-person-4","internet",[1,5,6]),
            ("private-person-4","internet",None)])
        self.assertEqual(stats["topOneRate"], .5)
        self.assertEqual(stats["endToEndTopOneRate"], 1/3)
        self.assertEqual(stats["endToEndTopThreeRate"], 2/3)
        self.assertEqual(stats["knownAttempted"],3)
        self.assertEqual(stats["outsideCatalogScored"],1)
        self.assertEqual(stats["unusable"],2)
        self.assertNotIn("private-person",json.dumps(stats))
        self.assertEqual(stats["perClass"]["bahor"]["precision"],.5)

if __name__ == "__main__":
    unittest.main()
