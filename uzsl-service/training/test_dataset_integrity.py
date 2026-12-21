import copy
import json
import unittest

from training.dataset_integrity import (
    DEFAULT_SPLIT_POLICY,
    build_dataset_integrity,
    build_identity_class_manifest,
    compute_participant_split,
    verify_dataset_integrity_manifest,
)


def make_frames(seed, count=10):
    return [
        {
            "timestampMs": index * 100,
            "handCount": 2,
            "landmarks": [float((seed * 10 + index + channel) % 100) for channel in range(1662)],
        }
        for index in range(count)
    ]


def make_utterance(participant, utterance_index, gloss, source):
    return {
        "id": f"synthetic-utterance-{utterance_index}",
        "createdAt": "2026-01-01T00:00:00.000Z",
        "language": "uzsl",
        "participantId": participant,
        "sessionId": f"synthetic-session-{utterance_index}",
        "consentConfirmed": True,
        "source": source,
        "boundaryMethod": "human-marked",
        "nominalSampleRateHz": 10,
        "sourceId": "synthetic-source-1",
        "permissionId": "synthetic-permission-1",
        "consentRecordId": f"synthetic-consent-{participant}",
        "frames": make_frames(utterance_index + 1),
        "segments": [{"kind": "sign", "gloss": gloss, "startFrame": 0, "endFrame": 10}],
    }


def make_input():
    source = "SYNTHETIC test fixture (not real data)"
    return {
        "schema": "signal.uzsl.dataset-integrity-input",
        "schemaVersion": 1,
        "datasetId": "synthetic-integrity-dataset",
        "datasetVersion": "0.0.1-synthetic",
        "synthetic": True,
        "dataset": {
            "schema": "signal.uzsl.landmarks",
            "schemaVersion": 1,
            "exportedAt": "2026-01-01T00:00:00.000Z",
            "vectorSize": 1662,
            "utterances": [
                make_utterance("signer-s1", 1, "bahor", source),
                make_utterance("signer-s2", 2, "birga", source),
                make_utterance("signer-s3", 3, "bo'sh", source),
            ],
        },
        "classManifest": build_identity_class_manifest(),
        "authorization": {
            "sources": [
                {
                    "sourceId": "synthetic-source-1",
                    "sourceType": "synthetic_fixture",
                    "verified": True,
                    "verificationRef": source,
                    "synthetic": True,
                }
            ],
            "permissions": [
                {
                    "permissionId": "synthetic-permission-1",
                    "sourceId": "synthetic-source-1",
                    "basis": "explicit_permission",
                    "status": "active",
                    "verified": True,
                    "mlTrainingPermitted": True,
                    "grantedAt": "2026-01-01T00:00:00.000Z",
                }
            ],
            "consents": [
                {
                    "consentRecordId": f"synthetic-consent-{p}",
                    "participantPseudonym": p,
                    "status": "granted",
                    "verified": True,
                    "scope": "landmark_training",
                    "grantedAt": "2026-01-01T00:00:00.000Z",
                }
                for p in ("signer-s1", "signer-s2", "signer-s3")
            ],
        },
    }


class DatasetIntegrityTests(unittest.TestCase):
    def test_identity_manifest_preserves_baseline_order_and_deterministic_ids(self):
        manifest = build_identity_class_manifest()
        self.assertEqual(len(manifest["classes"]), 50)
        self.assertEqual(manifest["classes"][0]["classId"], "assalomu_alaykum")
        self.assertEqual(manifest["classes"][49]["classId"], "yordam_berish")
        for index, entry in enumerate(manifest["classes"]):
            self.assertEqual(entry["outputIndex"], index)
            self.assertEqual(entry["dictionaryConceptId"], f"uzsl:concept:{entry['classId']}")
            self.assertEqual(entry["signDefinitionId"], f"uzsl:signdef:v1:{entry['classId']}")
            self.assertEqual(entry["recognitionClassId"], f"uzsl:recognition-class:{entry['classId']}")
        self.assertEqual(verify_dataset_integrity_manifest(build_dataset_integrity(make_input())["manifest"]), [])

    def test_synthetic_manifest_is_valid_but_never_training_eligible(self):
        result = build_dataset_integrity(make_input())
        self.assertTrue(result["ok"], result["errors"])
        self.assertTrue(result["report"]["valid"])
        self.assertFalse(result["report"]["trainingEligible"])
        self.assertTrue(result["manifest"]["synthetic"])
        self.assertFalse(result["manifest"]["trainingEligible"])
        self.assertEqual(result["manifest"]["sampleCount"], 3)
        self.assertEqual(verify_dataset_integrity_manifest(result["manifest"]), [])

    def test_missing_and_revoked_authorization_fail_closed(self):
        for mutate, pattern in [
            (lambda i: i["authorization"]["permissions"].clear(), "authorization record"),
            (lambda i: i["authorization"]["permissions"][0].update({"status": "revoked"}), "revoked"),
            (lambda i: i["authorization"]["permissions"][0].update({"mlTrainingPermitted": False}), "does not permit ML training"),
            (lambda i: i["authorization"]["sources"][0].update({"verified": False}), "unverified"),
            (lambda i: i["authorization"]["consents"][0].update({"status": "revoked"}), "revoked"),
            (lambda i: i["authorization"]["consents"][0].pop("scope"), "unsupported scope"),
            (lambda i: i["authorization"]["consents"][0].update({"revokedAt": "test"}), "revoked"),
            (lambda i: i["authorization"]["permissions"][0].update({"revokedAt": "test"}), "revoked"),
            (lambda i: i["authorization"]["consents"].pop(0), "No consent record"),
        ]:
            payload = make_input()
            mutate(payload)
            result = build_dataset_integrity(payload)
            self.assertFalse(result["ok"])
            self.assertIn(pattern, "\n".join(result["errors"]))

    def test_rate_and_frame_limit_apply_to_integrity_checks(self):
        payload = make_input()
        row = payload["dataset"]["utterances"][0]
        row["nominalSampleRateHz"] = 30
        row["frames"][1]["timestampMs"] = 20
        errors = " ".join(build_dataset_integrity(payload)["errors"])
        self.assertIn("declare 10 FPS", errors)
        self.assertIn("exceeds 10 FPS", errors)
        row["frames"] *= 31
        self.assertIn("300 frames", " ".join(build_dataset_integrity(payload)["errors"]))

    def test_malformed_landmarks_and_short_segments_are_rejected(self):
        payload = make_input()
        payload["dataset"]["utterances"][0]["frames"][1]["landmarks"][0] = float("nan")
        self.assertIn("finite numbers only", "\n".join(build_dataset_integrity(payload)["errors"]))

        payload = make_input()
        payload["dataset"]["utterances"][0]["frames"][1]["landmarks"].pop()
        self.assertIn("must contain 1662 values", "\n".join(build_dataset_integrity(payload)["errors"]))

        payload = make_input()
        payload["dataset"]["utterances"][0]["segments"][0]["endFrame"] = 7
        payload["dataset"]["utterances"][0]["segments"].append(
            {"kind": "transition", "gloss": "", "startFrame": 7, "endFrame": 10}
        )
        self.assertIn("at least 8 frames", "\n".join(build_dataset_integrity(payload)["errors"]))

    def test_duplicate_content_hash_detected(self):
        payload = make_input()
        payload["dataset"]["utterances"][1]["frames"] = copy.deepcopy(
            payload["dataset"]["utterances"][0]["frames"]
        )
        payload["dataset"]["utterances"][1]["segments"][0]["gloss"] = "bahor"
        result = build_dataset_integrity(payload)
        self.assertFalse(result["ok"])
        self.assertIn("Duplicate sample content hash", "\n".join(result["errors"]))
        self.assertEqual(len(result["report"]["duplicateGroups"]), 1)

    def test_participant_split_is_deterministic_and_leak_free(self):
        participants = [f"signer-{i}" for i in range(6)]
        first = compute_participant_split(participants, DEFAULT_SPLIT_POLICY)
        second = compute_participant_split(list(reversed(participants)), DEFAULT_SPLIT_POLICY)
        self.assertTrue(first["ok"])
        self.assertEqual(first, second)
        groups = [set(first["participantsBySplit"][name]) for name in ("train", "validation", "test")]
        for i in range(3):
            for j in range(i + 1, 3):
                self.assertFalse(groups[i] & groups[j])
        self.assertFalse(compute_participant_split(["a", "b"], DEFAULT_SPLIT_POLICY)["ok"])

    def test_manifest_tampering_detected(self):
        manifest = build_dataset_integrity(make_input())["manifest"]
        tampered = copy.deepcopy(manifest)
        tampered["datasetVersion"] = "9.9.9"
        self.assertIn(
            "manifestSha256 does not match",
            "\n".join(verify_dataset_integrity_manifest(tampered)),
        )

    def test_matches_typescript_manifest_hash(self):
        import shutil
        import subprocess
        import tempfile
        from pathlib import Path

        root = Path(__file__).resolve().parents[2]
        node = shutil.which("node")
        if node is None:
            self.skipTest("node is not installed")
        helper = root / "tests" / "helpers" / "compute_integrity_hash.cjs"
        payload_path = root / "tests" / "helpers" / f".tmp-integrity-{id(self)}.json"
        payload_path.write_text(json.dumps(make_input()), encoding="utf-8")
        try:
            proc = subprocess.run(
                [node, str(helper), str(payload_path)],
                cwd=str(root),
                capture_output=True,
                text=True,
                check=False,
            )
        finally:
            payload_path.unlink(missing_ok=True)
        if proc.returncode != 0:
            self.fail(f"Node helper failed: {proc.stderr or proc.stdout}")
        ts_result = json.loads(proc.stdout)
        self.assertTrue(ts_result["ok"], ts_result["errors"])
        py_manifest = build_dataset_integrity(make_input())["manifest"]
        self.assertEqual(py_manifest["manifestSha256"], ts_result["sha"])

    def test_validate_dataset_cli_verifies_integrity_manifest(self):
        import os
        import subprocess
        import sys
        import tempfile
        from pathlib import Path

        service_root = Path(__file__).resolve().parents[1]
        payload = make_input()
        recorder_source = "SIGNAL browser landmark recorder"
        for utterance in payload["dataset"]["utterances"]:
            utterance["source"] = recorder_source
        for source in payload["authorization"]["sources"]:
            source["verificationRef"] = recorder_source
        built = build_dataset_integrity(payload)
        self.assertTrue(built["ok"], built["errors"])

        legacy_manifest = {
            "schema": "signal.uzsl.class-manifest",
            "schemaVersion": 1,
            "language": "uzsl",
            "reviewedBy": "synthetic-reviewer",
            "classes": [
                {
                    "id": gloss,
                    "gloss": gloss,
                    "reviewedBy": "synthetic-reviewer",
                }
                for gloss in ("bahor", "birga", "bo'sh")
            ],
        }
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            dataset_path = root / "dataset.json"
            manifest_path = root / "class_manifest.json"
            integrity_path = root / "integrity_manifest.json"
            auth_path = root / "authorization.json"
            dataset_path.write_text(json.dumps(payload["dataset"]), encoding="utf-8")
            manifest_path.write_text(json.dumps(legacy_manifest), encoding="utf-8")
            integrity_path.write_text(json.dumps(built["manifest"]), encoding="utf-8")
            auth_path.write_text(json.dumps(payload["authorization"]), encoding="utf-8")
            env = {**os.environ, "PYTHONPATH": str(service_root)}

            valid = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "training.validate_dataset",
                    str(dataset_path),
                    str(manifest_path),
                    "--integrity-manifest",
                    str(integrity_path),
                    "--authorization",
                    str(auth_path),
                ],
                cwd=str(service_root),
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(valid.returncode, 0, valid.stdout + valid.stderr)
            self.assertIn("Valid:", valid.stdout)

            tampered = copy.deepcopy(built["manifest"])
            tampered["datasetVersion"] = "tampered"
            integrity_path.write_text(json.dumps(tampered), encoding="utf-8")
            invalid = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "training.validate_dataset",
                    str(dataset_path),
                    str(manifest_path),
                    "--integrity-manifest",
                    str(integrity_path),
                    "--authorization",
                    str(auth_path),
                ],
                cwd=str(service_root),
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(invalid.returncode, 0)
            self.assertIn("manifestSha256 does not match", invalid.stdout)


if __name__ == "__main__":
    unittest.main()
