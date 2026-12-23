"""End-to-end tests; all repository files below are synthetic and disposable."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_release_artifacts.py"


class ReleaseGateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.git("init", "--quiet")

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.root, check=True,
                              capture_output=True, text=True).stdout.strip()

    def file(self, name, *, stage=False):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("synthetic fixture content", encoding="utf-8")
        if stage:
            self.git("add", "-f", "--", name)
        return path

    def gate(self, *args, expected=0):
        result = subprocess.run([sys.executable, str(SCRIPT), *args], cwd=self.root,
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, expected, result.stderr or result.stdout)
        self.assertEqual(result.stderr, "")
        return json.loads(result.stdout), result.stdout

    def valid_dist(self):
        for path in ("index.html", "models/baseline.graph", "research/uzsl.graph",
                     "offline.html", "signal-offline-sw.js",
                     "licenses/fonts-OFL-1.1.txt", "assets/index-aBc123_-.js",
                     "assets/ort-wasm-simd-threaded-aBc123_-.mjs"):
            self.file("dist/" + path)

    def test_intentional_manifests_and_public_assets_can_pass(self):
        for path in ("src/data/uzslBaseline.json", "src/data/uzslResearch.json",
                     "uzsl-service/training/class_manifest.example.json", "public/models/baseline.graph",
                     "public/research/uzsl.graph", "tests/test_login.py",
                     "docs/DATASET_ACCESS_CAU_500.md", "uzsl-service/training/comparison_summary.py"):
            self.file(path, stage=True)
        self.valid_dist()
        report, _ = self.gate("--dist")
        self.assertEqual(report["status"], "clear")
        self.assertEqual(report["checked"], {"index": 8, "dist": 8})

    def test_reviewed_clip_layout_metadata_only(self):
        self.file("src/data/uzslClipLayout.json", stage=True)
        report, _ = self.gate()
        self.assertEqual(report["status"], "clear")
        self.file("src/data/uzslClipLayout-copy.json", stage=True)
        report, _ = self.gate(expected=1)
        self.assertEqual(report["findings"]["index"], {"unreviewed-data": 1})

    def test_only_reviewed_dependency_notices_are_allowed(self):
        self.valid_dist()
        for path in ("licenses/npm-dependency-notices.txt",
                     "licenses/onnxruntime-third-party-notices.txt"):
            self.file("public/" + path, stage=True)
            self.file("dist/" + path)
        report, _ = self.gate("--dist")
        self.assertEqual(report["status"], "clear")
        self.file("public/licenses/unreviewed-notice.txt", stage=True)
        self.file("dist/licenses/unreviewed-notice.txt")
        report, _ = self.gate("--dist", expected=1)
        self.assertEqual(report["findings"]["index"], {"unknown-public-file": 1})
        self.assertEqual(report["findings"]["dist"], {"unknown-release-file": 1})

    def test_offline_static_files_are_exactly_allowlisted(self):
        self.valid_dist()
        for path in ("offline.html", "signal-offline-sw.js"):
            self.file("public/" + path, stage=True)
        report, _ = self.gate("--dist")
        self.assertEqual(report["status"], "clear")
        self.file("public/other-offline.html", stage=True)
        self.file("dist/other-offline.html")
        report, _ = self.gate("--dist", expected=1)
        self.assertEqual(report["findings"]["index"], {"unknown-public-file": 1})
        self.assertEqual(report["findings"]["dist"], {"unknown-release-file": 1})

    def test_tracked_forbidden_types_and_unknown_json_are_blocked_without_paths(self):
        for path in ("captures/real-name.mov", "public/backup-PRIVATE.zip",
                     "uzsl-service/data/ordinary.txt", "src/demo.safetensors",
                     "src/media/participant-photo.jpeg", "private-person.json",
                     "src/.env.production", "public/assets/debug.js.map",
                     "signal-uzsl-landmarks-SENSITIVE.txt", "comparison.json", "tests/fixture.json",
                     "src/data/uzslBaseline-copy.json", "build/release.txt"):
            self.file(path, stage=True)
        report, stdout = self.gate(expected=1)
        self.assertEqual(report["findings"]["index"], {
            "archive": 1, "checkpoint": 1, "credential-path": 1, "private-directory": 2,
            "private-export": 2, "recording-or-image": 2, "sourcemap": 1, "unreviewed-data": 3,
        })
        for canary in ("PRIVATE", "CANARY", "real-name", "SENSITIVE", "private-person", "synthetic fixture content"):
            self.assertNotIn(canary, stdout)

    def test_allowlist_has_no_directory_or_case_override(self):
        self.file("public/models/baseline-copy.graph", stage=True)
        self.file("src/data/UzslBaseline.json", stage=True)
        report, _ = self.gate(expected=1)
        self.assertEqual(report["findings"]["index"], {"unknown-public-file": 1, "unreviewed-data": 1})

    def test_ignored_untracked_files_are_out_of_scope_but_dist_sees_everything(self):
        self.file(".gitignore").write_text("*.png\n", encoding="utf-8")
        self.git("add", "--", ".gitignore")
        self.file("local/logins.png")
        self.valid_dist()
        self.file("dist/assets/private.png")
        self.file("dist/config.json")
        self.file("dist/.git/objects/object")
        self.file("dist/assets/index-aBc123_-.js.map")
        report, _ = self.gate()
        self.assertEqual(report["checked"], {"index": 1})
        report, _ = self.gate("--dist", expected=1)
        self.assertEqual(report["findings"]["dist"], {
            "private-directory": 1, "recording-or-image": 1, "sourcemap": 1, "unreviewed-data": 1,
        })

    def test_index_only_checks_staged_path_and_rejects_symlink_without_reading_target(self):
        raw = self.file("target.txt").read_bytes()
        blob = subprocess.run(["git", "hash-object", "-w", "--stdin"], cwd=self.root, input=raw,
                              capture_output=True, check=True).stdout.decode().strip()
        self.git("update-index", "--add", "--cacheinfo", f"120000,{blob},docs/innocent.txt")
        report, _ = self.gate("--show-paths", expected=1)
        self.assertEqual(report["findings"]["index"], {"non-regular-entry": 1})
        self.assertEqual(report["details"], [{"scope": "index", "rule": "non-regular-entry",
                                               "path": "docs/innocent.txt"}])

    def test_dist_symlink_is_blocked_and_never_traversed(self):
        self.valid_dist()
        target = self.file("outside/private-synthetic.wav").parent
        try:
            (self.root / "dist/escape").symlink_to(target, target_is_directory=True)
        except OSError:
            self.skipTest("No symlink privileges")
        report, _ = self.gate("--dist", expected=1)
        self.assertEqual(report["findings"]["dist"], {"non-regular-entry": 1})

    def test_missing_dist_cannot_be_reported_as_checked(self):
        self.file("package.json", stage=True)
        report, _ = self.gate("--dist", expected=2)
        self.assertEqual(report["status"], "incomplete")
        self.assertEqual(report["errors"], ["dist-unavailable"])

    def test_empty_dist_is_not_a_release_artifact(self):
        (self.root / "dist").mkdir()
        report, _ = self.gate("--dist", expected=1)
        self.assertEqual(report["findings"]["dist"], {"required-public-file-missing": 5})

    @unittest.skipIf(sys.platform == "win32", "Windows filenames cannot contain tabs")
    def test_visible_names_are_json_escaped_by_opt_in(self):
        weak_name = "raw_canary\tname.mp4"
        self.file(weak_name, stage=True)
        report, stdout = self.gate("--show-paths", expected=1)
        self.assertNotIn(weak_name, stdout)
        self.assertEqual(report["details"][0]["path"], weak_name)


if __name__ == "__main__":
    unittest.main()
