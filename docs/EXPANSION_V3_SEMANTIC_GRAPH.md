# SIGNAL Expansion V3 — Semantic Graph

## Overview
The Semantic Graph Engine (`src/services/uzslSemanticGraph.ts`) models lexical relationships across SIGNAL's vocabulary using `src/data/uzslSemanticRelations.json`.

## Supported Relationship Types
- `broader` / `narrower` — Directed hierarchical taxonomy (acyclic).
- `related` — General semantic association.
- `synonym_candidate` — Potential lexical synonym requiring Deaf UzSL expert review.
- `homonym` — Identical written form with distinct meanings.
- `contrast` — Antonym or contrasting concept pair.
- `same_category` — Co-hyponyms in the same semantic domain.

## Adding Reviewed Relationships
1. Add an entry to `src/data/uzslSemanticRelations.json` referencing valid concept IDs from `COMPLETE_VOCABULARY`.
2. Specify `origin` (`curated_lexical`, `machine_suggested`, or `expert_reviewed`), `evidence`, `confidence`, `reviewStatus`, and `datasetVersion`.
3. Only set `isSignLanguageVerified: true` and `reviewStatus: "reviewed"` after qualified UzSL linguist/signer verification.
4. Run `npm test` to verify `validateSemanticGraph` reports zero invalid references, duplicate edges, self-references, contradictory pairs, or hierarchy cycles.
