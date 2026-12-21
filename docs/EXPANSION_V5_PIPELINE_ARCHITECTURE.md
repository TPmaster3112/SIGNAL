# SIGNAL Expansion V5 — Pipeline Architecture

## 12-Stage Pipeline (`src/services/uzslTrainingPipeline.ts`)
1. `dataset_verification`
2. `dataset_manifest_resolution`
3. `vocabulary_class_index_verification`
4. `feature_schema_verification` (`1662` → `32 × 708`)
5. `participant_split_verification` (`participant_separated`, `allowParticipantLeakage: false`)
6. `training_config_validation`
7. `resource_estimation` (`isEstimate: true`, `local4GbTrainingAllowed: false`)
8. `training_execution_adapter` (`dry_run`, `offline_worker`, `future_remote_worker`)
9. `checkpoint_artifact_validation`
10. `evaluation` (held-out participant evaluation)
11. `experiment_report_generation`
12. `model_registry_integration`

## Execution Adapters
- `dry_run`: Runs preflight validation and resource estimation only (`didTrainRealWeights: false`).
- `offline_worker`: Executes via an external offline Python worker (`uzsl-service/training/train.py`); reports `blocked` when no worker is configured.
- `future_remote_worker`: Documented extension point only; no remote service is active.
