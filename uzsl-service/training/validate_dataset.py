"""Validate a consented landmark export against a human-reviewed class manifest."""

import argparse
import json
from pathlib import Path

from .data import load_json, validate_inputs
from .dataset_integrity import (
    build_dataset_integrity,
    verify_dataset_integrity_manifest,
)


def _load_json(path: Path):
    with path.open(encoding="utf-8") as source:
        return json.load(source)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", type=Path)
    parser.add_argument("class_manifest", type=Path)
    parser.add_argument("--integrity-manifest", type=Path, default=None)
    parser.add_argument("--authorization", type=Path, default=None)
    parser.add_argument("--identity-manifest", type=Path, default=None)
    parser.add_argument("--dataset-id", default="uzsl-cli-validation")
    parser.add_argument("--dataset-version", default="0.0.0")
    args = parser.parse_args()
    dataset = load_json(args.dataset)
    manifest = load_json(args.class_manifest)
    errors = validate_inputs(dataset, manifest)

    if args.integrity_manifest is not None:
        integrity_manifest = _load_json(args.integrity_manifest)
        errors.extend(verify_dataset_integrity_manifest(integrity_manifest))
        if args.authorization is not None or args.identity_manifest is not None:
            # Strictly re-derive the manifest from the dataset and compare.
            authorization = (
                _load_json(args.authorization)
                if args.authorization is not None
                else {"sources": [], "permissions": [], "consents": []}
            )
            identity_manifest = (
                _load_json(args.identity_manifest)
                if args.identity_manifest is not None
                else integrity_manifest.get("classManifest")
            )
            result = build_dataset_integrity(
                {
                    "schema": "signal.uzsl.dataset-integrity-input",
                    "schemaVersion": 1,
                    "datasetId": integrity_manifest.get("datasetId", args.dataset_id),
                    "datasetVersion": integrity_manifest.get("datasetVersion", args.dataset_version),
                    "dataset": dataset,
                    "classManifest": identity_manifest,
                    "authorization": authorization,
                    "synthetic": integrity_manifest.get("synthetic", False),
                }
            )
            if not result["ok"]:
                errors.extend(result["errors"])
            elif result["manifest"]["manifestSha256"] != integrity_manifest.get("manifestSha256"):
                errors.append("Supplied integrity manifest does not match the dataset content")

    if errors:
        print("Dataset validation failed:")
        for error in errors:
            print(f"- {error}")
        raise SystemExit(1)
    utterances = dataset["utterances"]
    segment_count = sum(len(item["segments"]) for item in utterances)
    print(f"Valid: {len(utterances)} utterances, {segment_count} labelled segments, "
          f"{len({item['participantId'] for item in utterances})} participants, "
          f"{len(manifest['classes'])} reviewed classes")


if __name__ == "__main__":
    main()
