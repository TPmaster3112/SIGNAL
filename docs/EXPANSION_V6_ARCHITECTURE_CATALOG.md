# SIGNAL Expansion V6 — Architecture Catalog

## Experimental Architecture Families (`src/services/uzslScalableArchitecture.ts`)
1. **Flat Multiclass Classifier (`flat_classifier`)**: Dense N-class head on 32×708 features; simple calibration at 50–500 classes, requires full retraining for expansion.
2. **Hierarchical Classifier (`hierarchical_classifier`)**: Coarse root + fine leaf heads; requires sign-verified hierarchy metadata (currently incomplete).
3. **Embedding-Based Retrieval (`embedding_retrieval`)**: L2-normalized sequence encoder + cosine prototype bank; supports incremental enrollment but requires large multi-signer metric-learning data.
4. **Hybrid Hierarchical + Embedding (`hybrid_hierarchical_embedding`)**: Preserves 50-class core + sharded prototype packs; lowest regression risk and highest orchestration complexity.

All 4 entries are **specifications and software interfaces only** (`status: 'experimental_specification'`, `runtimeRoutingEnabled: false`).
