export type UzSLTrainingJobStatus =
  | 'draft'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'rejected';

export interface UzSLTrainingJob {
  schema: 'signal.uzsl.training-job';
  schemaVersion: 1;
  jobId: string;
  executionMode: 'dry_run' | 'offline_worker';
  didTrainRealWeights: false | boolean;
  datasetVersion: string;
  configId: string;
  configVersion: string;
  architectureId: string;
  classManifest: string[];
  randomSeed: number;
  environment: {
    hardwareProfile: string;
    runner: string;
  };
  startedAt: string | null;
  endedAt: string | null;
  status: UzSLTrainingJobStatus;
  statusReason?: string;
  outputArtifactRef: string | null;
  logsRef: string | null;
  validationReportRef: string | null;
}
