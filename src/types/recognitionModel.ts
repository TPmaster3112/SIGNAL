/**
 * SignSpeak UZ - Recognition Module Interface
 * Unified interface for all recognition models (alphabet, words, personal)
 */

export type VocabularyType = 'alphabet' | 'words' | 'continuous' | 'personal';
export type RecognitionFramework = 'browser' | 'remote' | 'custom';

export interface VocabularyItem {
  id: string;
  label: string;
  meaning?: string;
  category?: string;
  metadata?: Record<string, any>;
}

export interface RecognitionLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface RecognitionInput {
  landmarks?: RecognitionLandmark[][];
  holistic?: number[];
  frames?: any[];
  timestamp: number;
}

export interface RecognitionResult {
  prediction: string | null;
  confidence: number;
  alternatives?: Array<{ label: string; confidence: number }>;
  timestamp: number;
  modelId: string;
}

export interface ModelCapabilities {
  requiresBothHands: boolean;
  supportsRealTime: boolean;
  supportsSequence: boolean;
  minSamples?: number;
}

export interface ModelMetadata {
  id: string;
  name: string;
  description: string;
  version: string;
  language: string;
  vocabularySize: number;
  vocabularyType: VocabularyType;

  provenance: string;
  license?: string;
  created: string;
}

export interface ModelRequirements {
  inputType: 'landmarks' | 'holistic' | 'frames';
  inputDimensions: number;
  sequenceLength?: number;
  normalizationRequired: boolean;
}

export type ModelState = 'uninitialized' | 'initializing' | 'ready' | 'error' | 'disposed';

export interface RecognitionModel {
  // Metadata
  readonly metadata: ModelMetadata;
  readonly capabilities: ModelCapabilities;
  readonly requirements: ModelRequirements;
  readonly framework: RecognitionFramework;

  // State
  state: ModelState;
  error: string | null;

  // Lifecycle
  initialize(): Promise<void>;
  dispose(): void;

  // Recognition
  predict(input: RecognitionInput): Promise<RecognitionResult>;

  // Vocabulary
  getVocabulary(): VocabularyItem[];
  getVocabularyItem(id: string): VocabularyItem | undefined;
}

export interface RecognitionModelConstructor {
  new (): RecognitionModel;
}

/**
 * Model Registry - Central management of all recognition models
 */
export class ModelRegistry {
  private models = new Map<string, RecognitionModel>();
  private activeModelId: string | null = null;

  register(model: RecognitionModel): void {
    this.models.set(model.metadata.id, model);
  }

  unregister(modelId: string): void {
    const model = this.models.get(modelId);
    if (model) {
      model.dispose();
      this.models.delete(modelId);
    }
  }

  getModel(modelId: string): RecognitionModel | undefined {
    return this.models.get(modelId);
  }

  getActiveModel(): RecognitionModel | undefined {
    return this.activeModelId ? this.models.get(this.activeModelId) : undefined;
  }

  setActiveModel(modelId: string): void {
    if (this.models.has(modelId)) {
      this.activeModelId = modelId;
    }
  }

  listModels(): ModelMetadata[] {
    return Array.from(this.models.values()).map(m => m.metadata);
  }

  getModelsByType(type: VocabularyType): RecognitionModel[] {
    return Array.from(this.models.values()).filter(
      m => m.metadata.vocabularyType === type
    );
  }

  async initializeAll(): Promise<void> {
    const promises = Array.from(this.models.values()).map(model =>
      model.initialize().catch(error => {
        console.error(`Failed to initialize model ${model.metadata.id}:`, error);
      })
    );
    await Promise.all(promises);
  }

  disposeAll(): void {
    this.models.forEach(model => model.dispose());
    this.models.clear();
    this.activeModelId = null;
  }
}

export const globalModelRegistry = new ModelRegistry();
