import unittest

import numpy as np

from backend.config import CHANNELS, DEFAULT_SIGNS, MAX_LEN
from backend.preprocess import Preprocess
from backend.model import SignLanguageModel
from training.data import extract_examples, split_by_participant, validate_inputs
from training.train import metrics_for


def make_utterance(participant, shift=0):
    frames = []
    timestamps = [0, 100, 300, 600, 800, 1000, 1200, 1400, 1600, 1800]
    for index, timestamp in enumerate(timestamps):
        vector = np.full(1662, shift + index / 10, dtype=float).tolist()
        vector[1536] = vector[1599] = 0.2
        frames.append({"timestampMs": timestamp, "handCount": 2, "landmarks": vector})
    return {
        "id": participant, "language": "uzsl", "participantId": participant,
        "sessionId": "session-a", "nominalSampleRateHz": 10, "consentConfirmed": True,
        "source": "SIGNAL browser landmark recorder", "boundaryMethod": "human-marked",
        "frames": frames,
        "segments": [{"kind": "sign", "gloss": "bahor", "startFrame": 0, "endFrame": 10}],
    }


def make_dataset():
    return {
        "schema": "signal.uzsl.landmarks", "schemaVersion": 1, "vectorSize": 1662,
        "utterances": [make_utterance(f"signer-{index}", index) for index in range(3)],
    }


def make_manifest():
    return {
        "schema": "signal.uzsl.class-manifest", "schemaVersion": 1,
        "language": "uzsl", "reviewedBy": "uzsl-expert-1",
        "classes": [{"id": "bahor", "gloss": "bahor", "reviewedBy": "uzsl-expert-1"}],
    }


class TrainingDataTests(unittest.TestCase):
    def test_validates_export_and_splits_without_participant_leakage(self):
        dataset = make_dataset()
        self.assertEqual(validate_inputs(dataset, make_manifest()), [])
        split, participants = split_by_participant(dataset["utterances"], seed=4)
        repeat_split, repeat_participants = split_by_participant(dataset["utterances"], seed=4)
        self.assertEqual(participants, repeat_participants)
        self.assertEqual(split, repeat_split)
        groups = [set(participants[name]) for name in ("train", "validation", "test")]
        self.assertTrue(all(not groups[i] & groups[j] for i in range(3) for j in range(i + 1, 3)))
        self.assertEqual(sum(len(items) for items in split.values()), 3)

    def test_rejects_unreviewed_class_and_short_split_population(self):
        manifest = make_manifest()
        manifest["classes"][0].pop("reviewedBy")
        self.assertTrue(any("needs a reviewer" in error for error in validate_inputs(make_dataset(), manifest)))
        with self.assertRaises(ValueError):
            split_by_participant([make_utterance("one"), make_utterance("two")], seed=1)

    def test_expanded_manifest_preserves_production_prefix_and_requires_review(self):
        dataset = make_dataset()
        manifest = make_manifest()
        manifest["classes"] = [{"id": "new_word", "gloss": "new word", "reviewedBy": "expert"}] + [
            {"id": label, "gloss": label, "reviewedBy": "expert"} for label in DEFAULT_SIGNS
        ]
        self.assertTrue(any("first 50 class IDs" in error for error in validate_inputs(dataset, manifest)))
        manifest["classes"][0].update({"description": "reviewed description", "reviewStatus": "approved"})
        manifest["classes"] = [{"id": label, "gloss": label, "reviewedBy": "expert"} for label in DEFAULT_SIGNS] + [manifest["classes"][0]]
        self.assertTrue(any("real labeled sign segment" in error for error in validate_inputs(dataset, manifest)))

    def test_resamples_raw_frames_to_32_then_preprocesses_to_708_channels(self):
        raw, labels, groups = extract_examples(make_dataset()["utterances"], ["bahor"], sequence_length=MAX_LEN)
        self.assertEqual(raw.shape, (3, 32, 1662))
        self.assertEqual(labels.tolist(), [0, 0, 0])
        self.assertEqual(len(groups), 3)
        features = Preprocess(MAX_LEN)(__import__("torch").from_numpy(raw[0]))
        self.assertEqual(tuple(features.shape), (32, CHANNELS))
        self.assertTrue(__import__("torch").isfinite(features).all())

    def test_transition_and_non_sign_segments_are_not_mapped_to_lexical_classes(self):
        utterances = [make_utterance(f"signer-{index}") for index in range(3)]
        for utterance in utterances:
            utterance["segments"] = [
                {"kind": "transition", "gloss": "", "startFrame": 0, "endFrame": 2},
                {"kind": "sign", "gloss": "bahor", "startFrame": 2, "endFrame": 10},
            ]
        dataset = {"schema": "signal.uzsl.landmarks", "schemaVersion": 1, "vectorSize": 1662, "utterances": utterances}
        self.assertEqual(validate_inputs(dataset, make_manifest()), [])
        examples, targets, _ = extract_examples(utterances, ["bahor"], sequence_length=MAX_LEN)
        self.assertEqual(examples.shape[0], 3)
        self.assertEqual(targets.tolist(), [0, 0, 0])

    def test_resampling_uses_timestamps_when_capture_intervals_are_irregular(self):
        raw, _, _ = extract_examples([make_utterance("signer-1")], ["bahor"], sequence_length=3)
        np.testing.assert_allclose(raw[0, :, 0], [0, 0.45, 0.9], atol=1e-6)

    def test_rejects_short_and_low_hand_visibility_sign_segments(self):
        dataset = make_dataset()
        dataset["utterances"][0]["segments"][0]["endFrame"] = 7
        errors = validate_inputs(dataset, make_manifest())
        self.assertTrue(any("at least eight frames" in error for error in errors))
        dataset = make_dataset()
        for frame in dataset["utterances"][0]["frames"][:3]:
            frame["handCount"] = 0
        errors = validate_inputs(dataset, make_manifest())
        self.assertTrue(any("visible in at least 75%" in error for error in errors))

    def test_backend_model_accepts_checkpoint_contract_dimensions(self):
        import torch
        model = SignLanguageModel(MAX_LEN, CHANNELS, 2, 192).eval()
        with torch.inference_mode():
            logits = model(torch.zeros(1, MAX_LEN, CHANNELS), torch.ones(1, MAX_LEN, dtype=torch.bool))
        self.assertEqual(tuple(logits.shape), (1, 2))

    def test_per_class_precision_recall_f1_and_confusion_matrix(self):
        result = metrics_for([0, 0, 1], [0, 1, 1], 2)
        self.assertAlmostEqual(result["accuracy"], 2 / 3)
        self.assertEqual(result["confusion"].tolist(), [[1, 1], [0, 1]])
        self.assertAlmostEqual(result["perClass"][0]["recall"], 0.5)
        self.assertAlmostEqual(result["perClass"][1]["precision"], 0.5)


if __name__ == "__main__":
    unittest.main()
