import { useEffect, useRef, useState } from 'react';
import { cameraService } from '../services/camera';
import type { CameraDevice } from '../services/camera';
import { handTrackingService, HandTrackingResult } from '../services/handTracking';
import { showError } from '../components/Toaster';

export function TrackingLabPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [showCameraSelect, setShowCameraSelect] = useState(false);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [showLandmarks, setShowLandmarks] = useState(true);
  const [showConnections, setShowConnections] = useState(true);
  const [showHandedness, setShowHandedness] = useState(true);
  const [mirror, setMirror] = useState(true);

  // Camera setup
  useEffect(() => {
    const unsubscribe = cameraService.subscribe((state) => {
      if (state.error) {
        setCameraError(state.error);
      }
      if (state.stream && videoRef.current) {
        videoRef.current.srcObject = state.stream;
      }
    });

    cameraService.getDevices().then(setDevices);
    cameraService.start();

    return () => {
      unsubscribe();
      cameraService.stop();
    };
  }, []);

  // Hand tracking
  useEffect(() => {
    if (!videoRef.current) return;

    const unsubscribe = handTrackingService.subscribe((state) => {
      if (canvasRef.current && videoRef.current && state.result) {
        drawCustomLandmarks(canvasRef.current, videoRef.current, state.result);
      }
    });

    handTrackingService.initialize().then(() => {
      if (videoRef.current) {
        handTrackingService.start(videoRef.current);
      }
    });

    return () => {
      unsubscribe();
      handTrackingService.stop();
    };
  }, []);

  const drawCustomLandmarks = (
    canvas: HTMLCanvasElement,
    video: HTMLVideoElement,
    result: HandTrackingResult
  ) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Mirror if enabled
    if (mirror) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }

    const CONNECTIONS = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [0, 5],
      [5, 6],
      [6, 7],
      [7, 8],
      [5, 9],
      [9, 10],
      [10, 11],
      [11, 12],
      [9, 13],
      [13, 14],
      [14, 15],
      [15, 16],
      [13, 17],
      [17, 18],
      [18, 19],
      [19, 20],
      [0, 5],
      [5, 9],
      [9, 13],
      [13, 17],
      [17, 0],
    ];

    result.hands.forEach((hand) => {
      const landmarks = hand.landmarks;
      const color = hand.handedness === 'Left' ? '#C7FF00' : '#FF4DCE';

      if (showConnections) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        CONNECTIONS.forEach(([start, end]) => {
          const p1 = landmarks[start];
          const p2 = landmarks[end];
          if (p1 && p2) {
            ctx.beginPath();
            ctx.moveTo(p1.x * canvas.width, p1.y * canvas.height);
            ctx.lineTo(p2.x * canvas.width, p2.y * canvas.height);
            ctx.stroke();
          }
        });
      }

      if (showLandmarks) {
        ctx.fillStyle = color;
        landmarks.forEach((lm, i) => {
          const x = lm.x * canvas.width;
          const y = lm.y * canvas.height;
          const radius = i === 0 ? 8 : i % 4 === 0 ? 6 : 4;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();

          if (showHandedness && i === 0) {
            ctx.fillStyle = '#111111';
            ctx.font = 'bold 12px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(hand.handedness[0], x, y);
            ctx.fillStyle = color;
          }
        });
      }
    });

    if (mirror) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  };

  const getTrackingState = () => {
    const state = handTrackingService.getState();
    return state;
  };

  const trackingState = getTrackingState();

  const handleDeviceChange = async (deviceId: string) => {
    setShowCameraSelect(false);
    await cameraService.start(deviceId);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-100px)] gap-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-display-sm">TRACKING LAB</h1>
          <p className="text-white/65 mt-1">
            Visual hand tracking laboratory. Test, calibrate, and inspect the tracking system.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setShowCameraSelect(true)}
            disabled={devices.length <= 1}
            aria-label="Select camera"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="12" r="4" />
            </svg>
            <span className="hidden sm:inline">Camera</span>
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex gap-6 min-h-0">
        {/* Camera View */}
        <section className="flex-1 flex flex-col min-w-0" aria-labelledby="camera-heading">
          <div className="flex items-center justify-between mb-4">
            <h2 id="camera-heading" className="font-display font-bold text-heading-md">
              Live Tracking
            </h2>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-caption text-white/65 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mirror}
                  onChange={(e) => setMirror(e.target.checked)}
                  className="w-4 h-4 accent-green-500 border-white/15 rounded-none"
                />
                Mirror
              </label>
            </div>
          </div>

          <div className="flex-1 relative camera-preview min-h-0">
            <video
              ref={videoRef}
              className="camera-video"
              autoPlay
              playsInline
              muted
              aria-hidden="true"
              style={mirror ? { transform: 'scaleX(-1)' } : undefined}
            />
            <canvas
              ref={canvasRef}
              className="landmark-canvas"
              aria-hidden="true"
              style={mirror ? { transform: 'scaleX(-1)' } : undefined}
            />
            {cameraError && (
              <div
                className="absolute inset-0 flex items-center justify-center bg-graphite/90 p-6 text-center"
                role="alert"
              >
                <div className="max-w-md">
                  <svg
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#FF4DCE"
                    strokeWidth="2"
                    className="mx-auto mb-4"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <h3 className="font-display font-bold text-heading-md text-offwhite mb-2">
                    Camera unavailable
                  </h3>
                  <p className="text-offwhite/70 mb-4">{cameraError}</p>
                  <div className="flex flex-col sm:flex-row gap-3 justify-center">
                    <button className="btn btn-accent" onClick={() => cameraService.start()}>
                      Retry
                    </button>
                    <button className="btn btn-outline" onClick={() => setShowCameraSelect(true)}>
                      Select Camera
                    </button>
                  </div>
                </div>
              </div>
            )}

            {!cameraError && !videoRef.current?.srcObject && (
              <div
                className="absolute inset-0 flex items-center justify-center bg-graphite p-6 text-center"
                aria-live="polite"
              >
                <div className="max-w-md">
                  <div
                    className="w-16 h-16 mx-auto mb-4 border-2 border-lime border-t-transparent rounded-full animate-spin"
                    aria-hidden="true"
                  ></div>
                  <h3 className="font-display font-bold text-heading-md text-offwhite mb-2">
                    Starting camera...
                  </h3>
                  <p className="text-offwhite/70">Please allow camera access when prompted</p>
                </div>
              </div>
            )}

            {/* Status Bar */}
            <div
              className="absolute bottom-4 left-4 right-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3 bg-void/80 backdrop-blur-sm"
              aria-live="polite"
            >
              <div className="flex flex-wrap items-center gap-4 text-caption text-offwhite/80">
                <div className="flex items-center gap-2">
                  <span
                    className={`status-dot ${trackingState.state === 'tracking' ? 'status-active' : trackingState.state === 'lost' ? 'status-warning' : trackingState.state === 'error' ? 'status-error' : 'status-inactive'}`}
                  ></span>
                  <span className="font-medium capitalize">{trackingState.state}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span>FPS:</span>
                  <span className="font-mono font-bold text-lime">{trackingState.fps}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span>Hands:</span>
                  <span className="font-mono font-bold text-lime">
                    {trackingState.result?.hands.length || 0}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span>Resolution:</span>
                  <span className="font-mono text-offwhite/70">
                    {trackingState.result?.imageWidth || 640}×
                    {trackingState.result?.imageHeight || 480}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-4 text-micro text-offwhite/60 font-mono">
                {trackingState.result?.hands.map((hand, i) => (
                  <span key={i} className={hand.handedness === 'Left' ? 'text-lime' : 'text-pink'}>
                    {hand.handedness}: {hand.score.toFixed(2)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Controls & Data Panel */}
        <aside
          className="w-full md:w-80 flex flex-col gap-6 min-w-0"
          aria-labelledby="controls-heading"
        >
          <div className="card flex-1 overflow-y-auto">
            <h2 id="controls-heading" className="font-display font-bold text-heading-md mb-4">
              Visualization Controls
            </h2>

            <div className="space-y-4">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showLandmarks}
                  onChange={(e) => setShowLandmarks(e.target.checked)}
                  className="w-5 h-5 accent-green-500 border-white/15 rounded-none"
                />
                <span className="font-body text-body">Show Landmarks</span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showConnections}
                  onChange={(e) => setShowConnections(e.target.checked)}
                  className="w-5 h-5 accent-green-500 border-white/15 rounded-none"
                />
                <span className="font-body text-body">Show Connections</span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showHandedness}
                  onChange={(e) => setShowHandedness(e.target.checked)}
                  className="w-5 h-5 accent-green-500 border-white/15 rounded-none"
                />
                <span className="font-body text-body">Show Handedness</span>
              </label>

              <div className="divider"></div>

              <h3 className="font-display font-bold text-heading-sm">Landmark Reference</h3>
              <div className="grid grid-cols-2 gap-2 text-caption text-white/65">
                <div className="font-mono">0</div>
                <div>Wrist</div>
                <div className="font-mono">1-4</div>
                <div>Thumb</div>
                <div className="font-mono">5-8</div>
                <div>Index</div>
                <div className="font-mono">9-12</div>
                <div>Middle</div>
                <div className="font-mono">13-16</div>
                <div>Ring</div>
                <div className="font-mono">17-20</div>
                <div>Pinky</div>
              </div>
            </div>
          </div>

          {/* Hand Data */}
          {trackingState.result && trackingState.result.hands.length > 0 && (
            <div className="card">
              <h3 className="font-display font-bold text-heading-md mb-4">Hand Data</h3>
              <div className="space-y-4 max-h-60 overflow-y-auto">
                {trackingState.result.hands.map((hand, handIndex) => (
                  <div
                    key={handIndex}
                    className={`border-2 p-3 ${hand.handedness === 'Left' ? 'border-lime' : 'border-pink'}`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-display font-bold text-heading-sm">
                        {hand.handedness} Hand
                      </span>
                      <span className="badge badge-outline">Conf: {hand.score.toFixed(2)}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1 text-micro font-mono">
                      {hand.landmarks.map((lm, i) => (
                        <div key={i} className="text-white/65">
                          {i}: [{lm.x.toFixed(3)}, {lm.y.toFixed(3)}, {lm.z.toFixed(3)}]
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Performance */}
          <div className="card">
            <h3 className="font-display font-bold text-heading-md mb-4">Performance</h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="font-mono text-display-sm text-lime">{trackingState.fps}</div>
                <div className="text-caption text-white/45">FPS</div>
              </div>
              <div>
                <div className="font-mono text-display-sm text-lime">
                  {trackingState.state === 'tracking' ? 'Active' : 'Inactive'}
                </div>
                <div className="text-caption text-white/45">Status</div>
              </div>
              <div>
                <div className="font-mono text-display-sm text-lime">
                  {trackingState.result?.hands.length || 0}
                </div>
                <div className="text-caption text-white/45">Hands</div>
              </div>
              <div>
                <div className="font-mono text-display-sm text-lime">
                  {trackingState.result
                    ? `${trackingState.result.imageWidth}×${trackingState.result.imageHeight}`
                    : '—'}
                </div>
                <div className="text-caption text-white/45">Resolution</div>
              </div>
            </div>
          </div>

          {/* Troubleshooting */}
          <div className="card border-pink/30">
            <h3 className="font-display font-bold text-heading-md mb-3 text-pink">
              Troubleshooting
            </h3>
            <ul className="space-y-2 text-body-sm text-white/65">
              <li className="flex items-start gap-2">
                <span className="text-lime">▸</span> Ensure good, even lighting on hands
              </li>
              <li className="flex items-start gap-2">
                <span className="text-lime">▸</span> Keep hands within camera frame
              </li>
              <li className="flex items-start gap-2">
                <span className="text-lime">▸</span> Avoid busy backgrounds
              </li>
              <li className="flex items-start gap-2">
                <span className="text-lime">▸</span> Hold hand steady for better tracking
              </li>
              <li className="flex items-start gap-2">
                <span className="text-lime">▸</span> Try different camera if available
              </li>
              <li className="flex items-start gap-2">
                <span className="text-lime">▸</span> Check browser camera permissions
              </li>
            </ul>
          </div>
        </aside>
      </div>

      {/* Camera Select Modal */}
      {showCameraSelect && (
        <div
          className="modal-overlay"
          onClick={() => setShowCameraSelect(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="camera-select-title"
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 id="camera-select-title" className="font-display font-bold text-heading-md mb-4">
              Select Camera
            </h3>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {devices.map((device) => (
                <button
                  key={device.deviceId}
                  className="glass-pill w-full text-left p-3 text-white/90 hover:text-white"
                  onClick={() => handleDeviceChange(device.deviceId)}
                >
                  <span className="font-medium">{device.label}</span>
                  <span className="text-micro text-white/50 ml-2">
                    {device.deviceId.slice(0, 12)}...
                  </span>
                </button>
              ))}
              {devices.length === 0 && (
                <p className="text-white/45 text-center py-4">No cameras found</p>
              )}
            </div>
            <button
              className="btn btn-ghost w-full mt-4"
              onClick={() => setShowCameraSelect(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
