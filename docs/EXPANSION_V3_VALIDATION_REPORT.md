# SIGNAL Expansion V3 — Validation Report

## Baseline Integrity
- **Production classes**: 50 (exact IDs and indices `0..49` preserved across `uzslVocabulary.ts`, `uzslInference.ts`, `backend/config.py`, and `baseline_manifest.v1.json`).
- **Checkpoint SHA-256**: `af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065` (unchanged).
- **Production inference**: Unmodified; no expansion candidate is enabled for recognition.

## What Remains Unverified
- All 472 `expansion_candidate` and 860 `dictionary` concepts lack Deaf UzSL signer/linguist gloss verification and phonological gesture documentation.
- All curated and machine-suggested semantic graph relations have `isSignLanguageVerified: false`.
- Lexical clusters represent written text/translation similarity only, not visual or physical sign similarity.
- Zero new multi-participant landmark recordings have been collected for expanded classes.
