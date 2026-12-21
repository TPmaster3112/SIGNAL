# SIGNAL Expansion V3.1 — Overview

## Purpose
Expansion V3.1 hardens end-to-end integration across V1 (vocabulary & dictionary), V2 (prioritization, quality checks, readiness stages, batch manifests), and V3 (semantic graph, lexical clustering, gesture documentation schema, recognition architecture spec, collection task preparation), while cutting initial frontend bundle weight by over 93%.

## Key Additions
- **Safe JSON & CSV Boundary Hardening** (`src/services/uzslJsonIo.ts`, `src/services/uzslLexicon.ts`, `src/services/uzslCollectionTaskGenerator.ts`) — File size/type checks, malformed JSON rejection, schema validation, and CSV formula-injection neutralization.
- **Connected User Workflows** (`DictionaryPage.tsx`, `ExpansionDashboardPage.tsx`, `UzSLCollectionTasksPage.tsx`) — Cross-route deep-linking (`?concept=...&tab=...`), candidate modal semantic/cluster previews, interactive Gesture Record JSON validator/exporter, and Collection Task JSON import/validator.
- **Route-Level Code Splitting** (`src/App.tsx`) — `React.lazy` + `Suspense` splits heavy ML/recognition and lexicon chunks out of the main entry bundle.
- **Reproducible Baseline Verifier** (`uzsl-service/training/verify_production_baseline.py`) — Standard-library Python script verifying all 50-class production invariants without PyTorch.
