# UzSL release checklist

Use this checklist before any public recognition release. A green local build alone is not a release approval.

## Runtime and privacy

- [ ] Complete [camera smoke test](CAMERA_SMOKE_TEST.md) on supported desktop and mobile browsers with real cameras; log device/browser and pass/fail evidence.
- [ ] Verify camera denial/retry, WebSocket disconnect/reconnect, language switch, repeated signs, hand loss, and history actions on a real browser.
- [ ] Confirm browser traffic contains only the documented 1,662-number landmark payload; no camera image/video is sent or persisted by the collector.
- [ ] Review deployed CORS origins, HTTPS/WSS, health response, logs, secret storage, and access to any checkpoint download URL/token.
- [ ] Measure cold start, model load, memory, inference latency, CPU use, and concurrent connection behavior on the actual hosting plan. Render Free limits and production behavior are documented but not benchmarked here.

## Data and model

- [ ] Confirm checkpoint provenance, use rights, hash, and redistribution terms.
- [ ] Obtain consent and data-use rights appropriate to collection, research, training, and intended distribution.
- [ ] Have a qualified UzSL signer/linguist review the class manifest, glosses, and samples.
- [ ] Validate all exports; inspect recordings and remove malformed, incomplete, or mislabeled segments.
- [ ] Use participant-grouped train/validation/test splits and report overall and per-class precision/recall/F1 plus confusion matrix on held-out participants.
- [ ] Reproduce the complete version history with `--previous-integrity` and review stable participant codes across collections.
- [ ] Review class confusions, minimum and average results across signers, unknown false acceptances and known rejections in [Model Lab](training/README.md#разобрать-ошибки-в-model-lab). Check the false positives from old classes when evaluating precision for new classes. The diagnostic thresholds are uncalibrated and have no effect on serving.
- [ ] Compare 32/16/adaptive windows only on real held-out recordings; preserve the deployed preprocessing and checkpoint contract until evidence supports a reviewed change.
- [ ] Do not enable automatic continuous segmentation until it is evaluated on real, expert-reviewed connected signing that includes repeated signs, transitions, static signs, and non-sign movement.
- [ ] Do not claim accuracy or general sign-language translation without measured, appropriately scoped evidence.

## Build and release operations

- [ ] Run `npm run build`, `npm test`, backend tests, Python syntax checks, and `git diff --check` on the release candidate.
- [ ] Complete accessibility and language review, including error, waiting, and reconnect states.
- [ ] Review third-party/model/data licenses and release notes; verify no local datasets, credentials, experimental checkpoints, or participant identifiers are packaged.
- [ ] Deploy only after the above checks are recorded and reviewed. Deployment is intentionally outside this checklist's implementation task.

Current state: local code and automated checks can be prepared for supervised practical testing. Physical camera QA, production-host measurements, dataset rights review, and participant-held-out accuracy/segmentation evidence remain release gates.
