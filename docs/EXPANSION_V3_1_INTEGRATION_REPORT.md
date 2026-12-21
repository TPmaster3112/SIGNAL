# SIGNAL Expansion V3.1 — Integration Report

## Completed Integration Workflows
1. **Dictionary → Expansion**: Word detail modal in `/dictionary` (`DictionaryPage.tsx`) links directly to `/expansion?concept=<id>&tab=semantic_graph`. Dictionary-only concepts remain clearly badged and never appear as trained classes.
2. **Expansion Candidate → Semantic Graph & Clusters**: Candidate detail modal in `/expansion` (`ExpansionDashboardPage.tsx`) displays Semantic Graph neighbors and `lexical_only` cluster memberships, with direct tab navigation buttons. Undocumented concepts display an accurate empty state explaining that relationships require evidence.
3. **Gesture Documentation**: `Imo-ishora hujjatlari` tab in `/expansion` supports inspecting any concept's `UzSLGestureRecord`, viewing documented vs. missing fields, exporting JSON, and safely importing/validating `UzSLGestureRecord` JSON files.
4. **Collection Task Preparation**: `/collection-tasks` (`UzSLCollectionTasksPage.tsx`) generates blank JSON/CSV manifests, enforces `linguisticReviewSatisfied && consentGateSatisfied` before `isCollectionReady` can be `true`, and validates imported `.json` manifests via `readAndValidateJsonFile`.

## Fixed Issues & Validation Hardening
- Neutralized spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) in `exportCollectionTasksAsCsv`.
- Added `validateVocabularyArray` in `uzslLexicon.ts` and `readAndValidateJsonFile` / `parseAndValidateJsonString` in `uzslJsonIo.ts` (5 MB limit, `.json` check, malformed JSON handling).
- Tightened `data_collection_ready` in `uzslExpansionEngine.ts` to require `linguistReviewerId` and `glossApproved=true` in addition to `collectionManifestId`.
- Added `useSearchParams` deep-linking between `/dictionary` and `/expansion`.

## Readiness-Stage Rules
Stages advance strictly sequentially:
`dictionary` → `expansion_candidate` → `linguistic_review_pending` → `linguistically_reviewed` → `data_collection_ready` → `dataset_ready` → `evaluation_ready` → `validated`.
Linguistic review, gesture documentation, collection authorization, dataset completeness, and model evaluation remain tracked as 6 separate readiness metrics.
