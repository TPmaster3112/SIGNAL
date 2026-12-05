/**
 * Uzbek Alphabet Recognition Model
 * Browser-based recognition using ONNX Runtime Web
 */

import * as ort from 'onnxruntime-web';
import type {
  RecognitionModel,
  RecognitionInput,
  RecognitionResult,
  VocabularyItem,
  ModelState,
  ModelMetadata,
  ModelCapabilities,
  ModelRequirements,
} from '../types/recognitionModel';

export class UzbekAlphabetRecognizer implements RecognitionModel {
  public state: ModelState = 'uninitialized';
  public error: string | null = null;

  private session: ort.InferenceSession | null = null;
  private vocabulary: Map<number, VocabularyItem> = new Map();

  public readonly metadata: ModelMetadata = {
    id: 'uzbek-alphabet-v1',
    name: 'Uzbek Alphabet Recognition',
    description: 'Recognizes 28 Uzbek alphabet letters (A-Z + G\' + O\') from hand gestures',
    version: '1.0.0',
    language: 'uzsl',
    vocabularySize: 28,
    vocabularyType: 'alphabet',
    provenance: 'uzbek-sign-language GitHub dataset',
    license: 'Unknown - requires investigation',
    created: '2026-12-05',
  };

  public readonly capabilities: ModelCapabilities = {
    requiresBothHands: false,
    supportsRealTime: true,
    supportsSequence: false,
  };

  public readonly requirements: ModelRequirements = {
    inputType: 'landmarks',
    inputDimensions: 42, // 21 landmarks × 2 coordinates (x, y normalized)
    normalizationRequired: true,
  };

  public readonly framework = 'browser' as const;

  constructor() {
    this.initializeVocabulary();
  }

  private initializeVocabulary(): void {
    const labels: Record<number, string> = {
      0: 'A', 1: 'B', 2: 'C', 3: 'D', 4: 'E', 5: 'F', 6: 'G', 7: 'H',
      8: 'I', 9: 'J', 10: 'K', 11: 'L', 12: 'M', 13: 'N', 14: 'O', 15: 'P',
      16: 'Q', 17: 'R', 18: 'S', 19: 'T', 20: 'U', 21: 'V', 22: 'W', 23: 'X',
      24: 'Y', 25: 'Z', 26: "G'", 27: "O'",
    };

    Object.entries(labels).forEach(([classId, letter]) => {
      this.vocabulary.set(Number(classId), {
        id: letter.toLowerCase().replace("'", '-prime'),
        label: letter,
        meaning: `Uzbek letter ${letter}`,
        category: 'alphabet',
      });
    });
  }

  async initialize(): Promise<void> {
    if (this.state === 'ready') return;

    this.state = 'initializing';
    this.error = null;

    try {
      // Load ONNX model
      const modelPath = '/models/uzbek-alphabet.onnx';
      this.session = await ort.InferenceSession.create(modelPath, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });

      this.state = 'ready';
    } catch (error) {
      this.state = 'error';
      this.error = error instanceof Error ? error.message : 'Failed to load alphabet model';
      throw new Error(this.error);
    }
  }

  async predict(input: RecognitionInput): Promise<RecognitionResult> {
    if (this.state !== 'ready' || !this.session) {
      return {
        prediction: null,
        confidence: 0,
        timestamp: input.timestamp,
        modelId: this.metadata.id,
      };
    }

    try {
      // Extract and normalize landmarks
      const features = this.extractFeatures(input);
      if (!features) {
        return {
          prediction: null,
          confidence: 0,
          timestamp: input.timestamp,
          modelId: this.metadata.id,
        };
      }

      // Prepare input tensor
      const inputName = this.session.inputNames[0];
      const inputTensor = new ort.Tensor('float32', features, [1, 42]);

      // Run inference
      const feeds = { [inputName]: inputTensor };
      const results = await this.session.run(feeds);

      // Get output
      const outputName = this.session.outputNames[0];
      const output = results[outputName];
      const scores = Array.from(output.data as Float32Array);

      // Find best prediction
      const maxIndex = scores.indexOf(Math.max(...scores));
      const confidence = scores[maxIndex];
      const vocabularyItem = this.vocabulary.get(maxIndex);

      // Get alternatives (top 3)
      const alternatives = scores
        .map((score, idx) => ({
          label: this.vocabulary.get(idx)?.label || '',
          confidence: score,
        }))
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 3)
        .filter(a => a.label !== '');

      return {
        prediction: vocabularyItem?.label || null,
        confidence,
        alternatives,
        timestamp: input.timestamp,
        modelId: this.metadata.id,
      };
    } catch (error) {
      console.error('Alphabet prediction error:', error);
      return {
        prediction: null,
        confidence: 0,
        timestamp: input.timestamp,
        modelId: this.metadata.id,
      };
    }
  }

  private extractFeatures(input: RecognitionInput): Float32Array | null {
    if (!input.landmarks || input.landmarks.length === 0) {
      return null;
    }

    // Get the most recent frame
    const frame = input.landmarks[input.landmarks.length - 1];
    if (!frame || frame.length < 21) {
      return null;
    }

    // Extract x, y coordinates and normalize relative to hand bounding box
    const x_coords: number[] = [];
    const y_coords: number[] = [];

    for (let i = 0; i < 21; i++) {
      if (frame[i]) {
        x_coords.push(frame[i].x);
        y_coords.push(frame[i].y);
      } else {
        return null; // Invalid frame
      }
    }

    const min_x = Math.min(...x_coords);
    const min_y = Math.min(...y_coords);

    // Create normalized feature vector (42 features: x1, y1, x2, y2, ...)
    const features = new Float32Array(42);
    for (let i = 0; i < 21; i++) {
      features[i * 2] = x_coords[i] - min_x;
      features[i * 2 + 1] = y_coords[i] - min_y;
    }

    return features;
  }

  getVocabulary(): VocabularyItem[] {
    return Array.from(this.vocabulary.values());
  }

  getVocabularyItem(id: string): VocabularyItem | undefined {
    return Array.from(this.vocabulary.values()).find(item => item.id === id);
  }

  dispose(): void {
    if (this.session) {
      // ONNX Runtime session disposal is not explicitly needed
      this.session = null;
    }
    this.state = 'disposed';
  }
}
