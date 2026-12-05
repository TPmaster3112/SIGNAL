export type ModelFramework = 'tensorflowjs' | 'onnx' | 'websocket';

export interface ModelInputConfig {
  type: 'landmarks' | 'video' | 'raw';
  landmarkCount?: number;
  landmarkDimensions?: number;
  sequenceLength?: number;
  channels?: number;
  width?: number;
  height?: number;
  fps?: number;
}

export interface ModelOutputConfig {
  type: 'classification' | 'sequence';
  classes: string[];
  confidenceThreshold?: number;
}

export interface PretrainedModelConfig {
  id: string;
  name: string;
  languageCode: string;
  languageName: string;
  framework: ModelFramework;
  version: string;
  description: string;
  input: ModelInputConfig;
  output: ModelOutputConfig;
  modelUrl: string;
  weightsUrl?: string;
  metadataUrl?: string;
  license: string;
  licenseUrl?: string;
  author?: string;
  sourceUrl?: string;
  requiresBothHands?: boolean;
  tags?: string[];
  enabled: boolean;
}

export interface LoadedModel {
  config: PretrainedModelConfig;
  model: any;
  backend: 'tfjs' | 'onnx' | 'websocket';
  predict: (input: any) => Promise<ModelPrediction>;
  dispose: () => Promise<void>;
}

export interface ModelPrediction {
  label: string;
  confidence: number;
  allScores?: Array<{ label: string; confidence: number }>;
  rawOutput?: any;
}

export interface ModelRegistry {
  models: PretrainedModelConfig[];
  getModel: (id: string) => PretrainedModelConfig | undefined;
  getModelsByLanguage: (languageCode: string) => PretrainedModelConfig[];
  getEnabledModels: () => PretrainedModelConfig[];
  addModel: (model: PretrainedModelConfig) => void;
  removeModel: (id: string) => void;
  updateModel: (id: string, updates: Partial<PretrainedModelConfig>) => void;
}
