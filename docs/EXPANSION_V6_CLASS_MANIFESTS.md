# SIGNAL Expansion V6 — Scalable Class Manifests

## Capabilities (`src/services/uzslScalableClassManifest.ts`)
- Preserves the exact 50 production classes (`0..49`, `approvalStatus: 'baseline_trained'`) as an immutable prefix.
- Separates `baseline_trained`, `validated_trainable`, `linguistically_reviewed`, `expansion_candidate`, and `dictionary_only`.
- Enforces `trainable: false` for `dictionary_only` and `expansion_candidate` concepts.
- Computes deterministic `manifestSha256` digests and supports version comparison (`compareScalableManifests`) for added/removed classes, index shifts, and baseline prefix compatibility.
