# SIGNAL Expansion V3 — Overview

## Purpose
Expansion V3 builds the semantic, linguistic-documentation, collection-preparation, and future recognition architecture layers on top of SIGNAL's V1 vocabulary (1,410 curated entries) and V2 Expansion Engine (prioritization, quality checks, readiness stages, batch manifests).

## Protected Production Baseline
- **Model**: `baseline-50-v1` (50 isolated/dynamic UzSL classes)
- **Checkpoint SHA-256**: `af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065`
- **Input Contract**: 1,662 raw MediaPipe Holistic landmarks → 32 frames × 708 features
- **Invariant**: Production inference, WebSocket protocol, and the 50 baseline class IDs/order (`0..49`) remain completely unchanged.

## V3 Components & Interactions
1. **Semantic Graph Engine** (`src/types/uzslSemanticGraph.ts`, `src/services/uzslSemanticGraph.ts`, `src/data/uzslSemanticRelations.json`) — Models lexical relationships (`broader`, `narrower`, `related`, `synonym_candidate`, `homonym`, `contrast`, `same_category`) with strict separation from sign-language equivalence.
2. **Lexical Clustering** (`src/services/uzslConceptClustering.ts`) — Deterministic text-based clustering (`text_similarity`, `normalized_spelling`, `translation_similarity`, `semantic_relation`) explicitly labeled as `lexical_only`.
3. **Future Gesture Record Schema** (`src/types/uzslGestureRecord.ts`, `src/services/uzslGestureRecord.ts`) — Metadata-only schema for future expert-reviewed phonological annotations without inventing descriptions or storing raw video/biometrics.
4. **Scalable Recognition Architecture** (`src/services/uzslRecognitionArchitecture.ts`, `docs/EXPANSION_V3_RECOGNITION_ARCHITECTURE.md`) — Evaluates 5 future scaling architectures and exports a versioned configuration spec (`signal.uzsl.recognition-architecture`).
5. **Collection Task Generator** (`src/types/uzslCollectionTask.ts`, `src/services/uzslCollectionTaskGenerator.ts`, `src/pages/UzSLCollectionTasksPage.tsx`) — Generates blank JSON/CSV collection task sheets gated by linguistic review and explicit consent prerequisites.
6. **Expansion Dashboard V3** (`src/pages/ExpansionDashboardPage.tsx`, route `/expansion`) — Extends V2 with 6 independent readiness metrics and 5 new tabs (`Semantik graf`, `Leksik klasterlar`, `Imo-ishora hujjatlari`, `Tanish arxitekturasi`, `Yig‘ish tayyorligi`).

## What Must Happen Before Training
1. Deaf UzSL signers/linguists review candidate concepts, confirm glosses, and document phonological/regional variants.
2. Explicit informed consent (and guardian/school approval for minors) is obtained.
3. Multi-participant MediaPipe Holistic landmark recordings (≥3 participants, recommended 10+, ≥15 segments/class) are collected via `/uzsl-data` and validated with `validate_dataset.py`.
4. Offline training and participant-held-out comparison are run against the 50-class baseline before any candidate checkpoint is promoted.
