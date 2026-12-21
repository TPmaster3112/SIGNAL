# SIGNAL Expansion V5 — Reproducibility

## Deterministic Hashing (`src/services/uzslHash.ts` & `uzsl-service/training/pipeline_v5.py`)
- `canonicalJsonStringify` sorts object keys deterministically and computes standard SHA-256 (`sha256Hex`).
- Both TypeScript (`hashCanonicalObject`) and Python (`canonical_json_hash`) produce identical 64-char SHA-256 digests for the same canonical JSON inputs.

## Reproducibility Comparison
`compareExperimentReproducibility(expA, expB)` reports exact differences across `pipelineVersion`, `datasetVersion`, `datasetSha256`, `vocabularyManifestHash`, `trainingConfigHash`, `architectureId`, `featureSchemaVersion`, `randomSeed`, `executionMode`, and `classManifest`.
