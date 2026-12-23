import { useEffect, useRef, useState } from 'react';
import { CameraResolution } from '../components/CameraResolution';
import { cameraService } from '../services/camera';
import type { CameraDevice } from '../services/camera';
import { handTrackingService } from '../services/handTracking';
import { hasShoulderScale, normalizeFrame } from '../services/research/motion';

export function TrackingLabPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [resolution, setResolution] = useState(() => cameraService.getResolution());
  const [cameraId, setCameraId] = useState(() => cameraService.getPreferredDevice());
  const [snapshot, setSnapshot] = useState<ReturnType<typeof handTrackingService.getState> | null>(null);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [showLandmarks, setShowLandmarks] = useState(true);
  const [showConnections, setShowConnections] = useState(true);
  const [showHandedness, setShowHandedness] = useState(true);
  const [mirror, setMirror] = useState(true);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const player = videoRef.current!;
    const stop = (message: string | null = null) => {
      if (!active) return;
      active = false;
      setCameraError(message);
      setEnabled(false);
      setSnapshot(null);
    };
    const ended = () => stop('Камера отключена. Проверьте подключение.');
    const hide = () => stop();
    const visibility = () => { if (document.hidden) hide(); };
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', visibility);
    const unsubscribe = handTrackingService.subscribe(state => {
      if (!active || document.hidden) return;
      if (state.state === 'error') return stop('Не удалось отследить руки. Проверьте соединение и повторите.');
      setSnapshot(state);
    });

    void (async () => {
      if (document.hidden) return hide();
      const stream = await cameraService.start(cameraId);
      if (!active) return;
      void cameraService.getDevices().then(value => {
        if (active) setDevices(value.filter(device => device.deviceId));
      });
      if (!stream) return stop('Камера недоступна. Проверьте выбранное устройство и разрешения браузера.');
      stream.getVideoTracks()[0].addEventListener('ended', ended, { once: true });
      player.srcObject = stream;
      if (!(await handTrackingService.start(player))) stop('Не удалось запустить отслеживание рук.');
    })().catch(() => stop('Ошибка камеры. Выберите другое устройство или повторите попытку.'));

    return () => {
      active = false;
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', visibility);
      unsubscribe();
      handTrackingService.stop();
      cameraService.stop();
      player.srcObject = null;
    };
  }, [enabled, cameraId, resolution]);

  useEffect(() => {
    if (!canvasRef.current || !videoRef.current) return;
    handTrackingService.drawLandmarks(canvasRef.current, videoRef.current, {
      showLandmarks, showConnections, showHandedness,
    });
  }, [snapshot, showLandmarks, showConnections, showHandedness]);

  const result = snapshot?.result;
  const vector = result?.signVector;
  const tracking = result ? result.hands.length ? 'Руки видны' : 'Покажите руки' : 'Запуск камеры…';

  return (
    <div className="flex flex-col gap-6" lang="ru">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-bold">Проверка камеры</h1>
          <p className="mt-2 text-white/75">
            Проверьте кадрирование и освещение перед записью. MediaPipe загружается с jsDelivr.
            Видео и координаты обрабатываются на устройстве и не сохраняются.
          </p>
        </div>
        <button className={enabled ? 'btn btn-outline' : 'btn btn-accent'} onClick={() => {
          setCameraError(null);
          setSnapshot(null);
          setEnabled(!enabled);
        }}>{enabled ? 'Выключить камеру' : 'Включить камеру'}</button>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Camera View */}
        <section className="flex-1 flex flex-col min-w-0" aria-labelledby="camera-heading">
          <div className="flex items-center justify-between mb-4">
            <h2 id="camera-heading" className="font-display font-bold text-heading-md">
              Предпросмотр
            </h2>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-caption text-white/65 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mirror}
                  onChange={(e) => setMirror(e.target.checked)}
                  className="w-4 h-4 accent-green-500 border-white/15 rounded-none"
                />
                Зеркало
              </label>
            </div>
          </div>

          {enabled && <div className="camera-preview">
            <video ref={videoRef} className="camera-video" autoPlay playsInline muted aria-label="Видео с камеры"
              style={mirror ? { transform: 'scaleX(-1)' } : undefined} />
            <canvas ref={canvasRef} className="landmark-canvas" aria-hidden="true"
              style={mirror ? { transform: 'scaleX(-1)' } : undefined} />
          </div>}
          <div className="card mt-3 space-y-2 text-sm text-white/80">
            {cameraError && <p className="text-amber-200" role="alert">{cameraError}</p>}
            <p role="status" className="font-semibold text-green-300">{enabled ? tracking : 'Камера выключена'}</p>
            {result && <>
              <p>Видно рук · {result.hands.length} · {snapshot?.fps} кадров/с · {result.imageWidth}×{result.imageHeight}</p>
              {snapshot?.timerFrames !== null && snapshot?.timerFrames !== undefined &&
                <p className={snapshot.timerFrames < 8 ? 'text-amber-200' : 'text-white/75'}>
                  Кадров за 3 секунды с интервалом от 100 мс · {snapshot.timerFrames}.
                  {snapshot.timerFrames < 8
                    ? ' Для таймера нужно хотя бы 8. Закройте лишние приложения или снизьте разрешение.'
                    : ' Для таймера нужно также держать руки в кадре.'}
                </p>}
              <p>{vector && (vector[51] || vector[52]) ? 'Лицо видно' : 'Покажите лицо'} · {vector &&
                hasShoulderScale(normalizeFrame(vector)) ? 'Плечи видны' : 'Покажите оба плеча'}</p>
            </>}
            <p>Для поточного режима UzSL держите обе кисти в кадре. Для проверки целого жеста можно показать одну или две руки.</p>
            <label className="block">Устройство для этой вкладки
              <select className="input mt-1 w-full" value={cameraId} onChange={event => {
                setSnapshot(null);
                setCameraError(null);
                cameraService.setPreferredDevice(event.target.value);
                setCameraId(event.target.value);
              }}>
                <option value="">По умолчанию</option>
                {cameraId && !devices.some(device => device.deviceId === cameraId) &&
                  <option value={cameraId}>Выбранная камера</option>}
                {devices.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
              </select>
            </label>
            <CameraResolution value={resolution} active={enabled} onChange={next => {
              setSnapshot(null);
              setCameraError(null);
              setResolution(next);
            }} />
          </div>
          {/* Hand Data */}
          {result && result.hands.length > 0 && (
            <div className="card">
              <h3 className="font-bold">Координаты кистей</h3>
              <div className="space-y-4 max-h-60 overflow-y-auto">
                {result.hands.map((hand, handIndex) => (
                  <div
                    key={handIndex}
                    className={`border-2 p-3 ${hand.handedness === 'Left' ? 'border-lime' : 'border-pink'}`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-display font-bold text-heading-sm">
                        {hand.handedness === 'Left' ? 'Левая рука' : 'Правая рука'}
                      </span>
                    </div>
                    <div className="grid gap-1 text-xs font-mono sm:grid-cols-2">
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

        </section>

        {/* Controls & Data Panel */}
        <aside
          className="flex min-w-0 flex-col gap-4"
          aria-labelledby="controls-heading"
        >
          <div className="card flex-1 overflow-y-auto">
            <h2 id="controls-heading" className="font-display font-bold text-heading-md mb-4">
              Отображение
            </h2>

            <div className="space-y-4">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showLandmarks}
                  onChange={(e) => setShowLandmarks(e.target.checked)}
                  className="w-5 h-5 accent-green-500 border-white/15 rounded-none"
                />
                <span className="font-body text-body">Точки кисти</span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showConnections}
                  onChange={(e) => setShowConnections(e.target.checked)}
                  className="w-5 h-5 accent-green-500 border-white/15 rounded-none"
                />
                <span className="font-body text-body">Соединения</span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!showLandmarks}
                  checked={showHandedness}
                  onChange={(e) => setShowHandedness(e.target.checked)}
                  className="w-5 h-5 accent-green-500 border-white/15 rounded-none"
                />
                <span className="font-body text-body">Левая и правая рука</span>
              </label>

              <div className="divider"></div>

              <h3 className="font-display font-bold text-heading-sm">Обозначения</h3>
              <div className="grid grid-cols-2 gap-2 text-caption text-white/65">
                <div className="font-mono">0</div>
                <div>Запястье</div>
                <div className="font-mono">1-4</div>
                <div>Большой палец</div>
                <div className="font-mono">5-8</div>
                <div>Указательный</div>
                <div className="font-mono">9-12</div>
                <div>Средний</div>
                <div className="font-mono">13-16</div>
                <div>Безымянный</div>
                <div className="font-mono">17-20</div>
                <div>Мизинец</div>
              </div>
            </div>
          </div>

          <p className="px-2 text-sm text-white/75">Расположите камеру устойчиво. Подберите ровное освещение и спокойный фон. Оставьте в кадре пространство для движения кистей.</p>
        </aside>
      </div>
    </div>
  );
}
