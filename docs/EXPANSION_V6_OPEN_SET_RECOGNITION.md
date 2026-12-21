# SIGNAL Expansion V6 — Open-Set Recognition

## Unknown-Class Architecture (`src/services/uzslScalableArchitecture.ts`)
- `createDefaultOpenSetConfig` provides a `proposed_default_uncalibrated` configuration (`proposedConfidenceThreshold: 0.75`, `proposedMarginThreshold: 0.15`) with `isThresholdCalibrated: false` and `productionConnected: false`.
- `createEmptyRejectionEvaluationReport` returns `hasRealHeldOutData: false` and `null` metrics until real held-out open-set UzSL recordings are evaluated.
- Experimental rejection logic is strictly disconnected from production inference.
