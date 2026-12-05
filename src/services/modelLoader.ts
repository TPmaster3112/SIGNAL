import * as tf from '@tensorflow/tfjs';
import '@tensorflow/tfjs-backend-webgl';
import * as ort from 'onnxruntime-web';
import type {
  PretrainedModelConfig,
  LoadedModel,
  ModelPrediction,
  ModelFramework,
  ModelInputConfig,
  ModelOutputConfig,
} from '../types/pretrainedModels';

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.14.0/dist/';

class ModelLoaderService {
  private loadedModels = new Map<string, LoadedModel>();
  private loadingPromises = new Map<string, Promise<LoadedModel>>();
  private tfInitialized = false;

  async initializeTF(): Promise<void> {
    if (this.tfInitialized) return;
    await tf.ready();
    await tf.setBackend('webgl');
    this.tfInitialized = true;
  }

  async loadModel(config: PretrainedModelConfig): Promise<LoadedModel> {
    const existing = this.loadedModels.get(config.id);
    if (existing) return existing;

    const loading = this.loadingPromises.get(config.id);
    if (loading) return loading;

    const promise = this.loadModelInternal(config);
    this.loadingPromises.set(config.id, promise);

    try {
      const loaded = await promise;
      this.loadedModels.set(config.id, loaded);
      this.loadingPromises.delete(config.id);
      return loaded;
    } catch (error) {
      this.loadingPromises.delete(config.id);
      throw error;
    }
  }

  private async loadModelInternal(config: PretrainedModelConfig): Promise<LoadedModel> {
    switch (config.framework) {
      case 'tensorflowjs':
        return this.loadTFJSModel(config);
      case 'onnx':
        return this.loadONNXModel(config);
      case 'websocket':
        return this.loadWebSocketModel(config);
      default:
        throw new Error(`Noma'lum model framework: ${config.framework}`);
    }
  }

  private async loadTFJSModel(config: PretrainedModelConfig): Promise<LoadedModel> {
    await this.initializeTF();

    let model: tf.LayersModel | tf.GraphModel;
    if (config.modelUrl.endsWith('.json') || config.modelUrl.includes('model.json')) {
      model = await tf.loadLayersModel(config.modelUrl);
    } else {
      model = await tf.loadGraphModel(config.modelUrl);
    }

    const inputShape = this.getInputShape(config.input);
    const warmupInput = tf.zeros(inputShape);
    await model.predict(warmupInput);
    warmupInput.dispose();

    const predict = async (input: any): Promise<ModelPrediction> => {
      const tensor = this.preprocessInput(input, config.input);
      const output = model.predict(tensor) as tf.Tensor;
      const data = await output.data();
      tensor.dispose();
      output.dispose();

      return this.postprocessOutput(Array.from(data), config.output);
    };

    return {
      config,
      model,
      backend: 'tfjs',
      predict,
      dispose: async () => {
        model.dispose();
        this.loadedModels.delete(config.id);
      },
    };
  }

  private async loadONNXModel(config: PretrainedModelConfig): Promise<LoadedModel> {
    const session = await ort.InferenceSession.create(config.modelUrl, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });

    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];

    const warmupTensor = new ort.Tensor(
      'float32',
      new Float32Array(this.getONNXInputSize(config.input)),
      this.getONNXInputShape(config.input)
    );
    await session.run({ [inputName]: warmupTensor });

    const predict = async (input: any): Promise<ModelPrediction> => {
      const tensor = this.preprocessONNXInput(input, config.input);
      const feeds = { [inputName]: tensor };
      const results = await session.run(feeds);
      const outputData = results[outputName].data as Float32Array;
      return this.postprocessOutput(Array.from(outputData), config.output);
    };

    return {
      config,
      model: session,
      backend: 'onnx',
      predict,
      dispose: async () => {
        session.release();
        this.loadedModels.delete(config.id);
      },
    };
  }

  private async loadWebSocketModel(config: PretrainedModelConfig): Promise<LoadedModel> {
    return {
      config,
      model: null,
      backend: 'websocket',
      predict: async () => ({
        label: '',
        confidence: 0,
        allScores: [],
      }),
      dispose: async () => {
        this.loadedModels.delete(config.id);
      },
    };
  }

  private getInputShape(input: ModelInputConfig): number[] {
    if (input.type === 'landmarks') {
      const seqLen = input.sequenceLength || 32;
      const landmarks = input.landmarkCount || 543;
      const dims = input.landmarkDimensions || 3;
      return [1, seqLen, landmarks * dims];
    }
    if (input.type === 'video') {
      return [1, input.fps || 30, input.height || 224, input.width || 224, 3];
    }
    return [1, input.channels || 708, input.sequenceLength || 32];
  }

  private getONNXInputShape(input: ModelInputConfig): number[] {
    if (input.type === 'landmarks') {
      const seqLen = input.sequenceLength || 32;
      const landmarks = input.landmarkCount || 543;
      const dims = input.landmarkDimensions || 3;
      return [1, seqLen, landmarks * dims];
    }
    return [1, input.channels || 708, input.sequenceLength || 32];
  }

  private getONNXInputSize(input: ModelInputConfig): number {
    const shape = this.getONNXInputShape(input);
    return shape.reduce((a, b) => a * b, 1);
  }

  private preprocessInput(input: any, config: ModelInputConfig): tf.Tensor {
    if (config.type === 'landmarks') {
      const seqLen = config.sequenceLength || 32;
      const landmarks = config.landmarkCount || 543;
      const dims = config.landmarkDimensions || 3;

      let frames: number[][];
      if (Array.isArray(input[0]) && Array.isArray(input[0][0])) {
        frames = input;
      } else if (Array.isArray(input) && input.length === landmarks * dims) {
        frames = [input as number[]];
      } else {
        throw new Error("Noto'g'ri landmark formati");
      }

      const processed = frames.slice(-seqLen).map((frame) => {
        if (frame.length !== landmarks * dims) {
          const padded = new Array(landmarks * dims).fill(0);
          frame.slice(0, landmarks * dims).forEach((v, i) => {
            padded[i] = v;
          });
          return padded;
        }
        return frame;
      });

      while (processed.length < seqLen) {
        processed.unshift(new Array(landmarks * dims).fill(0));
      }

      return tf.tensor3d([processed], [1, seqLen, landmarks * dims]);
    }

    return tf.tensor(input);
  }

  private preprocessONNXInput(input: any, config: ModelInputConfig): ort.Tensor {
    if (config.type === 'landmarks') {
      const seqLen = config.sequenceLength || 32;
      const landmarks = config.landmarkCount || 543;
      const dims = config.landmarkDimensions || 3;

      let frames: number[][];
      if (Array.isArray(input[0]) && Array.isArray(input[0][0])) {
        frames = input;
      } else {
        frames = [input as number[]];
      }

      const processed = frames.slice(-seqLen).map((frame) => {
        if (frame.length !== landmarks * dims) {
          const padded = new Array(landmarks * dims).fill(0);
          frame.slice(0, landmarks * dims).forEach((v, i) => {
            padded[i] = v;
          });
          return padded;
        }
        return frame;
      });

      while (processed.length < seqLen) {
        processed.unshift(new Array(landmarks * dims).fill(0));
      }

      const flat = processed.flat();
      return new ort.Tensor('float32', new Float32Array(flat), [1, seqLen, landmarks * dims]);
    }

    const flat = Array.isArray(input) ? input.flat() : input;
    return new ort.Tensor('float32', new Float32Array(flat), this.getONNXInputShape(config));
  }

  private postprocessOutput(data: number[], output: ModelOutputConfig): ModelPrediction {
    const scores = data;
    const maxIndex = scores.indexOf(Math.max(...scores));
    const confidence = scores[maxIndex];
    const threshold = output.confidenceThreshold || 0.5;

    const allScores = output.classes
      .map((label: string, i: number) => ({
        label,
        confidence: scores[i] || 0,
      }))
      .sort((a: { confidence: number }, b: { confidence: number }) => b.confidence - a.confidence);

    return {
      label: confidence >= threshold ? output.classes[maxIndex] : 'unknown',
      confidence,
      allScores,
      rawOutput: scores,
    };
  }

  unloadModel(id: string): void {
    const model = this.loadedModels.get(id);
    if (model) {
      model.dispose();
    }
  }

  unloadAll(): void {
    this.loadedModels.forEach((model) => model.dispose());
    this.loadedModels.clear();
  }

  getLoadedModel(id: string): LoadedModel | undefined {
    return this.loadedModels.get(id);
  }

  isModelLoaded(id: string): boolean {
    return this.loadedModels.has(id);
  }

  getLoadedModelIds(): string[] {
    return Array.from(this.loadedModels.keys());
  }
}

export const modelLoaderService = new ModelLoaderService();
