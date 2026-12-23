import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UzslBatchCheck, UzslCollectionProgress } from '../components/UzslCollectionProgress';
import { addRepetitions, exportReceipt, type CollectionItem, type ExportReceipt } from '../services/uzslCollectionPlan';
import { UzslSequenceReview } from '../components/UzslSequenceReview';
import { hashCanonicalObject } from '../services/uzslHash';
import { readAndValidateJsonFile } from '../services/uzslJsonIo';
import { cameraService } from '../services/camera';
import { handTrackingService, type HandTrackingResult } from '../services/handTracking';
import { hasShoulderScale, normalizeFrame } from '../services/research/motion';
import { UZSL_50_WORDS } from '../data/uzslBaselineVocabulary';
import {
  buildUzslLandmarkDataset,
  hasFaceReference,
  hasSampledFaceReference,
  MISSING_FACE_REFERENCE,
  selectSignFrames,
  type UzslFrameRange,
  validateUzslLandmarkDataset,
  validateUzslClassManifest,
  type UzslClassManifest,
  type UzslAnnotatedSegment,
  type UzslLandmarkFrame,
  type UzslLandmarkUtterance,
} from '../services/uzslLandmarkDataset';

type Draft = { recording: UzslLandmarkUtterance; selection?: UzslFrameRange };
type Pending = { frames: UzslLandmarkFrame[]; gloss: string; createdAt: string };
const PREPARE_MS = 2000;
const ISOLATED_MS = 3000;
const SAMPLE_INTERVAL_MS = 100;
const MAX_FRAMES_PER_UTTERANCE = 300;
const MAX_DRAFT_FRAMES_PER_TAB = 600;
const BASE_CLASSES: CollectionItem[] = UZSL_50_WORDS.map(({ id, uzbek }) => ({ id, gloss: uzbek, group: 'baseline' }));
const BASE_CLASS_IDS = BASE_CLASSES.map(({ id }) => id);

export default function UzSLDataCollectionPage() {
  const [params] = useSearchParams();
  const [purpose, setPurpose] = useState<'collection' | 'research-evaluation' | 'baseline-evaluation'>(() =>
    params.get('purpose') === 'baseline-evaluation' ? 'baseline-evaluation' :
      params.get('purpose') === 'research-evaluation' ? 'research-evaluation' : 'collection');
  const forEvaluation = purpose !== 'collection';
  const baselineEvaluation = purpose === 'baseline-evaluation';
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const manifestInputRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<{ startedAt: number; until?: number; lastSampleAt: number; maxFrames: number; limitReported: boolean; frames: UzslLandmarkFrame[] } | null>(null);
  const [tracking, setTracking] = useState<HandTrackingResult | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [participantId, setParticipantId] = useState('');
  const [sessionId, setSessionId] = useState(`session-${new Date().toISOString().slice(0, 10)}`);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [currentGloss, setCurrentGloss] = useState('');
  const [currentSegmentKind, setCurrentSegmentKind] = useState<'sign' | 'transition' | 'non-sign'>('sign');
  const [nextGloss, setNextGloss] = useState('');
  const [nextSegmentKind, setNextSegmentKind] = useState<'sign' | 'transition' | 'non-sign'>('sign');
  const [isRecording, setIsRecording] = useState(false);
  const [frameCount, setFrameCount] = useState(0);
  const [segments, setSegments] = useState<UzslAnnotatedSegment[]>([]);
  const [drafts, updateDrafts] = useState<Draft[]>([]);
  const [receipt, setReceipt] = useState<(ExportReceipt & {id: string}) | null>(null);
  const [completed, setCompleted] = useState(() => ({ batches: 0, counts: new Map<string, number>() }));
  function setDrafts(next: SetStateAction<Draft[]>) {
    // Even a boundary-only change invalidates a previously checked download.
    setReceipt(null);
    updateDrafts(next);
  }
  function resetPlan() {
    setCompleted({ batches: 0, counts: new Map() });
    setReceipt(null);
  }
  const totals = useMemo(() => addRepetitions(completed.counts, drafts.map(d => d.recording)), [completed, drafts]);
  const storedFrames = useMemo(() => drafts.reduce((sum, d) => sum + d.recording.frames.length, 0), [drafts]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [timedEnd, setTimedEnd] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [classOptions, setClassOptions] = useState(BASE_CLASSES);
  const [classManifest, setClassManifest] = useState<UzslClassManifest | null>(null);
  const [readingManifest, setReadingManifest] = useState(false);
  const [listVersion, setListVersion] = useState(0);
  const [previewDraftId, setPreviewDraftId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const previewDraft = drafts.find(({ recording }) => recording.id === previewDraftId) || null;
  const segmentStart = segments.length ? segments[segments.length - 1].endFrame : 0;
  const enoughFrames = frameCount - segmentStart >= (currentSegmentKind === 'sign' ? 8 : 2);
  const currentDefinition = classManifest?.classes.find(entry => entry.id === currentGloss);
  const currentClassRepetitions = totals.get(currentGloss) ?? 0;

  function releaseBatch() {
    if (!receipt || !consentConfirmed || cameraEnabled || isRecording || pending || previewDraft || !drafts.length) return;
    setCompleted({ batches: completed.batches + 1, counts: totals });
    setDrafts([]);
    setCurrentGloss('');
    setNextGloss('');
    setCurrentSegmentKind('sign');
    setNextSegmentKind('sign');
    setTracking(null);
    setError('');
  }

  const loadClassManifest = async (file?: File) => {
    if (!file || drafts.length || isRecording || pending || readingManifest) return;
    setReadingManifest(true);
    try {
      const result = await readAndValidateJsonFile<UzslClassManifest>(file,
        (value) => validateUzslClassManifest(value, BASE_CLASS_IDS));
      if (!result.ok || !result.data) throw new Error(result.errors.join(' '));
      const manifest = result.data;
      const parsed: CollectionItem[] = manifest.classes.map(({ id, gloss, evaluationOnly }) => ({
        group: BASE_CLASS_IDS.includes(id) ? 'baseline' : evaluationOnly ? 'control' : 'added',
        id, gloss: evaluationOnly ? gloss + ' · только тест' : gloss,
      }));
      setListVersion(value => value + 1);
      setClassOptions(parsed);
      setClassManifest(manifest);
      resetPlan();
      setCurrentGloss('');
      setNextGloss('');
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось прочитать class manifest.');
    } finally {
      setReadingManifest(false);
      if (manifestInputRef.current) manifestInputRef.current.value = '';
    }
  };

  useEffect(() => {
    if (!consentConfirmed || !cameraEnabled) {
      setTracking(null);
      const canvas = canvasRef.current;
      if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let active = true;
    const stopCapture = () => {
      if (!active) return;
      setCameraEnabled(false);
      if (captureRef.current) {
        captureRef.current = null;
        setIsRecording(false);
        setTimedEnd(null);
        setSegments([]);
        setFrameCount(0);
        setError('Камера выключена. Незавершённая запись отменена, сохранённые черновики остались в этой вкладке.');
      }
    };
    const onVisibility = () => { if (document.hidden) stopCapture(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', stopCapture);
    const unsubscribeCamera = cameraService.subscribe((camera) => {
      if (camera.error) setCameraError(camera.error);
      else setCameraError('');
      if (videoRef.current && camera.stream) videoRef.current.srcObject = camera.stream;
    });
    const unsubscribeTracking = handTrackingService.subscribe((state) => {
      if (state.state === 'error') {
        setCameraError('Не удалось отследить руки. Выключите камеру и попробуйте ещё раз.');
        stopCapture();
        return;
      }
      const result = state.result;
      setTracking(result);
      if (result && canvasRef.current && videoRef.current) {
        handTrackingService.drawLandmarks(canvasRef.current, videoRef.current);
      }
      const capture = captureRef.current;
      if (!active || document.hidden || !capture || !result?.signVector || result.signVector.length !== 1662) return;
      const now = result.timestamp;
      if (now < capture.startedAt || (capture.until !== undefined && now >= capture.until)) return;
      if (capture.frames.length >= capture.maxFrames) {
        if (!capture.limitReported) {
          capture.limitReported = true;
          setError('Достигнут предел кадров. Завершите запись или отмените её.');
        }
        return;
      }
      if (now - capture.lastSampleAt < SAMPLE_INTERVAL_MS) return;
      capture.frames.push({
        timestampMs: Math.round(now - capture.startedAt),
        handCount: result.hands.length,
        landmarks: [...result.signVector],
      });
      capture.lastSampleAt = now;
      setFrameCount(capture.frames.length);
    });

    void cameraService.start().then(async (stream) => {
      if (!active) return;
      if (!stream) { stopCapture(); return; }
      stream.getVideoTracks()[0]?.addEventListener('ended', stopCapture, { once: true });
      const player = videoRef.current;
      if ((!player || !(await handTrackingService.start(player))) && active) {
        setCameraError('Не удалось запустить камеру и отслеживание рук. Проверьте соединение.');
        stopCapture();
      }
    });

    return () => {
      active = false;
      captureRef.current = null;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stopCapture);
      if (videoRef.current) videoRef.current.srcObject = null;
      unsubscribeCamera();
      unsubscribeTracking();
      handTrackingService.stop();
      cameraService.stop();
    };
  }, [consentConfirmed, cameraEnabled]);

  useEffect(() => {
    if (!isRecording && !pending && drafts.length === 0) return;
    const warnUnsaved = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnUnsaved);
    return () => window.removeEventListener('beforeunload', warnUnsaved);
  }, [isRecording, pending, drafts.length]);

  useEffect(() => {
    if (timedEnd === null) return;
    const timer = window.setInterval(() => {
      const capture = captureRef.current;
      if (!capture || capture.until !== timedEnd || document.hidden) return;
      const ms = timedEnd - performance.now();
      if (ms > 0) {
        setRemaining(Math.ceil(ms / 1000));
        return;
      }
      captureRef.current = null;
      setCameraEnabled(false);
      setTimedEnd(null);
      setIsRecording(false);
      setFrameCount(0);
      if (capture.frames.length < 8) {
        setError('Слишком мало кадров. Проверьте камеру и попробуйте ещё раз.');
        return;
      }
      // Boundaries have not yet been marked by the signer. Never include
      // this attempt in a draft, coverage count or export until confirmed.
      setPending({ frames: capture.frames, gloss: currentGloss, createdAt: new Date().toISOString() });
    }, 100);
    return () => clearInterval(timer);
  }, [timedEnd, currentGloss]);

  const startRecording = (timed = false) => {
    if (isRecording || pending || readingManifest || previewDraft || (timed && currentSegmentKind !== 'sign')) return;
    setError('');
    if (!consentConfirmed) return setError('Подтвердите согласие участника.');
    if (!participantId.trim() || !sessionId.trim()) return setError('Укажите коды участника и сессии.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(participantId.trim())) return setError('ID участника должен быть псевдонимным кодом 3–40 символов: буквы, цифры, _ или -. Не вводите имя или контакты.');
    if (!/^[A-Za-z0-9_-]{3,60}$/.test(sessionId.trim())) return setError('ID сессии должен содержать только буквы, цифры, _ или -.');
    if (currentSegmentKind === 'sign' && !currentGloss.trim()) return setError('Выберите класс жеста.');
    if (!cameraEnabled || !tracking) return setError('Дождитесь запуска камеры и отслеживания.');
    const maxFrames = Math.min(MAX_FRAMES_PER_UTTERANCE, MAX_DRAFT_FRAMES_PER_TAB - storedFrames);
    if (maxFrames < (currentSegmentKind === 'sign' ? 8 : 2)) return setError('Достигнут предел кадров. Экспортируйте готовые записи и освободите место.');
    if (timed && maxFrames < ISOLATED_MS / SAMPLE_INTERVAL_MS) {
      return setError('Для таймера нужно 30 свободных кадров. Экспортируйте готовые записи и освободите место.');
    }
    const startedAt = performance.now() + (timed ? PREPARE_MS : 0);
    const until = timed ? startedAt + ISOLATED_MS : undefined;
    captureRef.current = { startedAt, until, lastSampleAt: -Infinity, maxFrames, limitReported: false, frames: [] };
    if (until !== undefined) {
      setTimedEnd(until);
      setRemaining((PREPARE_MS + ISOLATED_MS) / 1000);
      videoRef.current?.scrollIntoView({ block: 'center' });
    }
    setSegments([]);
    setFrameCount(0);
    setIsRecording(true);
  };

  const markBoundary = () => {
    const capture = captureRef.current;
    const gloss = currentGloss.trim();
    const upcomingGloss = nextGloss.trim();
    if (!capture || capture.until !== undefined || (currentSegmentKind === 'sign' && !gloss) || (nextSegmentKind === 'sign' && !upcomingGloss)) {
      return setError('Проверьте тип и класс обоих сегментов.');
    }
    const startFrame = segmentStart;
    const endFrame = capture.frames.length;
    if (endFrame - startFrame < 2) return setError('Для новой границы нужно не менее двух новых кадров.');
    if (capture.maxFrames - endFrame < (nextSegmentKind === 'sign' ? 8 : 2)) {
      return setError('Недостаточно места для следующего сегмента. Завершите запись.');
    }
    if (currentSegmentKind === 'sign') {
      const signedFrames = capture.frames.slice(startFrame);
      if (!forEvaluation && !hasSampledFaceReference(signedFrames)) return setError(MISSING_FACE_REFERENCE);
      const visible = signedFrames.filter((frame) => frame.handCount > 0).length;
      if (visible < 8 || visible / (endFrame - startFrame) < 0.75) {
        return setError('Для знака нужно минимум 8 кадров с руками и видимость не ниже 75%.');
      }
    }
    setSegments((previous) => [...previous, { kind: currentSegmentKind, gloss: currentSegmentKind === 'sign' ? gloss : '', startFrame, endFrame }]);
    setCurrentSegmentKind(nextSegmentKind);
    setCurrentGloss(nextSegmentKind === 'sign' ? upcomingGloss : '');
    setNextSegmentKind('sign');
    setNextGloss('');
    setError('');
  };

  const makeRecording = (frames: UzslLandmarkFrame[], finalSegments: UzslAnnotatedSegment[],
    createdAt = new Date().toISOString()): UzslLandmarkUtterance => {
    return {
      id: crypto.randomUUID(),
      createdAt,
      language: 'uzsl',
      participantId: participantId.trim(),
      sessionId: sessionId.trim(),
      consentConfirmed: true,
      purpose,
      source: 'SIGNAL browser landmark recorder',
      boundaryMethod: 'human-marked',
      nominalSampleRateHz: 10,
      frames,
      segments: finalSegments.map(segment => {
        if (segment.kind !== 'sign' || BASE_CLASS_IDS.includes(segment.gloss)) return segment;
        const definition = classManifest?.classes.find(entry => entry.id === segment.gloss);
        return definition ? { ...segment, definitionSha256: hashCanonicalObject(definition) } : segment;
      }),
    };
  };

  function confirmSelection(selection: UzslFrameRange) {
    if (!consentConfirmed || isRecording) throw new Error('Для сохранения требуется согласие участника.');
    if (pending) {
      const recording = makeRecording(pending.frames, [
        { kind: 'sign', gloss: pending.gloss, startFrame: 0, endFrame: pending.frames.length },
      ], pending.createdAt);
      selectSignFrames(recording, selection);
      setDrafts(previous => [...previous, { recording, selection }]);
      setPending(null);
    } else if (previewDraft) {
      selectSignFrames(previewDraft.recording, selection);
      setDrafts(previous => previous.map(d => d === previewDraft ? { ...d, selection } : d));
      setPreviewDraftId(null);
    }
    setError('');
  }

  const finishRecording = () => {
    const capture = captureRef.current;
    if (!capture || capture.until !== undefined) return;
    const lastGloss = currentGloss.trim();
    const startFrame = segmentStart;
    const endFrame = capture.frames.length;
    if ((currentSegmentKind === 'sign' && !lastGloss) || endFrame - startFrame < 2) {
      setError('Проверьте тип/метку сегмента и накопите минимум два новых кадра.');
      return;
    }
    const finalSegments = [...segments];
    finalSegments.push({ kind: currentSegmentKind, gloss: currentSegmentKind === 'sign' ? lastGloss : '', startFrame, endFrame });
    for (const segment of finalSegments) {
      if (segment.kind !== 'sign') continue;
      const signedFrames = capture.frames.slice(segment.startFrame, segment.endFrame);
      if (!forEvaluation && !hasSampledFaceReference(signedFrames)) return setError(MISSING_FACE_REFERENCE);
      if (signedFrames.length < 8) return setError('Каждый сегмент знака должен содержать минимум 8 кадров (около 0,8 секунды). Продолжите запись и отметьте границу позднее.');
      const visible = signedFrames.filter((frame) => frame.handCount > 0).length;
      if (visible < 8 || visible / signedFrames.length < 0.75) {
        return setError('Качество записи: в сегменте знака руки должны быть видны минимум на 8 кадрах и не менее чем на 75% кадров. Проверьте кадрирование и запишите повторение заново.');
      }
    }
    const recording = makeRecording(capture.frames, finalSegments);
    captureRef.current = null;
    setIsRecording(false);
    setSegments([]);
    setCurrentGloss('');
    setCurrentSegmentKind('sign');
    setNextGloss('');
    setNextSegmentKind('sign');
    setError('');
    setDrafts((previous) => [...previous, { recording }]);
    setFrameCount(0);
  };

  const cancelRecording = () => {
    if (captureRef.current?.until !== undefined) setCameraEnabled(false);
    setTimedEnd(null);
    captureRef.current = null;
    setIsRecording(false);
    setFrameCount(0);
    setSegments([]);
    setError('Запись отменена.');
  };

  const exportDataset = () => {
    if (!consentConfirmed || isRecording || pending || previewDraft) return;
    let dataset;
    try {
      dataset = buildUzslLandmarkDataset(drafts.map(({ recording, selection }) =>
        selection ? selectSignFrames(recording, selection) : recording));
    } catch (cause) {
      return setError(cause instanceof Error ? cause.message : 'Проверьте границы сохранённых записей.');
    }
    const problems = validateUzslLandmarkDataset(dataset);
    if (problems.length) return setError(problems.join(' '));
    const blob = new Blob([JSON.stringify(dataset)], { type: 'application/json' });
    if (blob.size > 24 * 1024 * 1024) {
      return setError('Размер больше 24 МиБ. Сократите отрезки и повторите экспорт.');
    }
    setCameraEnabled(false);
    setReceipt({ ...exportReceipt(blob), id: crypto.randomUUID() });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `signal-uzsl-landmarks-${forEvaluation ? 'eval-' : ''}${crypto.randomUUID()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setError('');
  };

  const exportClassManifest = () => {
    if (!classManifest) return;
    const blob = new Blob([JSON.stringify(classManifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `signal-uzsl-classes-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-6" aria-labelledby="collection-title">
      <header className="space-y-2">
        <p className="text-xs uppercase tracking-[0.25em] text-green-300">SIGNAL / ТОЛЬКО ПО СОГЛАСИЮ</p>
        <h1 id="collection-title" className="break-words text-[min(7.3vw,1.875rem)] font-semibold text-white md:text-5xl">Сбор последовательностей UzSL</h1>
        <p className="max-w-3xl text-white/60">
          Запись начинается только после согласия и нажатия кнопки. Исходные координаты остаются в памяти до удаления черновиков или выхода со страницы. Видео не записывается и не отправляется. Границы знаков размечаются вручную.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <div className="space-y-4">
          <div className="relative camera-preview min-h-64 overflow-hidden">
            <video ref={videoRef} className="camera-video" autoPlay playsInline muted aria-label="Предпросмотр камеры" />
            <canvas ref={canvasRef} className="landmark-canvas" aria-hidden="true" />
            {timedEnd !== null && <div className="absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
              <strong role="timer" className="rounded-xl bg-black/85 p-3">
                {remaining > 3 ? 'Начало через ' + (remaining - 3) : 'Показывайте · ' + remaining} с
              </strong>
              <button type="button" className="btn btn-outline bg-black/85" onClick={cancelRecording}>Отменить</button>
            </div>}
            {cameraError && <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/80 p-3 text-sm text-pink-200" role="alert">{cameraError}</p>}
          </div>
          <p className="text-sm text-white/55" aria-live="polite">
            {tracking ? `Кадр отслеживания готов · обнаружено рук: ${tracking.hands.length}` : 'Ожидание камеры и MediaPipe…'}
          </p>
          {(!forEvaluation || baselineEvaluation) && tracking?.signVector && <p role="status" className="text-sm text-white/80">
            {hasFaceReference(tracking.signVector) ? 'Ориентир лица виден.' : MISSING_FACE_REFERENCE}
          </p>}
          {purpose === 'research-evaluation' && tracking?.signVector && <p role="status" className="text-sm text-white/80">
            {hasShoulderScale(normalizeFrame(tracking.signVector)) ? 'Плечи отслеживаются.'
              : 'Покажите оба плеча. Для оценки модели расстояние между ними должно определяться минимум в 75% кадров жеста.'}
          </p>}
        </div>

        <div className="min-w-0 space-y-4 rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
          <label className="block space-y-1 text-sm text-white/75">
            Псевдонимный ID участника
            <input className="input w-full" value={participantId} onChange={(event) => { resetPlan(); setParticipantId(event.target.value); setConsentConfirmed(false); setCameraEnabled(false); }} placeholder="например, signer-001 — не имя" disabled={isRecording || drafts.length > 0} />
          </label>
          <div className="space-y-2 rounded-lg border border-white/10 p-3">
            <p className="text-sm text-white/75">Словарь для сбора: {classOptions.length} классов</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => manifestInputRef.current?.click()} disabled={isRecording || readingManifest || drafts.length > 0}>Загрузить проверенный class manifest</button>
            <input ref={manifestInputRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => void loadClassManifest(event.target.files?.[0])} />
            <p className="text-xs text-white/45">Без manifest доступны исходные 50 ID. Новые классы попадут в список только из manifest с подтверждённым reviewer и описанием. В записи сохраняются только псевдонимные коды, не имя, контакты или видео.</p>
          </div>
          <label className="block space-y-1 text-sm text-white/75">
            ID сессии
            <input className="input w-full" value={sessionId} onChange={(event) => { setSessionId(event.target.value); setConsentConfirmed(false); setCameraEnabled(false); }} disabled={isRecording} />
          </label>
          <UzslCollectionProgress key={listVersion}
            classes={classOptions} counts={totals} current={currentGloss}
            disabled={isRecording || readingManifest || !!pending || !!previewDraft}
            choose={id => { setCurrentSegmentKind('sign'); setCurrentGloss(id); setError(''); }} />
          {!isRecording ? (
            <>
              <label className="block space-y-1 text-sm text-white/75">
                Первый сегмент
                <select className="input w-full" value={currentSegmentKind} onChange={(event) => setCurrentSegmentKind(event.target.value as typeof currentSegmentKind)}>
                  <option value="sign">Знак с подтверждённым ID класса</option>
                  <option value="transition">Переход между знаками</option>
                  <option value="non-sign">Неречевое движение / фон</option>
                </select>
              </label>
              {currentSegmentKind === 'sign' && (
                <label className="block space-y-1 text-sm text-white/75">
                  Класс жеста
                  <select className="input w-full" value={currentGloss} onChange={(event) => setCurrentGloss(event.target.value)}>
                    <option value="">Выберите класс</option>
                    {classOptions.map(({ id, gloss }) => <option key={id} value={id}>{gloss} · {id}</option>)}
                  </select>
                  <span className="text-xs text-white/45">Повторений у этого участника · {currentClassRepetitions}</span>
                </label>
              )}
            </>
          ) : timedEnd !== null ? (
            <p className="text-green-200">Один жест · {currentGloss} · Кадров {frameCount}</p>
          ) : (
            <>
              <p className="rounded-lg border border-green-400/20 bg-green-400/5 p-3 text-sm text-green-100" aria-live="polite">
                Сейчас: {currentSegmentKind === 'sign' ? currentGloss : currentSegmentKind}
              </p>
              <label className="block space-y-1 text-sm text-white/75">
                После следующей границы
                <select className="input w-full" value={nextSegmentKind} onChange={(event) => setNextSegmentKind(event.target.value as typeof nextSegmentKind)}>
                  <option value="sign">Знак с подтверждённым ID класса</option>
                  <option value="transition">Переход между знаками</option>
                  <option value="non-sign">Неречевое движение / фон</option>
                </select>
              </label>
              {nextSegmentKind === 'sign' && (
                <label className="block space-y-1 text-sm text-white/75">
                  Следующий класс
                  <select className="input w-full" value={nextGloss} onChange={(event) => setNextGloss(event.target.value)}>
                    <option value="">Выберите следующий класс</option>
                    {classOptions.map(({ id, gloss }) => <option key={id} value={id}>{gloss} · {id}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
          <label className="block space-y-1 text-sm text-white/75">
            Назначение записи
            <select className="input w-full" value={purpose}
              disabled={isRecording || drafts.length > 0 || consentConfirmed}
              onChange={event => { resetPlan(); setPurpose(event.target.value as typeof purpose); }}>
              <option value="collection">Сбор для последующего рассмотрения</option>
              <option value="research-evaluation">Только проверка модели с 1 456 метками</option>
              <option value="baseline-evaluation">Только независимая проверка 50 базовых жестов</option>
            </select>
          </label>
          {forEvaluation && <p className="text-sm text-green-200">
            Эти записи можно использовать только для проверки {baselineEvaluation ? 'основной модели на 50 жестов' : 'внешней модели'}. Обучение по ним заблокировано.
            Сохраняйте их отдельно от набора для обучения.
          </p>}
          <label className="flex gap-3 text-sm leading-relaxed text-white/70">
            <input type="checkbox" checked={consentConfirmed} onChange={(event) => {
              if (!event.target.checked && isRecording) cancelRecording();
              setConsentConfirmed(event.target.checked);
              if (!event.target.checked) setCameraEnabled(false);
            }} className="mt-1 accent-green-400" />
            {forEvaluation
              ? `Участник дал явное согласие на запись координат и локальную проверку ${baselineEvaluation ? 'основной модели на 50 жестов' : 'внешней модели'} без обучения.`
              : 'Участник дал явное информированное согласие на локальную запись координат для исследования и возможного обучения.'}
          </label>
          {currentSegmentKind === 'sign' && currentDefinition?.description &&
            <p className="rounded-lg bg-white/5 p-3 text-sm break-words">{currentDefinition.description}</p>}
          {consentConfirmed && <button className="btn btn-outline btn-sm" type="button" onClick={() => {
            if (cameraEnabled && isRecording) cancelRecording();
            setCameraEnabled(!cameraEnabled);
          }}>{isRecording ? 'Выключить камеру и отменить запись' : cameraEnabled ? 'Выключить камеру' : 'Включить камеру'}</button>}
          <p className="text-xs leading-relaxed text-white/45">
            Координаты лица, тела и рук чувствительны. Согласие на запись само по себе не разрешает обучение. После экспорта удалите черновики перед сменой участника. Экспортируйте файл локально и не публикуйте записи без отдельного разрешения на распространение.
          </p>
          {!isRecording ? (
            <>
              {currentSegmentKind === 'sign' && <>
                <button type="button" className="btn btn-accent w-full" onClick={() => startRecording(true)}
                  disabled={!consentConfirmed || !cameraEnabled || !tracking || !currentGloss || readingManifest || !!pending}>
                  Один жест по таймеру
                </button>
                <p className="text-sm text-white/70">Сначала 2 секунды на подготовку, затем 3 секунды на жест. Камера выключится автоматически. Проверьте границы перед сохранением.</p>
              </>}
              <button type="button" className="btn btn-outline w-full" onClick={() => startRecording()}
                disabled={!consentConfirmed || !cameraEnabled || !tracking || readingManifest || !!pending}>Начать запись последовательности</button>
            </>
          ) : timedEnd !== null ? null : (
            <div className="space-y-3">
              <p className="text-sm text-green-200" aria-live="polite">Запись активна · {frameCount} кадров · {segments.length} границ размечено</p>
              <button type="button" className="btn btn-outline w-full" onClick={markBoundary} disabled={!enoughFrames || (currentSegmentKind === 'sign' && !currentGloss.trim()) || (nextSegmentKind === 'sign' && !nextGloss.trim())}>Отметить границу и следующий сегмент</button>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn btn-accent" onClick={finishRecording} disabled={!enoughFrames}>Завершить</button>
                <button type="button" className="btn btn-outline" onClick={cancelRecording}>Отменить</button>
              </div>
              <p className="text-xs text-white/45">Кнопка границы завершает текущий сегмент и начинает следующий. Границы задаёт сборщик. До 300 кадров на запись и 600 на вкладку, включая кадры за выбранными границами.</p>
            </div>
          )}
          {error && <p className="text-sm text-yellow-200" role="status">{error}</p>}
        </div>
      </div>

      <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5" aria-labelledby="drafts-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="drafts-title" className="font-semibold text-white">Черновики в памяти этой вкладки: {drafts.length}</h2>
            <p className="mt-1 text-sm text-white/75">Кадров в памяти · {storedFrames} из {MAX_DRAFT_FRAMES_PER_TAB}.
              Свободно для таймера · {Math.floor((MAX_DRAFT_FRAMES_PER_TAB - storedFrames) / (ISOLATED_MS / SAMPLE_INTERVAL_MS))}.</p>
            {completed.batches > 0 && <p className="mt-1 text-sm text-green-200" role="status">
              Партии, сверенные и убранные из памяти · {completed.batches}
            </p>}
            <p className="mt-1 text-sm text-white/50">Проверьте границы и метки. Сохраните JSON, затем удалите черновики перед сменой участника.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-accent" onClick={exportDataset} disabled={!consentConfirmed || isRecording || !!pending || !!previewDraft || drafts.length === 0}>Проверить и экспортировать landmarks</button>
            {classManifest && <button type="button" className="btn btn-outline" onClick={exportClassManifest}>Экспортировать class manifest</button>}
          </div>
        </div>
        {receipt && consentConfirmed && !cameraEnabled && !isRecording && !pending && !previewDraft &&
          <UzslBatchCheck key={receipt.id} receipt={receipt} count={drafts.length} onRelease={releaseBatch} />}
        {drafts.length === 0 ? (
          <p className="mt-4 text-sm text-white/45">Пока нет сохранённых последовательностей.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {drafts.map(({ recording: draft, selection }) => (
              <li key={draft.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 p-3 text-sm">
                <span className="min-w-0 flex-1 break-words text-white/80">{draft.participantId} / {draft.sessionId} · {selection
                  ? 'Для экспорта ' + (selection.endFrame - selection.startFrame) + ' из ' + draft.frames.length + ' кадров'
                  : draft.frames.length + ' кадров'} · {draft.segments.map((segment) => segment.kind === 'sign' ? segment.gloss : segment.kind).join(' → ')}</span>
                <button type="button" className="btn btn-outline btn-sm" disabled={isRecording} onClick={() => {
                  setCameraEnabled(false);
                  setPreviewDraftId(draft.id);
                }}>Просмотреть</button>
                <button type="button" className="btn btn-outline btn-sm" disabled={isRecording} onClick={() => setDrafts(previous => previous.filter(item => item.recording.id !== draft.id))}>Удалить запись</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {pending && <UzslSequenceReview frames={pending.frames} segments={[]} pendingGloss={pending.gloss}
        forEvaluation={forEvaluation} baselineEvaluation={baselineEvaluation} onClose={() => setPending(null)} onConfirm={confirmSelection} />}
      {previewDraft && <UzslSequenceReview frames={previewDraft.recording.frames}
        segments={previewDraft.recording.segments} initial={previewDraft.selection}
        forEvaluation={previewDraft.recording.purpose === 'research-evaluation' || previewDraft.recording.purpose === 'baseline-evaluation'}
        baselineEvaluation={previewDraft.recording.purpose === 'baseline-evaluation'}
        onClose={() => setPreviewDraftId(null)}
        onConfirm={consentConfirmed && previewDraft.recording.segments.length === 1 &&
          previewDraft.recording.segments[0].kind === 'sign' ? confirmSelection : undefined} />}
    </section>
  );
}
