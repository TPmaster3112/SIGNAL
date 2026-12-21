# SIGNAL Expansion V4 — Overview

## Purpose
Expansion V4 provides the dataset management, reproducible training configuration, job lifecycle, model registry, evaluation validation, and safe promotion infrastructure required to scale SIGNAL beyond the protected 50-class baseline (`af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065`).

## Implemented vs. Future Offline Infrastructure
- **Implemented now**: TypeScript & Python validators, versioned Dataset Registry (`src/services/uzslDatasetRegistry.ts`), CPU-friendly Training Config presets (`src/services/uzslTrainingConfig.ts`), dry-run-safe Job Manager (`src/services/uzslTrainingJob.ts`), Model Registry (`src/services/uzslModelRegistry.ts`), Evaluation validator (`src/services/uzslEvaluation.ts`), Safe Promotion manifest generator (`src/services/uzslModelPromotion.ts`), and `/model-lab` UI (`src/pages/UzSLModelLabPage.tsx`).
- **Requires future offline infrastructure**: Actual multi-participant landmark recordings and offline GPU/CPU PyTorch training runs (`uzsl-service/training/train.py`).
