import { useEffect, useRef, useState } from 'react';
import { cameraService } from '../services/camera';
import { handTrackingService, type Landmark } from '../services/handTracking';
import { personalFrame, validateTrainingSample } from '../services/recognition';

type Props = {
  hands: 1 | 2;
  testing: boolean;
  onActive: (active: boolean) => void;
  onComplete: (frames: Landmark[][], duration: number) => Promise<void>;
};

type Capture = {
  start: number;
  last: number;
  attempted: number;
  side?: string;
  frames: Landmark[][];
};

const preparation = 2000;
const duration = 3000;

export function PersonalRecorder({ hands, testing, onActive, onComplete }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef<Capture | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState<number | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState('');

  function close(reason = '') {
    current.current = null;
    setEnabled(false);
    setRemaining(null);
    setVisible(null);
    setError(reason);
    onActive(false);
  }

  async function finish() {
    const capture = current.current;
    if (!capture) return;
    const elapsed = Math.min(duration, performance.now() - capture.start);
    const { frames, attempted } = capture;
    if (frames.length < 8 || frames.length < attempted * .75 || !validateTrainingSample(frames).valid) {
      close('Недостаточно кадров. Покажите ' + (hands === 2 ? 'обе руки' : 'одну и ту же руку') +
        ' на протяжении всего жеста. Повторите попытку.');
      return;
    }
    current.current = null;
    setRemaining(null);
    setEnabled(false);
    setVisible(null);
    setBusy(true);
    try {
      await onComplete(frames, elapsed / 1000);
    } catch {
      setError('Не удалось обработать пример. Проверьте свободное место в браузере.');
    } finally {
      setBusy(false);
      onActive(false);
    }
  }

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const stop = (reason: string) => {
      if (!active) return;
      active = false;
      close(reason);
    };
    const hide = () => { if (document.hidden) stop('Камера выключена. Незавершённая запись отменена.'); };
    const ended = () => stop('Камера отключена.');
    window.addEventListener('pagehide', ended);
    document.addEventListener('visibilitychange', hide);
    const unsubscribe = handTrackingService.subscribe(state => {
      if (!active || document.hidden) return;
      if (state.state === 'error') return stop('Не удалось запустить отслеживание рук.');
      const result = state.result;
      if (!result) return;
      if (canvas.current && video.current) handTrackingService.drawLandmarks(canvas.current, video.current);
      setVisible(result.hands.length);
      const capture = current.current;
      if (!capture || result.timestamp < capture.start || result.timestamp >= capture.start + duration ||
          result.timestamp - capture.last < 100) return;
      capture.last = result.timestamp;
      capture.attempted++;
      if (result.hands.length !== hands) return;
      const frame = personalFrame(result.hands);
      if (!frame) return;
      if (hands === 1) {
        capture.side ??= result.hands[0].handedness;
        if (result.hands[0].handedness !== capture.side) return;
      }
      capture.frames.push(frame);
      setCount(capture.frames.length);
    });
    void (async () => {
      const stream = await cameraService.start();
      if (!active) return;
      const player = video.current;
      if (!player || !stream) return stop('Камера недоступна. Проверьте разрешение в браузере.');
      stream.getVideoTracks()[0].addEventListener('ended', ended, { once: true });
      player.srcObject = stream;
      await player.play();
      if (!active) return;
      const ready = await handTrackingService.initialize();
      if (!active) return;
      if (!ready || !(await handTrackingService.start(player))) stop('Не удалось загрузить MediaPipe.');
    })().catch(() => stop('Не удалось открыть камеру. Повторите попытку.'));
    return () => {
      active = false;
      current.current = null;
      window.removeEventListener('pagehide', ended);
      document.removeEventListener('visibilitychange', hide);
      unsubscribe();
      handTrackingService.stop();
      cameraService.stop();
    };
  }, [enabled, hands]);

  const capturing = remaining !== null;
  useEffect(() => {
    if (!capturing) return;
    const timer = window.setInterval(() => {
      if (!current.current || document.hidden) return;
      const ms = current.current.start + duration - performance.now();
      if (ms <= 0) void finish();
      else setRemaining(Math.ceil(ms / 1000));
    }, 100);
    return () => clearInterval(timer);
  }, [capturing]);

  const prompt = visible === null ? 'Запуск камеры…' : visible === hands ? 'Можно начинать'
    : hands === 2 ? 'Покажите обе руки' : 'Оставьте в кадре одну руку';
  return <div className="space-y-3">
    <p className="text-sm text-white/70">
      {testing ? 'Для проверки нужен новый жест. Он не сохранится.' :
        'Сохраняются только координаты кистей в этом браузере. Видео не записывается.'}
      {' '}После отсчёта у вас будет 3 секунды на жест.
    </p>
    {enabled ? <>
      <div className="relative camera-preview overflow-hidden">
        <video ref={video} className="camera-video -scale-x-100" autoPlay playsInline muted aria-label="Камера личного словаря" />
        <canvas ref={canvas} className="landmark-canvas -scale-x-100" aria-hidden="true" />
        {remaining !== null && <strong role="timer" className="absolute left-3 top-3 rounded-xl bg-black/80 p-3">
          {remaining > 3 ? 'Старт через ' + (remaining - 3) : 'Показывайте · ' + remaining} с
        </strong>}
      </div>
      <p className={visible === hands ? 'text-green-300' : 'text-amber-200'} role="status">
        {capturing && visible === hands ? 'Кадров с жестом · ' + count : prompt}
      </p>
      <div className="flex flex-wrap gap-2">
        {!capturing ? <button className="btn btn-accent" disabled={visible !== hands} onClick={() => {
          current.current = { start: performance.now() + preparation, last: -Infinity, attempted: 0, frames: [] };
          setRemaining((preparation + duration) / 1000);
          setCount(0);
        }}>{testing ? 'Проверить по таймеру' : 'Записать по таймеру'}</button>
          : <button className="btn btn-accent" disabled={count < 8} onClick={() => void finish()}>Завершить</button>}
        <button className="btn btn-outline" onClick={() => close()}>{capturing ? 'Отменить' : 'Выключить камеру'}</button>
      </div>
    </> : <button className="btn btn-accent" disabled={busy} onClick={() => {
      setError('');
      onActive(true);
      setEnabled(true);
    }}>{busy ? 'Обработка…' : 'Включить камеру'}</button>}
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
  </div>;
}
