# SIGNAL Expansion V4 — Evaluation Framework

## Validation Rules (`src/services/uzslEvaluation.ts`)
- Distinguishes `train`, `validation`, `held_out_test`, and `cross_participant` splits.
- Rejects `train` or `validation` reports when `requireHeldOutSplit: true` is enforced for model approval.
- Validates `[0, 1]` bounds for `accuracy`, `macroPrecision`, `macroRecall`, `macroF1`, and `unknownRejectionRate`.
- Validates square non-negative integer `confusionMatrix` dimensions against `numClasses`.
- Never fabricates metrics when real predictions are unavailable.
