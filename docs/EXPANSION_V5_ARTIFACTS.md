# SIGNAL Expansion V5 — Artifacts

## Artifact Manifests (`validateArtifactManifest`, `uzsl-service/training/pipeline_v5.py`)
Supports `checkpoint`, `training_log`, `evaluation_report`, `config_snapshot`, and `dataset_manifest`.
Validates:
- Non-empty `artifactId`, `pathOrRef`, `format`
- Positive integer `sizeBytes`
- 64-character hex `sha256`
- `classCount` alignment for checkpoints
- `compatibilityStatus !== 'invalid'`

No fake weights or placeholder checkpoints are generated.
