export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface HandLandmarks {
  landmarks: Landmark[];
  handedness: 'Left' | 'Right';
  score: number;
}

export interface HandTrackingResult {
  hands: HandLandmarks[];
  /** Raw MediaPipe Holistic vector required by the approved UzSL model. */
  signVector?: number[];
  imageWidth: number;
  imageHeight: number;
  timestamp: number;
}

export type TrackingState = 'idle' | 'initializing' | 'tracking' | 'lost' | 'error';

interface HandTrackingState {
  state: TrackingState;
  result: HandTrackingResult | null;
  fps: number;
  error: string | null;
}

const CONNECTIONS = [
  // Thumb
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  // Index
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  // Middle
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  // Ring
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  // Pinky
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  // Palm
  [0, 5],
  [5, 9],
  [9, 13],
  [13, 17],
  [17, 0],
];

class HandTrackingService {
  private state: HandTrackingState = {
    state: 'idle',
    result: null,
    fps: 0,
    error: null,
  };

  private listeners: Set<(state: HandTrackingState) => void> = new Set();
  private holistic: any = null;
  private initializationPromise: Promise<boolean> | null = null;
  private video: HTMLVideoElement | null = null;
  private frameId: number | null = null;
  private isRunning = false;
  private isSending = false;
  private generation = 0;
  private sendingGeneration = -1;
  private frameCount = 0;
  private fpsUpdateTime = 0;

  subscribe(listener: (state: HandTrackingState) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((listener) => listener({ ...this.state }));
  }

  initialize(): Promise<boolean> {
    if (this.holistic) return Promise.resolve(true);
    if (this.initializationPromise) return this.initializationPromise;

    this.state.state = 'initializing';
    this.state.error = null;
    this.notify();

    this.initializationPromise = (async () => {
      try {
        // Holistic also returns the face, pose, and both hands that the 50-sign
        // Uzbek model was trained on. It replaces Hands instead of running two
        // competing trackers on the same camera.
        const holisticVersion = '0.5.1635989137';
        await loadScript(
          `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@${holisticVersion}/holistic.js`,
          'signal-mediapipe-holistic'
        );
        const mediaPipe = window as typeof window & {
          Holistic?: new (options: { locateFile: (file: string) => string }) => any;
        };
        if (!mediaPipe.Holistic) throw new Error('MediaPipe Holistic failed to initialize');

        this.holistic = new mediaPipe.Holistic({
          locateFile: (file: string) =>
            `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@${holisticVersion}/${file}`,
        });

        this.holistic.setOptions({
          modelComplexity: 0,
          smoothLandmarks: true,
          enableSegmentation: false,
          smoothSegmentation: false,
          refineFaceLandmarks: false,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

        this.holistic.onResults((results: any) => this.onResults(results));

        this.state.state = 'idle';
        this.notify();
        return true;
      } catch (error) {
        this.state.state = 'error';
        this.state.error =
          error instanceof Error ? error.message : 'Failed to initialize hand tracking';
        this.notify();
        return false;
      } finally {
        this.initializationPromise = null;
      }
    })();

    return this.initializationPromise;
  }

  private onResults(results: any) {
    // MediaPipe can finish after a route change. Never deliver a prior camera
    // session's landmarks to the next signer or schedule a second render loop.
    if (!this.isRunning || this.generation !== this.sendingGeneration) return;
    const now = performance.now();
    this.frameCount++;

    if (now - this.fpsUpdateTime >= 1000) {
      this.state.fps = Math.round((this.frameCount * 1000) / (now - this.fpsUpdateTime));
      this.frameCount = 0;
      this.fpsUpdateTime = now;
    }

    const signVector = this.buildUzslVector(results);
    const tracked = [
      { landmarks: results.leftHandLandmarks, handedness: 'Left' as const },
      { landmarks: results.rightHandLandmarks, handedness: 'Right' as const },
    ].filter((hand) => Array.isArray(hand.landmarks));
    if (tracked.length > 0) {
      const hands: HandLandmarks[] = tracked.map(({ landmarks, handedness }) => ({
        landmarks: landmarks.map((lm: any) => ({
          x: lm.x,
          y: lm.y,
          z: lm.z,
          visibility: lm.visibility,
        })),
        handedness,
        score: 1,
      }));

      this.state.result = {
        hands,
        signVector,
        imageWidth: results.image?.width || 640,
        imageHeight: results.image?.height || 480,
        timestamp: now,
      };
      this.state.state = 'tracking';
    } else {
      this.state.state = 'lost';
      this.state.result = {
        hands: [],
        signVector,
        imageWidth: 640,
        imageHeight: 480,
        timestamp: now,
      };
    }

    this.notify();
  }

  private buildUzslVector(results: any): number[] {
    const vector = new Float32Array(1662);
    let offset = 0;
    const append = (
      landmarks: any[] | undefined,
      count: number,
      dimensions: number,
      visibility = false
    ) => {
      for (let i = 0; i < count; i++) {
        const point = landmarks?.[i];
        vector[offset++] = Number.isFinite(point?.x) ? point.x : 0;
        vector[offset++] = Number.isFinite(point?.y) ? point.y : 0;
        vector[offset++] = Number.isFinite(point?.z) ? point.z : 0;
        if (dimensions === 4)
          vector[offset++] =
            visibility && Number.isFinite(point?.visibility) ? point.visibility : 0;
      }
    };
    append(results.faceLandmarks, 468, 3);
    append(results.poseLandmarks, 33, 4, true);
    append(results.rightHandLandmarks, 21, 3);
    append(results.leftHandLandmarks, 21, 3);
    return Array.from(vector);
  }

  async start(videoElement: HTMLVideoElement): Promise<boolean> {
    this.stop();
    const generation = this.generation;
    if (!this.holistic) {
      const initialized = await this.initialize();
      if (!initialized || this.generation !== generation) return false;
    }

    try {
      this.video = videoElement;
      this.isRunning = true;
      this.state.state = 'tracking';
      this.state.error = null;
      this.notify();
      const processFrame = async () => {
        if (generation !== this.generation || !this.isRunning || !this.video || !this.holistic) return;
        if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !this.isSending) {
          this.isSending = true;
          this.sendingGeneration = generation;
          try {
            await this.holistic.send({ image: this.video });
          } catch (error) {
            if (generation !== this.generation) return;
            this.state.error = error instanceof Error ? error.message : 'Hand tracking failed';
            this.state.state = 'error';
            this.isRunning = false;
            this.notify();
          } finally {
            this.isSending = false;
          }
        }
        if (generation === this.generation && this.isRunning)
          this.frameId = requestAnimationFrame(() => {
            void processFrame();
          });
      };
      this.frameId = requestAnimationFrame(() => {
        void processFrame();
      });
      return true;
    } catch (error) {
      this.state.state = 'error';
      this.state.error = error instanceof Error ? error.message : 'Failed to start hand tracking';
      this.notify();
      return false;
    }
  }

  stop() {
    ++this.generation;
    this.frameCount = 0;
    this.fpsUpdateTime = performance.now();
    this.isRunning = false;
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
    this.video = null;
    this.state.state = 'idle';
    this.state.result = null;
    this.state.fps = 0;
    this.notify();
  }

  getState(): HandTrackingState {
    return { ...this.state };
  }

  // Draw landmarks on canvas
  drawLandmarks(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Match the overlay's crop to the video's CSS object-fit: cover. Stretching
    // the full camera frame into the preview box distorts the hand on many screens.
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
    const bufferWidth = Math.round(bounds.width * pixelRatio);
    const bufferHeight = Math.round(bounds.height * pixelRatio);
    if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
      canvas.width = bufferWidth;
      canvas.height = bufferHeight;
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, bounds.width, bounds.height);
    if (!this.state.result || this.state.result.hands.length === 0) return;

    const sourceWidth = video.videoWidth || this.state.result.imageWidth || 640;
    const sourceHeight = video.videoHeight || this.state.result.imageHeight || 480;
    const coverScale = Math.max(bounds.width / sourceWidth, bounds.height / sourceHeight);
    const drawWidth = sourceWidth * coverScale;
    const drawHeight = sourceHeight * coverScale;
    const offsetX = (bounds.width - drawWidth) / 2;
    const offsetY = (bounds.height - drawHeight) / 2;
    const pointX = (x: number) => offsetX + x * drawWidth;
    const pointY = (y: number) => offsetY + y * drawHeight;

    this.state.result.hands.forEach((hand) => {
      const landmarks = hand.landmarks;
      const color = hand.handedness === 'Left' ? '#C7FF00' : '#FF4DCE';

      // Draw connections
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      CONNECTIONS.forEach(([start, end]) => {
        const p1 = landmarks[start];
        const p2 = landmarks[end];
        if (p1 && p2) {
          ctx.beginPath();
          ctx.moveTo(pointX(p1.x), pointY(p1.y));
          ctx.lineTo(pointX(p2.x), pointY(p2.y));
          ctx.stroke();
        }
      });

      // Draw landmarks
      ctx.fillStyle = color;
      landmarks.forEach((lm, i) => {
        const x = pointX(lm.x);
        const y = pointY(lm.y);
        ctx.beginPath();
        ctx.arc(x, y, i === 0 ? 8 : 5, 0, Math.PI * 2);
        ctx.fill();

        // Draw landmark index for wrist
        if (i === 0) {
          ctx.fillStyle = '#111111';
          ctx.font = '10px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(hand.handedness[0], x, y);
          ctx.fillStyle = color;
        }
      });
    });
  }
}

function loadScript(src: string, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(id) as HTMLScriptElement | null;
    if (existing?.dataset.loaded === 'true') {
      resolve();
      return;
    }
    const script = existing || document.createElement('script');
    script.id = id;
    script.src = src;
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load MediaPipe from jsDelivr'));
    };
    if (!existing) document.head.appendChild(script);
  });
}

export const handTrackingService = new HandTrackingService();
