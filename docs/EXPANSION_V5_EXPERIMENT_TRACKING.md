# SIGNAL Expansion V5 — Experiment Tracking

## Experiment Registry (`src/services/uzslExperimentRegistry.ts`)
Every `UzSLExperimentRecord` (`signal.uzsl.experiment-record`, v1) captures:
- `experimentId`, `experimentVersion`, `pipelineVersion` (`v5.0.0`)
- `datasetVersion`, `datasetSha256`, `vocabularyManifestHash`, `trainingConfigHash`
- `architectureId`, `featureSchemaVersion`, `classManifest`, `randomSeed`
- `executionMode`, `didTrainRealWeights`, `stageStatuses`, `artifactHashes`, `evaluationReportRef`

## Immutability
Calling `finalizeExperimentRecord` freezes the record (`finalized: true`). Any subsequent modification or re-finalization is rejected; changes must create a new `experimentVersion`.
