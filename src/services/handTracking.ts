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

function coordinate(value: unknown) {
  return typeof value === 'number' && Math.abs(value) <= 3.4e38 ? value : 0;
}

// Holistic supplies 21 normalized xyz points per tracked hand. A partial
// array would otherwise count as a hand while its model slot was zero-filled.
function readHand(value: unknown): Landmark[] | undefined {
  if (!Array.isArray(value) || value.length !== 21) return;
  let seen = false;
  for (const point of value) {
    for (const coord of [point?.x, point?.y, point?.z]) {
      if (!Number.isFinite(coord) || Math.abs(coord) > 3.4e38) return;
      if (Math.fround(coord) !== 0) seen = true;
    }
  }
  return seen ? value : undefined;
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
  private cancelFrame: (() => void) | null = null;
  private sampleTime = 0;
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

        const holistic = new mediaPipe.Holistic({
          locateFile: (file: string) =>
            `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@${holisticVersion}/${file}`,
        });

        holistic.setOptions({
          modelComplexity: 0,
          smoothLandmarks: true,
          enableSegmentation: false,
          smoothSegmentation: false,
          refineFaceLandmarks: false,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

        holistic.onResults((results: any) => this.onResults(results));
        this.holistic = holistic;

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
    this.sendingGeneration = -1;
    const now = this.sampleTime;
    this.frameCount++;

    if (now - this.fpsUpdateTime >= 1000) {
      this.state.fps = Math.round((this.frameCount * 1000) / (now - this.fpsUpdateTime));
      this.frameCount = 0;
      this.fpsUpdateTime = now;
    }

    const leftHandLandmarks = readHand(results.leftHandLandmarks);
    const rightHandLandmarks = readHand(results.rightHandLandmarks);
    const signVector = this.buildUzslVector({ ...results, leftHandLandmarks, rightHandLandmarks });
    const hands: HandLandmarks[] = [];
    const add = (points: Landmark[] | undefined, handedness: HandLandmarks['handedness']) => {
      if (!points) return;
      hands.push({ handedness, landmarks: points.map(({x, y, z, visibility}) => ({x, y, z, visibility})),
        // Legacy presence flag. Holistic does not expose a per-hand probability.
        score: 1 });
    };
    add(leftHandLandmarks, 'Left');
    add(rightHandLandmarks, 'Right');
    this.state.result = {
      hands, signVector,
      imageWidth: this.video?.videoWidth || results.image?.width || 640,
      imageHeight: this.video?.videoHeight || results.image?.height || 480,
      timestamp: now,
    };
    this.state.state = hands.length ? 'tracking' : 'lost';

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
        vector[offset++] = coordinate(point?.x);
        vector[offset++] = coordinate(point?.y);
        vector[offset++] = coordinate(point?.z);
        if (dimensions === 4)
          vector[offset++] = visibility ? coordinate(point?.visibility) : 0;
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
      // Muted autoplay may be suspended when the signer scrolls to the
      // controls. Request playback for this explicitly started camera.
      if (videoElement.srcObject) await videoElement.play();
      if (this.generation !== generation) return false;
      this.video = videoElement;
      this.isRunning = true;
      this.state.state = 'tracking';
      this.state.error = null;
      this.notify();
      // A 60 Hz display must not insert multiple copies of a 15 Hz camera frame.
      const decoded = typeof videoElement.requestVideoFrameCallback === 'function' &&
        typeof videoElement.cancelVideoFrameCallback === 'function';
      let lastMediaTime: number | undefined;
      const schedule = () => {
        if (generation !== this.generation || !this.isRunning) return;
        if (decoded) {
          const id = videoElement.requestVideoFrameCallback(() => void processFrame());
          this.cancelFrame = () => videoElement.cancelVideoFrameCallback(id);
        } else {
          const id = requestAnimationFrame(() => void processFrame());
          this.cancelFrame = () => cancelAnimationFrame(id);
        }
      };
      const processFrame = async () => {
        if (generation !== this.generation || !this.isRunning || !this.video || !this.holistic) return;
        this.cancelFrame = null;
        const mediaTime = this.video.currentTime;
        const fresh = decoded || !Number.isFinite(mediaTime) || mediaTime !== lastMediaTime;
        if (fresh && this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !this.isSending) {
          this.isSending = true;
          this.sendingGeneration = generation;
          this.sampleTime = performance.now();
          lastMediaTime = mediaTime;
          try {
            await this.holistic.send({ image: this.video });
          } catch (error) {
            if (generation !== this.generation) return;
            this.state.error = error instanceof Error ? error.message : 'Hand tracking failed';
            this.state.state = 'error';
            this.state.result = null;
            this.state.fps = 0;
            this.isRunning = false;
            this.notify();
          } finally {
            this.isSending = false;
            this.sendingGeneration = -1;
          }
        }
        schedule();
      };
      schedule();
      return true;
    } catch (error) {
      if (this.generation !== generation) return false;
      this.isRunning = false;
      this.state.result = null;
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
    this.cancelFrame?.();
    this.cancelFrame = null;
    this.video = null;
    this.state.state = 'idle';
    this.state.error = null;
    this.state.result = null;
    this.state.fps = 0;
    this.notify();
  }

  getState(): HandTrackingState {
    return { ...this.state };
  }

  // Draw landmarks on canvas
  drawLandmarks(canvas: HTMLCanvasElement, video: HTMLVideoElement,
    { showConnections = true, showLandmarks = true, showHandedness = true } = {}) {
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

      if (showConnections) CONNECTIONS.forEach(([start, end]) => {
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
      if (showLandmarks) landmarks.forEach((lm, i) => {
        const x = pointX(lm.x);
        const y = pointY(lm.y);
        ctx.beginPath();
        ctx.arc(x, y, i === 0 ? 8 : 5, 0, Math.PI * 2);
        ctx.fill();

        // Draw landmark index for wrist
        if (showHandedness && i === 0) {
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
