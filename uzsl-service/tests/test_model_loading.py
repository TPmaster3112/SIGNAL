import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backend.main as inference_api  # noqa: E402


class ModelLoadingTests(unittest.TestCase):
    def test_corrupt_existing_baseline_fails_closed_without_replacing_it(self):
        with tempfile.TemporaryDirectory() as directory:
            checkpoint = Path(directory) / "best_model.pth"
            checkpoint.write_bytes(b"corrupt checkpoint")
            original = checkpoint.read_bytes()
            with patch.object(inference_api, "WEIGHTS", checkpoint):
                with self.assertRaisesRegex(RuntimeError, "SHA-256"):
                    inference_api.ensure_model()
            self.assertEqual(checkpoint.read_bytes(), original)

    def test_missing_baseline_without_url_reports_configuration_error(self):
        with tempfile.TemporaryDirectory() as directory:
            checkpoint = Path(directory) / "best_model.pth"
            with patch.object(inference_api, "WEIGHTS", checkpoint), patch.dict(
                "os.environ", {"MODEL_DOWNLOAD_URL": ""}
            ):
                with self.assertRaisesRegex(RuntimeError, "MODEL_DOWNLOAD_URL"):
                    inference_api.ensure_model()
            self.assertFalse(checkpoint.exists())


if __name__ == "__main__":
    unittest.main()
