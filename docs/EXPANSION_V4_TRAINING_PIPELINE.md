# SIGNAL Expansion V4 — Training Pipeline

## Configuration Engine (`src/services/uzslTrainingConfig.ts`)
- Enforces `1662` raw landmarks → `32` frames × `708` features.
- Enforces `splits.strategy === 'participant_separated'` and `allowParticipantLeakage === false`.
- Enforces the exact 50-class baseline prefix and rejects dictionary-only or unapproved classes.
- Ships CPU-friendly presets in `src/data/uzslTrainingPresets.json` (`cpu-baseline-50-repro`, `cpu-hybrid-pack-template`).

## Job Lifecycle (`src/services/uzslTrainingJob.ts`)
`draft` → `queued` → `running` → `completed` (or terminal `failed`, `cancelled`, `rejected`).
- `dry_run` jobs set `didTrainRealWeights: false` and are explicitly blocked from transitioning to `completed`.
- Python validators in `uzsl-service/training/registry_validators.py` enforce identical constraints using standard-library Python only.
