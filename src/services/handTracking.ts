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
  timerFrames: number | null;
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
    }
    if (Math.fround(point.x) !== 0 || Math.fround(point.y) !== 0) seen = true;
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

interface HolisticResult {
  faceLandmarks?: Landmark[];
  poseLandmarks?: Landmark[];
  leftHandLandmarks?: Landmark[];
  rightHandLandmarks?: Landmark[];
  image?: { width: number; height: number };
}

interface HolisticTracker {
  onResults(listener: (result: HolisticResult) => void): void;
  setOptions(options: Record<string, number | boolean>): void;
  send(input: {image: HTMLVideoElement}): Promise<void>;
  reset?(): void;
  close?(): Promise<void>;
}

class HandTrackingService {
  private state: HandTrackingState = {
    state: 'idle',
    result: null,
    fps: 0,
    timerFrames: null,
    error: null,
  };

  private listeners: Set<(state: HandTrackingState) => void> = new Set();
  private holistic: HolisticTracker | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private resetNeeded = false;
  private warm = false;
  private pendingSend: Promise<void> | null = null;
  private cancelWait: (() => void) | null = null;
  private initializationPromise: Promise<boolean> | null = null;
  private video: HTMLVideoElement | null = null;
  private cancelFrame: (() => void) | null = null;
  private sampleTime = 0;
  private isRunning = false;
  private isSending = false;
  private generation = 0;
  private sendingGeneration = -1;
  private firstOutput: number | null = null;
  private recentFrames: number[] = [];

  subscribe(listener: (state: HandTrackingState) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((listener) => listener({ ...this.state }));
  }

  private clearWatchdog() {
    if (this.watchdog !== null) clearTimeout(this.watchdog);
    this.watchdog = null;
  }

  private waitForStartup(operation: Promise<void>, ms: number): Promise<boolean> {
    return new Promise(resolve => {
      const finish = (ok: boolean) => {
        if (this.cancelWait !== cancel) return;
        this.cancelWait = null;
        clearTimeout(timer);
        resolve(ok);
      };
      const cancel = () => finish(false);
      this.cancelWait = cancel;
      const timer = setTimeout(cancel, ms);
      operation.then(() => finish(true), cancel);
    });
  }

  private expectResult(ms: number) {
    this.clearWatchdog();
    const generation = this.generation;
    this.watchdog = setTimeout(() => {
      if (generation === this.generation && this.isRunning) this.failTracking('MediaPipe stopped responding');
    }, ms);
  }

  private closeTracker(engine: HolisticTracker) {
    try { void engine.close?.().catch(() => {}); } catch { /* An incomplete graph can already be closed. */ }
  }

  private retireTracker() {
    const engine = this.holistic;
    this.holistic = null;
    this.resetNeeded = false;
    this.warm = false;
    this.pendingSend = null;
    // Do not delete an active WebAssembly graph. Its own send() will close it in finally.
    if (engine && !this.isSending) this.closeTracker(engine);
    this.isSending = false;
    this.sendingGeneration = -1;
  }

  private resetTracker() {
    if (!this.resetNeeded || this.isSending) return;
    this.resetNeeded = false;
    try { this.holistic?.reset?.(); } catch { this.retireTracker(); }
  }

  private failTracking(message: string) {
    this.clearWatchdog();
    this.isRunning = false;
    this.cancelFrame?.();
    this.cancelFrame = null;
    this.retireTracker();
    this.state.error = message;
    this.state.state = 'error';
    this.state.result = null;
    this.state.fps = 0;
    this.state.timerFrames = null;
    this.notify();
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
        const scriptId = 'signal-mediapipe-holistic';
        await loadScript(
          `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@${holisticVersion}/holistic.js`,
          scriptId
        );
        const mediaPipe = window as typeof window & {
          Holistic?: new (options: { locateFile: (file: string) => string }) => HolisticTracker;
        };
        if (typeof mediaPipe.Holistic !== 'function') {
          // A proxy can return an empty script with status 200. Allow a new attempt.
          document.getElementById(scriptId)?.remove();
          throw new Error('MediaPipe Holistic failed to initialize');
        }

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

        holistic.onResults(results => {
          if (this.holistic === holistic) this.onResults(results);
        });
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

  private onResults(results: HolisticResult) {
    // MediaPipe can finish after a route change. Never deliver a prior camera
    // session's landmarks to the next signer or schedule a second render loop.
    if (!this.isRunning || this.generation !== this.sendingGeneration) return;
    this.sendingGeneration = -1;
    this.warm = true;
    this.expectResult(12000);
    const now = this.sampleTime;
    // The first frame may include graph startup. Time subsequent distinct
    // results, then apply the same 100 ms spacing as the three-second recorder.
    const outputAt = performance.now();
    if (this.firstOutput === null) this.firstOutput = outputAt;
    this.recentFrames.push(now);
    while (this.recentFrames[0] <= now - 3000) this.recentFrames.shift();
    const span = now - this.recentFrames[0];
    this.state.fps = span < 500 ? 0 : Math.round((this.recentFrames.length - 1) * 1000 / span);
    if (outputAt - this.firstOutput >= 3000) {
      let last = -Infinity;
      this.state.timerFrames = 0;
      for (const timestamp of this.recentFrames) {
        if (timestamp - last < 100) continue;
        last = timestamp;
        this.state.timerFrames++;
      }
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

  private buildUzslVector(results: HolisticResult): number[] {
    const vector = new Float32Array(1662);
    let offset = 0;
    const append = (
      landmarks: Landmark[] | undefined,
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
    // A warm graph may be finishing one frame when the user switches cameras.
    // Give it a short chance to reset without repeating a multi-MB download.
    if (this.warm && this.pendingSend) {
      await this.waitForStartup(this.pendingSend, 700);
      if (this.generation !== generation) return false;
    }
    if (this.isSending) this.retireTracker();
    if (!this.holistic) {
      const initialized = await this.initialize();
      if (!initialized || this.generation !== generation) return false;
    }

    try {
      // Muted autoplay may be suspended when the signer scrolls to the
      // controls. Request playback for this explicitly started camera.
      if (videoElement.srcObject && !(await this.waitForStartup(videoElement.play(), 12000))) {
        throw new Error('Camera playback did not start');
      }
      if (this.generation !== generation) return false;
      this.video = videoElement;
      this.isRunning = true;
      // First send can load the graph, WebAssembly and landmark models.
      this.expectResult(60000);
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
          const engine = this.holistic;
          this.isSending = true;
          this.resetNeeded = true;
          this.sendingGeneration = generation;
          this.sampleTime = performance.now();
          lastMediaTime = mediaTime;
          try {
            this.pendingSend = engine.send({ image: this.video });
            await this.pendingSend;
          } catch (error) {
            if (this.holistic === engine) {
              if (generation !== this.generation) this.retireTracker();
              else this.failTracking(error instanceof Error ? error.message : 'Hand tracking failed');
            }
          } finally {
            if (this.holistic !== engine) this.closeTracker(engine);
            else {
              this.isSending = false;
              this.pendingSend = null;
              this.sendingGeneration = -1;
              if (!this.isRunning) this.resetTracker();
            }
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
    this.cancelWait?.();
    this.clearWatchdog();
    this.resetTracker();
    this.firstOutput = null;
    this.recentFrames = [];
    this.state.timerFrames = null;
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
    const failed = () => {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      script.remove();
      reject(new Error('Could not load MediaPipe from jsDelivr'));
    };
    const timer = setTimeout(failed, 30000);
    script.onload = () => {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = failed;
    if (!existing) document.head.appendChild(script);
  });
}

export const handTrackingService = new HandTrackingService();
