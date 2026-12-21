import unittest

from training.compare_models import class_metrics


class ModelComparisonMetricTests(unittest.TestCase):
    def test_macro_f1_counts_missed_supported_classes_as_zero(self):
        metrics = class_metrics(["a", "b", "b"], ["a", "a", "outside_vocab"], ["a", "b"])
        self.assertAlmostEqual(metrics["accuracy"], 1 / 3)
        self.assertAlmostEqual(metrics["perClass"]["b"]["f1"], 0.0)
        self.assertAlmostEqual(metrics["macroF1"], 1 / 3)
        self.assertEqual(metrics["confusionMatrix"]["labels"], ["a", "b", "outside_scored_labels"])
        self.assertEqual(metrics["confusionMatrix"]["rowsActualColumnsPredicted"], [[1, 0, 0], [1, 0, 1]])

    def test_macro_f1_ignores_classes_absent_from_the_test_partition(self):
        metrics = class_metrics(["a"], ["a"], ["a", "b"])
        self.assertEqual(metrics["macroF1"], 1.0)
        self.assertIsNone(metrics["perClass"]["b"]["f1"])


if __name__ == "__main__":
    unittest.main()
