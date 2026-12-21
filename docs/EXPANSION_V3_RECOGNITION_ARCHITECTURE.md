# SIGNAL Expansion V3 — Recognition Architecture Decision Record (ADR)

## Status
Specification only. Production inference remains unchanged on `baseline-50-v1` (50 classes, 32 frames × 708 features from 1,662 raw landmarks, checkpoint SHA-256 `af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065`).

## Evaluated Scaling Approaches
1. **Single Larger Multiclass Model**: Single forward pass and calibrated softmax, 32×708 compatible, low CPU cost; requires balanced data across all classes and risks softmax dilution at >500 classes.
2. **Hierarchical Classification**: Reduces branching at 1,000+ classes; parent misclassification is unrecoverable and spoken taxonomy may not match UzSL visual structure.
3. **Category-Specific Specialist Models**: Small 20–80 class models ideal for 4 GB RAM CPUs and domain-by-domain collection; high false-positive risk in open-vocabulary signing without OOD gating.
4. **Coarse-to-Fine Recognition**: Shared 32×708 encoder + prototype retrieval + fine reranker; handles confusable pairs well but requires large multi-signer corpora to train generalizable embeddings.
5. **Hybrid General + Specialist Architecture**: Preserves the protected 50-class baseline core while allowing opt-in domain specialist packs; low regression risk and incremental release cadence, requiring explicit pack versioning and OOD calibration.

## Decision & Next Step
No approach is claimed empirically superior without real participant-held-out evaluation data. The machine-readable configuration in `src/services/uzslRecognitionArchitecture.ts` (`signal.uzsl.recognition-architecture`, v1) keeps `runtimeRoutingEnabled: false` until authorized multi-signer datasets are collected and benchmarked offline.
