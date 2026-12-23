"""Offline SIGNAL release gate: check Git index and Pages dist path metadata only."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess


# Exact existing public inputs, not a directory-wide exception for test or data files.
PUBLIC = frozenset({
    "favicon.svg",
    "offline.html",
    "signal-offline-sw.js",
    "licenses/UZB-DICT-WORDS-GPL-3.0.txt",
    "licenses/UZB-DICT-WORDS-NOTICE.txt",
    "licenses/fonts-OFL-1.1.txt",
    "licenses/npm-dependency-notices.txt",
    "licenses/onnxruntime-third-party-notices.txt",
    "licenses/uzsl-research-mit.txt",
    "models/baseline.graph",
    "research/uzsl.graph",
})
PUBLIC_SOURCE = frozenset("public/" + name for name in PUBLIC)
REQUIRED = frozenset({"index.html", "models/baseline.graph", "research/uzsl.graph", "offline.html", "signal-offline-sw.js"})
REVIEWED_METADATA = frozenset({
    ".eslintrc.json", ".github/workflows/deploy.yml", "package.json", "package-lock.json", "tsconfig.json",
    "tsconfig.node.json", "vercel.json",
    "docs/EXPANSION_V7_BATCH_IDS.json",
    "src/data/uzbek-dictionary.json",
    "src/data/uzslBaseline.json", "src/data/uzslDatasetRegistry.json",
    "src/data/uzslClipLayout.json",
    "src/data/uzslExpandedLexicon.json", "src/data/uzslModelRegistry.json",
    "src/data/uzslPilot.json", "src/data/uzslResearch.json",
    "src/data/uzslSemanticRelations.json", "src/data/uzslSourceInventory.json",
    "src/data/uzslTrainingPresets.json",
    "uzsl-service/training/baseline_manifest.v1.json",
    "uzsl-service/training/cau500_access_blocked.json",
    "uzsl-service/training/class_manifest.example.json",
    "uzsl-service/training/vocabulary_expansion_plan.json",
})
PRIVATE_DIRS = frozenset({
    ".git", ".venv", ".venv-train", "venv", "node_modules", "build", "dist",
    "uploads", "recordings", "raw-recordings", "participants", "participant-data",
    "datasets", "private", "private-data", "exports", "checkpoints", "model-experiments",
    "experiments", "__pycache__", ".pytest_cache",
})
CREDENTIAL_DIRS = frozenset({".aws", ".ssh", ".gnupg", ".secrets"})
CREDENTIAL_NAME = re.compile(r"(?:secrets?|credentials?|service[-_]account|id_(?:rsa|ed25519))(?:[._-].*)?$")
CREDENTIAL_SUFFIXES = frozenset({".pem", ".key", ".pfx", ".p12", ".jks", ".keystore", ".kdbx"})
CHECKPOINT_SUFFIXES = frozenset({
    ".pt", ".pth", ".ckpt", ".onnx", ".safetensors", ".tflite", ".weights", ".h5", ".hdf5",
    ".mlmodel", ".bin", ".pb",
})
DATA_SUFFIXES = frozenset({
    ".json", ".jsonl", ".ndjson", ".csv", ".tsv", ".parquet", ".arrow", ".feather",
    ".npy", ".npz", ".pkl", ".pickle", ".sqlite", ".sqlite3", ".db", ".lmdb", ".mat",
    ".xlsx", ".xls", ".ods", ".rds", ".xml", ".yaml", ".yml",
})
RECORDING_SUFFIXES = frozenset({
    ".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".mpg", ".mpeg", ".wav",
    ".mp3", ".ogg", ".m4a", ".flac", ".heic", ".dng", ".raw", ".jpg", ".jpeg", ".png",
    ".webp", ".gif", ".bmp", ".tiff", ".tif", ".avif",
})
ARCHIVE_SUFFIXES = frozenset({".zip", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar"})
# Do not admit a new media file or HTML page merely because Vite fingerprints it.
VITE_ASSET = re.compile(
    r"assets/[A-Za-z0-9@_.-]+-[A-Za-z0-9_-]{8}\.(?:js|mjs|css|woff2?|ttf|wasm)"
)
APP_EXPORT_NAME = re.compile(
    r"signal-(?:backup|uzsl-(?:landmarks|classes|authorization|integrity|pilot))(?:[._-].*)?$"
)
REPORT_NAME = re.compile(
    r"(?:comparison|predictions|integrity|authorization|coverage|dataset|"
    r"research-report|train-report)(?:[._-].*)?$"
)


def private_directory(parts):
    if any(part in CREDENTIAL_DIRS for part in parts):
        return "credential-path"
    if (any(part in PRIVATE_DIRS for part in parts)
            or parts[:2] in (("uzsl-service", "data"), ("uzsl-service", "model"))):
        return "private-directory"
    return None


def file_rule(path, scope):
    lower = tuple(part.casefold() for part in path.split("/"))
    name = lower[-1]
    suffix = PurePosixPath(name).suffix
    violation = private_directory(lower[:-1])
    if violation:
        return violation
    if (name == ".env" or name.startswith(".env.") or CREDENTIAL_NAME.fullmatch(name)
            or suffix in CREDENTIAL_SUFFIXES
            or (name in {".npmrc", ".pypirc", ".netrc", ".git-credentials"} and path != ".npmrc")):
        return "credential-path"
    if suffix == ".map":
        return "sourcemap"
    if (APP_EXPORT_NAME.fullmatch(name)
            or (suffix in DATA_SUFFIXES | {".txt"} and REPORT_NAME.fullmatch(name))):
        return "private-export"
    if suffix in RECORDING_SUFFIXES:
        return "recording-or-image"
    if suffix in CHECKPOINT_SUFFIXES:
        return "checkpoint"
    if suffix in ARCHIVE_SUFFIXES:
        return "archive"
    if suffix in {".log", ".bak", ".old"}:
        return "local-output"

    if scope == "dist":
        if path in PUBLIC or path == "index.html" or VITE_ASSET.fullmatch(path):
            return None
        if suffix in DATA_SUFFIXES:
            return "unreviewed-data"
        return "unknown-release-file"

    if lower[0] == "public":
        return None if path in PUBLIC_SOURCE else "unknown-public-file"
    if path in REVIEWED_METADATA:
        return None
    if suffix in DATA_SUFFIXES or suffix == ".graph":
        return "unreviewed-data"
    return None


def git_output(root, *args):
    # Ignore environment overrides that could select a different repo, index or object store.
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env.update(GIT_OPTIONAL_LOCKS="0", GIT_NO_LAZY_FETCH="1")
    return subprocess.run(["git", "-c", "core.fsmonitor=false", *args],
                          cwd=root, env=env, check=True,
                          capture_output=True, timeout=15).stdout


def index_entries(root):
    if git_output(root, "rev-parse", "--is-inside-work-tree", "--show-prefix").splitlines() != [b"true", b""]:
        raise ValueError("not repository root")
    for entry in git_output(root, "ls-files", "--cached", "--stage", "--full-name", "-z").split(b"\0"):
        if not entry:
            continue
        metadata, path = entry.split(b"\t", 1)
        mode, _, stage = metadata.split()
        if stage != b"0":
            violation = "index-conflict"
        elif mode not in (b"100644", b"100755"):
            violation = "non-regular-entry"
        else:
            violation = None
        yield os.fsdecode(path), violation


def unsafe_link(info):
    return (stat.S_ISLNK(info.st_mode)
            or bool(getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT))


def dist_entries(directory):
    info = directory.lstat()
    if unsafe_link(info) or not stat.S_ISDIR(info.st_mode):
        raise ValueError("dist is not a real directory")
    pending = [(directory, "")]
    while pending:
        parent, relative = pending.pop()
        with os.scandir(parent) as entries:
            for entry in entries:
                path = relative + entry.name
                info = entry.stat(follow_symlinks=False)
                if unsafe_link(info):
                    yield path, "non-regular-entry"
                elif stat.S_ISDIR(info.st_mode):
                    violation = private_directory(tuple(s.casefold() for s in path.split("/")))
                    if violation:
                        yield path, violation
                    else:
                        pending.append((Path(entry.path), path + "/"))
                elif not stat.S_ISREG(info.st_mode):
                    yield path, "non-regular-entry"
                else:
                    yield path, None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--dist", action="store_true", help="also inspect the whole local dist directory")
    parser.add_argument("--show-paths", action="store_true", help="reveal finding paths (local use only)")
    args = parser.parse_args(argv)
    root = Path.cwd()
    checked = {"index": 0}
    findings = {"index": Counter()}
    details = []
    errors = []

    def record(scope, path, rule):
        findings[scope][rule] += 1
        if args.show_paths:
            details.append({"scope": scope, "rule": rule, "path": path})

    def check(scope, entries):
        seen = set()
        for path, override in entries:
            checked[scope] += 1
            rule = override or file_rule(path, scope)
            if rule:
                record(scope, path, rule)
            else:
                seen.add(path)
        return seen

    try:
        check("index", index_entries(root))
    except (OSError, ValueError, subprocess.SubprocessError):
        errors.append("index-unavailable")
    if args.dist:
        checked["dist"] = 0
        findings["dist"] = Counter()
        try:
            seen = check("dist", dist_entries(root / "dist"))
        except (OSError, ValueError):
            errors.append("dist-unavailable")
        else:
            for required in sorted(REQUIRED - seen):
                record("dist", required, "required-public-file-missing")

    status = "incomplete" if errors else "blocked" if any(findings.values()) else "clear"
    report = {"status": status, "checked": checked, "findings": findings, "errors": errors}
    if args.show_paths:
        report["details"] = sorted(details, key=lambda item: (item["scope"], item["path"], item["rule"]))
    print(json.dumps(report, indent=2, sort_keys=True))
    return {"clear": 0, "blocked": 1, "incomplete": 2}[status]


if __name__ == "__main__":
    raise SystemExit(main())
