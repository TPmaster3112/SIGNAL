export interface UzSLTrainingConfig {
  schema: 'signal.uzsl.training-config';
  schemaVersion: 1;
  configId: string;
  configVersion: string;
  name: string;
  datasetVersion: string;
  vocabularyManifestVersion: string;
  architectureId: string;
  inputFeatureSchema: 'mediapipe-holistic-1662-to-32x708-v1';
  sequenceLength: 32;
  featureDimensions: 708;
  rawVectorSize: 1662;
  classManifest: string[];
  numClasses: number;
  splits: {
    strategy: 'participant_separated';
    trainRatio: number;
    validationRatio: number;
    testRatio: number;
    allowParticipantLeakage: false;
  };
  randomSeed: number;
  batchSize: number;
  learningRate: number;
  maxEpochs: number;
  earlyStopping: {
    enabled: boolean;
    patience: number;
    monitor: 'val_macro_f1' | 'val_accuracy';
  };
  optimizer: {
    name: 'AdamW' | 'Adam' | 'SGD';
    weightDecay: number;
  };
  evaluationMetrics: string[];
  hardwareProfile: 'cpu-low-resource' | 'cpu-standard' | 'gpu-offline';
  outputArtifactPrefix: string;
}
