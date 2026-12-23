"""Inspect one browser export or a directory of exports before offline UzSL training."""
import argparse
from pathlib import Path

from .data import load_json, validate_inputs
from .split_history import add_history_argument, read_history
from .dataset_integrity import build_dataset_integrity, verify_dataset_integrity_manifest
from .intake import (authorize, match_manifest, coverage, identity_for, read_exports,
                     review_template, save_private)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("class_manifest", type=Path)
    add_history_argument(parser)
    parser.add_argument("--seed", type=int, default=1729)
    parser.add_argument("--authorization", type=Path)
    parser.add_argument("--identity-manifest", type=Path)
    parser.add_argument("--coverage", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--review-template", type=Path)
    mode.add_argument("--write-integrity", type=Path)
    mode.add_argument("--integrity-manifest", type=Path)
    args = parser.parse_args()
    if bool(args.authorization) != bool(args.write_integrity or args.integrity_manifest):
        parser.error("Use --authorization with either --write-integrity or --integrity-manifest")
    try:
        if args.previous_integrity and not (args.coverage or args.review_template or args.authorization):
            parser.error("Use --previous-integrity with coverage, review or authorization")
        history = read_history(args.previous_integrity, args.seed)
        classes = load_json(args.class_manifest)
        if args.identity_manifest and load_json(args.identity_manifest) != identity_for(classes):
            parser.error("Identity manifest differs from the reviewed class manifest")
        dataset = read_exports(args.dataset, classes, history=history)
        if args.coverage:
            save_private(args.coverage, coverage(dataset, classes, args.seed, history=history))
        if args.review_template:
            identity_for(classes)
            save_private(args.review_template, review_template(dataset, classes, args.seed, history=history))
            print("Pending local review template only. No training authorized.")
            return
        if not args.authorization:
            if args.coverage:
                print("Aggregate coverage only. No training authorized.")
                return
            errors = validate_inputs(dataset, classes)
            if errors:
                parser.error("; ".join(errors[:8]))
            print("Structure checked only. No authorization or training eligibility established.")
            return
        review = load_json(args.authorization)
        expected = load_json(args.integrity_manifest) if args.integrity_manifest else None
        if isinstance(expected, dict) and expected.get("synthetic") is True:
            if args.previous_integrity:
                parser.error("Synthetic fixtures cannot use previous integrity records")
            # Keep offline fixture validation available. Training has no synthetic path.
            errors = verify_dataset_integrity_manifest(expected)
            errors.extend(validate_inputs(dataset, classes))
            if not errors:
                built = build_dataset_integrity({
                    "schema": "signal.uzsl.dataset-integrity-input", "schemaVersion": 1,
                    "datasetId": expected["datasetId"], "datasetVersion": expected["datasetVersion"],
                    "dataset": dataset, "classManifest": expected["classManifest"],
                    "authorization": review, "synthetic": True,
                })
                errors.extend(built["errors"])
                if built.get("manifest") != expected:
                    errors.append("Synthetic fixture content mismatch")
            if errors:
                print("Dataset validation failed:", *errors, sep="\n")
                raise SystemExit(1)
            print("Valid: synthetic fixture only. Not authorized for training.")
            return
        prepared = authorize(dataset, classes, review, args.seed, history=history)
        if args.write_integrity:
            save_private(args.write_integrity, prepared.integrity)
        else:
            match_manifest(prepared, expected)
        print(f"Verified {prepared.integrity['sampleCount']} segments across "
              f"{prepared.integrity['participantCount']} participants. "
              f"Manifest SHA-256: {prepared.integrity['manifestSha256']}")
    except (OSError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
