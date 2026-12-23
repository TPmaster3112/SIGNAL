import { useEffect, useRef, useState } from 'react';
import { researchTarget } from '../services/uzslWordActions';
import { Link, useSearchParams } from 'react-router-dom';
import spec from '../data/uzslResearch.json';
import { readAndValidateJsonFile } from '../services/uzslJsonIo';
import { cameraService } from '../services/camera';
import { handTrackingService } from '../services/handTracking';
import { loadResearchModel } from '../services/research/classifier';
import { hasShoulderScale, motionQuality, normalizeFrame, type MotionQuality } from '../services/research/motion';
import { ResearchPractice } from '../components/ResearchPractice';
import { addTrial, emptyTrials } from '../services/research/practice';
import { validateUzslLandmarkDataset, type UzslLandmarkDataset } from '../services/uzslLandmarkDataset';

type Classifier = Awaited<ReturnType<typeof loadResearchModel>>;
type Suggestion = { id: number; word: string };
const message = (error: unknown) => error instanceof Error ? error.message : 'Повторите попытку.';

export default function UzSLResearchPage() {
  const controller = useRef<AbortController>();
  const engine = useRef<Classifier>();
  const capture = useRef<Float32Array[] | null>(null);
  const lastTime = useRef(-Infinity);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'ready' | 'preparing' | 'recording' | 'running'>('idle');
  const [camera, setCamera] = useState(false);
  const [timed, setTimed] = useState(false);
  const [seconds, setSeconds] = useState(3);
  const [tracking, setTracking] = useState(false);
  const [hands, setHands] = useState(0);
  const [shoulders, setShoulders] = useState(false);
  const [quality, setQuality] = useState<MotionQuality | null>(null);
  const [error, setError] = useState('');
  const [params] = useSearchParams();
  const [target, setTarget] = useState(() => researchTarget(params.get('target'), spec.labels.length));
  const [trials, setTrials] = useState(emptyTrials);
  const trialTarget = useRef<number | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [decision, setDecision] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => () => {
    controller.current?.abort();
    void engine.current?.release();
    engine.current = undefined;
  }, []);

  useEffect(() => {
    if (!camera) return;
    let active = true;
    const stop = (reason: string) => {
      if (!active) return;
      active = false;
      setError(reason);
      setCamera(false);
      capture.current = null;
      trialTarget.current = null;
      setQuality(null);
      setTimed(false);
      setPhase((p) => p === 'recording' || p === 'preparing' ? 'ready' : p);
    };
    const unsubscribe = handTrackingService.subscribe((state) => {
      if (state.state === 'error') return stop('Не удалось запустить MediaPipe. Проверьте соединение.');
      const frame = state.result;
      if (!frame || !active || document.hidden) return;
      setTracking(true);
      setHands(frame.hands.length);
      if (canvas.current && video.current) handTrackingService.drawLandmarks(canvas.current, video.current);
      const buffer = capture.current;
      if (!frame.signVector || frame.timestamp - lastTime.current < 100) return;
      try {
        const normalized = normalizeFrame(frame.signVector);
        setShoulders(hasShoulderScale(normalized));
        lastTime.current = frame.timestamp;
        if (!buffer || buffer.length >= 300) return;
        buffer.push(normalized);
        setQuality(motionQuality(buffer));
        if (buffer.length === 300) void recognize(buffer);
      } catch (cause) {
        stop(message(cause));
      }
    });
    const hide = () => stop('Камера выключена при уходе со страницы.');
    const visibility = () => { if (document.hidden) hide(); };
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', visibility);
    void (async () => {
      const stream = await cameraService.start();
      if (!active) return;
      if (!stream || !video.current) return stop('Камера недоступна. Проверьте разрешение браузера.');
      stream.getVideoTracks()[0].addEventListener('ended', () => stop('Камера отключена.'), { once: true });
      const player = video.current;
      player.srcObject = stream;
      await player.play();
      if (!active) return;
      const initialized = await handTrackingService.initialize();
      if (!active) return;
      if (!initialized || !(await handTrackingService.start(player))) stop('Не удалось запустить отслеживание.');
    })().catch((cause) => stop(message(cause)));
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      unsubscribe();
      capture.current = null;
      handTrackingService.stop();
      cameraService.stop();
      setTracking(false);
      setHands(0);
      setShoulders(false);
      lastTime.current = -Infinity;
    };
  }, [camera]);

  // A signer can move both hands away from the controls before capture begins.
  // This is a fixed window for a single gesture, never automatic segmentation.
  useEffect(() => {
    if (!camera || !timed || (phase !== 'preparing' && phase !== 'recording')) return;
    const until = performance.now() + 3000;
    setSeconds(3);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const remaining = Math.ceil((until - performance.now()) / 1000);
      if (remaining > 0) { setSeconds(remaining); return; }
      clearInterval(timer);
      if (phase === 'preparing') start();
      else if (capture.current) void recognize(capture.current);
    }, 100);
    return () => clearInterval(timer);
  }, [phase, camera, timed]);

  async function load(file?: File) {
    if (phase !== 'idle') return;
    const task = new AbortController();
    controller.current = task;
    setPhase('loading');
    setError('');
    try {
      engine.current = await loadResearchModel(task.signal, file);
      setPhase('ready');
    } catch (cause) {
      if (task.signal.aborted) return;
      task.abort();
      setPhase('idle');
      setError(message(cause));
    }
  }

  function clear() {
    setQuality(null);
    setDecision('');
    setCopied(false);
    setSuggestions([]);
    setError('');
  }

  function start() {
    clear();
    trialTarget.current = target;
    capture.current = [];
    // Exclude any frame whose processing began before the requested boundary.
    lastTime.current = performance.now() - 100;
    setPhase('recording');
  }

  async function recognize(sequence: Float32Array[], expected = trialTarget.current) {
    trialTarget.current = null;
    capture.current = null;
    setTimed(false);
    setCamera(false);
    clear();
    setQuality(motionQuality(sequence));
    setPhase('running');
    try {
      if (!engine.current) throw new Error('Сначала загрузите модель.');
      const result = await engine.current.predict(sequence);
      if (controller.current?.signal.aborted) return;
      setSuggestions(result);
      if (expected !== null) setTrials(old => addTrial(old, expected, result, spec.labels.length));
    } catch (cause) {
      if (controller.current?.signal.aborted) return;
      if (expected !== null) setTrials(old => addTrial(old, expected, null, spec.labels.length));
      setError(message(cause));
    } finally {
      sequence.length = 0;
      setPhase('ready');
    }
  }

  async function fromFile(file: File) {
    clear();
    setPhase('running');
    try {
      const result = await readAndValidateJsonFile<UzslLandmarkDataset>(
        file, validateUzslLandmarkDataset, 24 * 1024 * 1024
      );
      if (!result.ok || !result.data) throw new Error(result.errors[0]);
      const dataset = result.data;
      const signs = dataset.utterances.flatMap((u) => u.segments.filter((s) => s.kind === 'sign')
        .map((s) => u.frames.slice(s.startFrame, s.endFrame)));
      if (signs.length !== 1) throw new Error('Выберите экспорт с одним размеченным жестом.');
      await recognize(signs[0].map((frame) => normalizeFrame(frame.landmarks)), null);
    } catch (cause) {
      setError(message(cause));
      setPhase('ready');
    }
  }

  const busy = phase === 'running' || phase === 'loading';
  return (
    <section className="mx-auto max-w-5xl space-y-6" lang="ru">
      <header className="space-y-3">
        <p className="font-mono text-xs uppercase tracking-[.22em] text-green-400">UzSL · Эксперимент</p>
        <h1 className="text-4xl font-semibold sm:text-5xl">Один жест <span className="text-green-400">за раз</span></h1>
        <p className="max-w-2xl text-white/70">Покажите жест целиком и проверьте три подсказки. У этой модели 1 456 меток. Точность для новых участников пока неизвестна. Даже если жест незнаком, модель предложит варианты. Не полагайтесь на неё в экстренной ситуации.</p>
      </header>
      <ResearchPractice target={target} disabled={camera || busy} trials={trials}
        onSelect={id => { clear(); setTarget(id); }}
        onReset={() => { clear(); setTrials(emptyTrials()); }} />
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <section className="space-y-4 rounded-3xl border border-white/15 bg-black/80 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Локальное распознавание</h2>
            <span className="text-sm text-green-300" role="status">{phase === 'loading' ? 'Загрузка…' : phase === 'idle' ? 'Отключено' : phase === 'running' ? 'Анализ…' : phase === 'preparing' ? 'Приготовьтесь' : phase === 'recording' ? 'Запись' : 'Готово'}</span>
          </div>
          {phase === 'idle' || phase === 'loading' ? (
            <>
              <p className="text-sm text-white/70">По вашему запросу браузер загрузит веса с GitHub (18,4 МБ) и модуль вычислений. Камера включается отдельно. Видео и координаты остаются на устройстве.</p>
              <button className="btn btn-accent w-full" disabled={busy} onClick={() => void load()}>Загрузить модель</button>
              <label className="block text-sm text-white/75">Или откройте проверяемый файл sign_model.pth
                <input className="mt-2 block w-full text-sm" type="file" accept=".pth" disabled={busy} onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void load(file);
                }} />
              </label>
            </>
          ) : (
            <>
              {camera && <>
                <div className="relative camera-preview">
                  <video className="camera-video -scale-x-100" ref={video} muted autoPlay playsInline aria-label="Предпросмотр жеста" />
                  <canvas ref={canvas} className="landmark-canvas -scale-x-100" />
                  {timed && <strong role="timer" className="absolute left-3 top-3 rounded-xl bg-black/80 px-4 py-2 text-xl text-white">
                    {phase === 'preparing' ? 'Старт через ' : 'Показывайте · '}{seconds} с
                  </strong>}
                </div>
                <p className="text-sm text-white/75">{tracking ? 'Видно рук: ' + hands : 'Запуск камеры и MediaPipe…'}{phase === 'recording' && ' · Кадры: ' + (quality?.frames ?? 0) + '/300'}</p>
                {tracking && <p role="status" className={shoulders && hands ? 'text-sm text-green-300' : 'text-sm text-amber-200'}>
                  {!shoulders ? 'Повернитесь к камере так, чтобы были видны оба плеча.'
                    : !hands ? 'Покажите руки в кадре.' : 'Руки и плечи отслеживаются.'}
                </p>}
              </>}
              {quality && <div className="rounded-xl border border-white/15 p-3 text-sm">
                <p className="font-medium">Качество записи · {quality.frames} кадров</p>
                <p className="text-white/75">С рукой {quality.visible} из {quality.frames} · С плечами {quality.shoulders} из {quality.frames}</p>
                {quality.issue && <p className="mt-1 text-amber-200">Нужно хотя бы 8 кадров с рукой. Минимум для рук и для плеч — 75% кадров.</p>}
              </div>}
              <p className="text-sm text-white/70">Держите руки и плечи в кадре. Таймер даст 3 секунды на подготовку и 3 секунды на один жест. Вручную нажмите «Начать» и «Завершить». После записи камера выключится. Для отслеживания загружается MediaPipe с jsDelivr.</p>
              {!camera ? <button className="btn btn-accent w-full" disabled={busy} onClick={() => { clear(); setCamera(true); }}>Включить камеру</button> :
                <div className="flex flex-wrap gap-3">
                  {phase === 'recording' ?
                    <button className="btn btn-accent" disabled={(quality?.frames ?? 0) < 8} onClick={() => void recognize(capture.current ?? [])}>Завершить</button> :
                    phase === 'ready' && <>
                      <button className="btn btn-accent" disabled={!tracking} onClick={() => {
                        clear(); setSeconds(3); setTimed(true); setPhase('preparing');
                      }}>По таймеру</button>
                      <button className="btn btn-outline" disabled={!tracking || !shoulders || hands === 0} onClick={start}>Начать</button>
                    </>}
                  <button className="btn btn-outline" onClick={() => {
                    capture.current = null; trialTarget.current = null; setQuality(null);
                    setTimed(false); setCamera(false); setPhase('ready');
                  }}>Выключить камеру</button>
                </div>}
              {!camera && <label className="block text-sm text-white/70">Или откройте локальный JSON с одним жестом из SIGNAL с разрешения участника. Файлы в самопроверке не учитываются.
                <input type="file" accept=".json" className="mt-2 block w-full" disabled={busy} onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void fromFile(file);
                }} />
              </label>}
            </>
          )}
          {error && <p role="alert" className="break-words text-sm text-rose-300">{error}</p>}
        </section>
        <section className="min-w-0 space-y-4 rounded-3xl border border-white/15 bg-white/[.04] p-5" aria-live="polite">
          <h2 className="text-lg font-semibold">Проверьте варианты</h2>
          {suggestions.length === 0 && !decision && <p className="text-white/60">Здесь появятся три наиболее вероятные метки. Выберите подходящую или отклоните все.</p>}
          {suggestions.map(({ id, word }, index) => (
            <button className="flex w-full items-center gap-4 rounded-xl border border-white/15 px-4 py-3 text-left hover:border-green-400" aria-pressed={decision === word} key={id} onClick={() => { setDecision(word); setCopied(false); }}>
              <span className="font-mono text-sm text-green-400">0{index + 1}</span><span className="break-words">{word}</span>
            </button>
          ))}
          {suggestions.length > 0 && <button className="text-sm text-white/75 underline" onClick={() => { clear(); setDecision('—'); }}>Ничего не подходит</button>}
          {decision && <p className="text-green-300">{decision === '—' ? 'Варианты отклонены.' : 'Вы выбрали: ' + decision}</p>}
          {decision && decision !== '—' && <button className="btn btn-outline" onClick={async () => {
            try { await navigator.clipboard.writeText(decision); setCopied(true); }
            catch { setError('Браузер не разрешил копирование. Выделите слово вручную.'); }
          }}>{copied ? 'Скопировано' : 'Скопировать'}</button>}
        </section>
      </div>
      <p className="text-sm leading-relaxed text-white/65">
        Для специалистов · <Link className="underline" to="/uzsl-data?purpose=research-evaluation">Собрать отдельные записи для проверки без обучения</Link>
      </p>
      <p className="text-sm leading-relaxed text-white/65">
        <a className="underline" href="https://github.com/sayfullo1994sm-byte/uzbek-sign-language-ai/tree/2fec9468f37f772b16a35a81cd3cf8d8aa7d15c6">Модель Sayfullo Bo‘rixonzoda</a> · <a className="underline" href={import.meta.env.BASE_URL + 'licenses/uzsl-research-mit.txt'}>MIT</a>. Результаты не добавляются в основной словарь. <Link className="underline" to="/learn">К 50 базовым жестам</Link>
      </p>
    </section>
  );
}
