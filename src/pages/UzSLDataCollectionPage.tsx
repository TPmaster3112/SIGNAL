import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { hashCanonicalObject } from '../services/uzslHash';
import { readAndValidateJsonFile } from '../services/uzslJsonIo';
import { cameraService } from '../services/camera';
import { handTrackingService, type HandTrackingResult } from '../services/handTracking';
import { hasShoulderScale, normalizeFrame } from '../services/research/motion';
import { UZSL_50_WORDS } from '../data/uzslVocabulary';
import {
  buildUzslLandmarkDataset,
  validateUzslLandmarkDataset,
  validateUzslClassManifest,
  type UzslClassManifest,
  type UzslAnnotatedSegment,
  type UzslLandmarkFrame,
  type UzslLandmarkUtterance,
} from '../services/uzslLandmarkDataset';

const SAMPLE_INTERVAL_MS = 100;
const MAX_FRAMES_PER_UTTERANCE = 300;
const MAX_DRAFT_FRAMES_PER_TAB = 600;
const BASE_CLASSES = UZSL_50_WORDS.map(({ id, uzbek }) => ({ id, gloss: uzbek }));
const BASE_CLASS_IDS = BASE_CLASSES.map(({ id }) => id);

export default function UzSLDataCollectionPage() {
  const [params] = useSearchParams();
  const [forEvaluation, setForEvaluation] = useState(() => params.get('purpose') === 'research-evaluation');
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const manifestInputRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<{ startedAt: number; lastSampleAt: number; maxFrames: number; limitReported: boolean; frames: UzslLandmarkFrame[] } | null>(null);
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
  const [drafts, setDrafts] = useState<UzslLandmarkUtterance[]>([]);
  const [classOptions, setClassOptions] = useState(BASE_CLASSES);
  const [classManifest, setClassManifest] = useState<UzslClassManifest | null>(null);
  const [readingManifest, setReadingManifest] = useState(false);
  const [previewDraftId, setPreviewDraftId] = useState<string | null>(null);
  const [previewFrameIndex, setPreviewFrameIndex] = useState(0);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [error, setError] = useState('');
  const previewDraft = drafts.find((draft) => draft.id === previewDraftId) || null;
  const currentDefinition = classManifest?.classes.find(entry => entry.id === currentGloss);
  const currentClassRepetitions = currentGloss
    ? drafts.reduce((count, draft) => count + draft.segments.filter((segment) => segment.kind === 'sign' && segment.gloss === currentGloss).length, 0)
    : 0;

  const loadClassManifest = async (file?: File) => {
    if (!file || drafts.length || isRecording || readingManifest) return;
    setReadingManifest(true);
    try {
      const result = await readAndValidateJsonFile<UzslClassManifest>(file,
        (value) => validateUzslClassManifest(value, BASE_CLASS_IDS));
      if (!result.ok || !result.data) throw new Error(result.errors.join(' '));
      const manifest = result.data;
      const parsed = manifest.classes.map(({ id, gloss, evaluationOnly }) => ({
        id, gloss: evaluationOnly ? gloss + ' · только тест' : gloss,
      }));
      setClassOptions(parsed);
      setClassManifest(manifest);
      setCurrentGloss(parsed[0].id);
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
      if (capture.frames.length >= capture.maxFrames) {
        if (!capture.limitReported) {
          capture.limitReported = true;
          setError('Yozuv hajmi chegarasiga yetdi. Hozir yozuvni yakunlang yoki bekor qiling.');
        }
        return;
      }
      const now = result.timestamp;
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
      const ready = await handTrackingService.initialize();
      if (!active) return;
      if (!ready) {
        setCameraError('Не удалось загрузить MediaPipe. Проверьте соединение.');
        stopCapture();
        return;
      }
      if (videoRef.current) void handTrackingService.start(videoRef.current);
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
    if (!isRecording && drafts.length === 0) return;
    const warnUnsaved = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnUnsaved);
    return () => window.removeEventListener('beforeunload', warnUnsaved);
  }, [isRecording, drafts.length]);

  useEffect(() => {
    if (!previewDraft || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    const context = canvas.getContext('2d');
    if (!context) return;
    canvas.width = 640;
    canvas.height = 360;
    context.fillStyle = '#0b1110';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const frame = previewDraft.frames[Math.min(previewFrameIndex, previewDraft.frames.length - 1)];
    const rightStart = 468 * 3 + 33 * 4;
    const handGroups = [
      { offset: rightStart, color: '#C7FF00' },
      { offset: rightStart + 21 * 3, color: '#FF4DCE' },
    ];
    const connections = [
      [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
      [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
      [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
    ];
    handGroups.forEach(({ offset, color }) => {
      const points = Array.from({ length: 21 }, (_, index) => ({
        x: frame.landmarks[offset + index * 3],
        y: frame.landmarks[offset + index * 3 + 1],
      }));
      if (points.every((point) => point.x === 0 && point.y === 0)) return;
      context.strokeStyle = color;
      context.lineWidth = 3;
      connections.forEach(([start, end]) => {
        const first = points[start];
        const second = points[end];
        if ((first.x === 0 && first.y === 0) || (second.x === 0 && second.y === 0)) return;
        context.beginPath();
        context.moveTo(first.x * canvas.width, first.y * canvas.height);
        context.lineTo(second.x * canvas.width, second.y * canvas.height);
        context.stroke();
      });
      context.fillStyle = color;
      points.forEach((point) => {
        if (point.x === 0 && point.y === 0) return;
        context.beginPath();
        context.arc(point.x * canvas.width, point.y * canvas.height, 4, 0, Math.PI * 2);
        context.fill();
      });
    });
  }, [previewDraft, previewFrameIndex]);

  useEffect(() => {
    if (!previewDraft || !isPlayingPreview) return;
    const timer = window.setInterval(() => {
      setPreviewFrameIndex((index) => (index + 1) % previewDraft.frames.length);
    }, SAMPLE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [previewDraft, isPlayingPreview]);

  const startRecording = () => {
    setError('');
    if (!consentConfirmed) return setError('Avval ishtirokchining aniq roziligini tasdiqlang.');
    if (!participantId.trim() || !sessionId.trim()) return setError('Ishtirokchi va sessiya ID sini kiriting.');
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(participantId.trim())) return setError('ID участника должен быть псевдонимным кодом 3–40 символов: буквы, цифры, _ или -. Не вводите имя или контакты.');
    if (!/^[A-Za-z0-9_-]{3,60}$/.test(sessionId.trim())) return setError('ID сессии должен содержать только буквы, цифры, _ или -.');
    if (currentSegmentKind === 'sign' && !currentGloss.trim()) return setError('Avval birinchi ishora glossini kiriting.');
    if (!cameraEnabled || !tracking) return setError('Kamera kuzatuvi hali tayyor emas.');
    const storedFrames = drafts.reduce((sum, draft) => sum + draft.frames.length, 0);
    const maxFrames = Math.min(MAX_FRAMES_PER_UTTERANCE, MAX_DRAFT_FRAMES_PER_TAB - storedFrames);
    if (maxFrames < (currentSegmentKind === 'sign' ? 8 : 2)) return setError('Xotira chegarasiga yetdi. Eksport qiling yoki o‘chirish orqali joy bo‘shating.');
    const now = performance.now();
    captureRef.current = { startedAt: now, lastSampleAt: now - SAMPLE_INTERVAL_MS, maxFrames, limitReported: false, frames: [] };
    setSegments([]);
    setFrameCount(0);
    setIsRecording(true);
  };

  const markBoundary = () => {
    const capture = captureRef.current;
    const gloss = currentGloss.trim();
    const upcomingGloss = nextGloss.trim();
    if (!capture || (currentSegmentKind === 'sign' && !gloss) || (nextSegmentKind === 'sign' && !upcomingGloss)) {
      return setError('Joriy va keyingi segment turi/klassini tekshiring.');
    }
    const startFrame = segments.length ? segments[segments.length - 1].endFrame : 0;
    const endFrame = capture.frames.length;
    if (endFrame - startFrame < 2) return setError('Chegarani belgilashdan oldin kamida ikki yangi kadr kuting.');
    if (capture.maxFrames - endFrame < (nextSegmentKind === 'sign' ? 8 : 2)) {
      return setError('Недостаточно места для следующего сегмента. Завершите запись.');
    }
    if (currentSegmentKind === 'sign') {
      const visible = capture.frames.slice(startFrame).filter((frame) => frame.handCount > 0).length;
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

  const finishRecording = () => {
    const capture = captureRef.current;
    if (!capture) return;
    const lastGloss = currentGloss.trim();
    const startFrame = segments.length ? segments[segments.length - 1].endFrame : 0;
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
      if (signedFrames.length < 8) return setError('Каждый сегмент знака должен содержать минимум 8 кадров (около 0,8 секунды). Продолжите запись и отметьте границу позднее.');
      const visible = signedFrames.filter((frame) => frame.handCount > 0).length;
      if (visible < 8 || visible / signedFrames.length < 0.75) {
        return setError('Качество записи: в сегменте знака руки должны быть видны минимум на 8 кадрах и не менее чем на 75% кадров. Проверьте кадрирование и запишите повторение заново.');
      }
    }
    const recording: UzslLandmarkUtterance = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      language: 'uzsl',
      participantId: participantId.trim(),
      sessionId: sessionId.trim(),
      consentConfirmed: true,
      purpose: forEvaluation ? 'research-evaluation' : 'collection',
      source: 'SIGNAL browser landmark recorder',
      boundaryMethod: 'human-marked',
      nominalSampleRateHz: 10,
      frames: capture.frames,
      segments: finalSegments.map(segment => {
        if (segment.kind !== 'sign' || BASE_CLASS_IDS.includes(segment.gloss)) return segment;
        const definition = classManifest?.classes.find(entry => entry.id === segment.gloss);
        return definition ? { ...segment, definitionSha256: hashCanonicalObject(definition) } : segment;
      }),
    };
    captureRef.current = null;
    setIsRecording(false);
    setSegments([]);
    setCurrentGloss('');
    setCurrentSegmentKind('sign');
    setNextGloss('');
    setNextSegmentKind('sign');
    if (capture.frames.length < 2 || finalSegments.length === 0) {
      setError('Yaroqli yozuv uchun kamida bitta belgilangan ishora va ikki kadr kerak.');
      return;
    }
    setError('');
    setDrafts((previous) => [...previous, recording]);
    setFrameCount(0);
  };

  const cancelRecording = () => {
    captureRef.current = null;
    setIsRecording(false);
    setFrameCount(0);
    setSegments([]);
    setError('Joriy yozuv bekor qilindi.');
  };

  const exportDataset = () => {
    if (!consentConfirmed || isRecording) return;
    const dataset = buildUzslLandmarkDataset(drafts);
    const problems = validateUzslLandmarkDataset(dataset);
    if (problems.length) return setError(problems.join(' '));
    const blob = new Blob([JSON.stringify(dataset)], { type: 'application/json' });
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
        <h1 id="collection-title" className="text-3xl font-semibold text-white md:text-5xl">Сбор последовательностей UzSL</h1>
        <p className="max-w-3xl text-white/60">
          Запись начинается только после явного подтверждения и нажатия кнопки. Координаты остаются в памяти вкладки до экспорта. Видео не записывается и не отправляется. Границы знаков размечаются вручную.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <div className="space-y-4">
          <div className="relative camera-preview min-h-64 overflow-hidden">
            <video ref={videoRef} className="camera-video" autoPlay playsInline muted aria-label="Предпросмотр камеры" />
            <canvas ref={canvasRef} className="landmark-canvas" aria-hidden="true" />
            {cameraError && <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/80 p-3 text-sm text-pink-200" role="alert">{cameraError}</p>}
          </div>
          <p className="text-sm text-white/55" aria-live="polite">
            {tracking ? `Кадр отслеживания готов · обнаружено рук: ${tracking.hands.length}` : 'Ожидание камеры и MediaPipe…'}
          </p>
          {forEvaluation && tracking?.signVector && <p role="status" className="text-sm text-white/80">
            {hasShoulderScale(normalizeFrame(tracking.signVector)) ? 'Плечи отслеживаются.'
              : 'Покажите оба плеча. Для оценки модели расстояние между ними должно определяться минимум в 75% кадров жеста.'}
          </p>}
        </div>

        <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5">
          <label className="block space-y-1 text-sm text-white/75">
            Псевдонимный ID участника
            <input className="input w-full" value={participantId} onChange={(event) => { setParticipantId(event.target.value); setConsentConfirmed(false); setCameraEnabled(false); }} placeholder="например, signer-001 — не имя" disabled={isRecording || drafts.length > 0} />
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
                  <span className="text-xs text-white/45">Записано повторений этого класса в текущей вкладке: {currentClassRepetitions}</span>
                </label>
              )}
            </>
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
            <select className="input w-full" value={forEvaluation ? 'research-evaluation' : 'collection'}
              disabled={isRecording || drafts.length > 0 || consentConfirmed}
              onChange={event => setForEvaluation(event.target.value === 'research-evaluation')}>
              <option value="collection">Сбор для последующего рассмотрения</option>
              <option value="research-evaluation">Только проверка модели с 1 456 метками</option>
            </select>
          </label>
          {forEvaluation && <p className="text-sm text-green-200">
            Эти записи можно использовать только для проверки внешней модели. Обучение по ним заблокировано.
            Сохраняйте их отдельно от набора для обучения.
          </p>}
          <label className="flex gap-3 text-sm leading-relaxed text-white/70">
            <input type="checkbox" checked={consentConfirmed} onChange={(event) => {
              if (!event.target.checked && isRecording) cancelRecording();
              setConsentConfirmed(event.target.checked);
              if (!event.target.checked) setCameraEnabled(false);
            }} className="mt-1 accent-green-400" />
            {forEvaluation
              ? 'Участник дал явное согласие на запись координат и локальную проверку внешней модели без обучения.'
              : 'Участник дал явное информированное согласие на локальную запись координат для исследования и возможного обучения.'}
          </label>
          {currentSegmentKind === 'sign' && currentDefinition?.description &&
            <p className="rounded-lg bg-white/5 p-3 text-sm break-words">{currentDefinition.description}</p>}
          {consentConfirmed && <button className="btn btn-outline btn-sm" type="button" onClick={() => {
            if (cameraEnabled && isRecording) cancelRecording();
            setCameraEnabled(!cameraEnabled);
          }}>{cameraEnabled ? 'Выключить камеру' : 'Включить камеру'}</button>}
          <p className="text-xs leading-relaxed text-white/45">
            Координаты лица, тела и рук чувствительны. Согласие на запись само по себе не разрешает обучение. После экспорта удалите черновики перед сменой участника. Экспортируйте файл локально и не публикуйте записи без отдельного разрешения на распространение.
          </p>
          {!isRecording ? (
            <button type="button" className="btn btn-accent w-full" onClick={startRecording} disabled={!consentConfirmed || !cameraEnabled || !tracking || readingManifest}>Начать запись последовательности</button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-green-200" aria-live="polite">Запись активна · {frameCount} кадров · {segments.length} границ размечено</p>
              <button type="button" className="btn btn-outline w-full" onClick={markBoundary} disabled={(currentSegmentKind === 'sign' && !currentGloss.trim()) || (nextSegmentKind === 'sign' && !nextGloss.trim())}>Отметить границу и следующий сегмент</button>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn btn-accent" onClick={finishRecording}>Завершить</button>
                <button type="button" className="btn btn-outline" onClick={cancelRecording}>Отменить</button>
              </div>
              <p className="text-xs text-white/45">Кнопка границы завершает текущий gloss и начинает следующий. Границы задаёт сборщик. Один черновик — до 30 секунд, вся вкладка — до 60 секунд landmark-данных.</p>
            </div>
          )}
          {error && <p className="text-sm text-yellow-200" role="status">{error}</p>}
        </div>
      </div>

      <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5" aria-labelledby="drafts-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="drafts-title" className="font-semibold text-white">Черновики в памяти этой вкладки: {drafts.length}</h2>
            <p className="mt-1 text-sm text-white/50">Проверьте метки и число кадров, удалите ошибочные записи, затем экспортируйте JSON.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-accent" onClick={exportDataset} disabled={!consentConfirmed || isRecording || drafts.length === 0}>Проверить и экспортировать landmarks</button>
            {classManifest && <button type="button" className="btn btn-outline" onClick={exportClassManifest}>Экспортировать class manifest</button>}
          </div>
        </div>
        {drafts.length === 0 ? (
          <p className="mt-4 text-sm text-white/45">Пока нет сохранённых последовательностей.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 p-3 text-sm">
                <span className="min-w-0 flex-1 text-white/80">{draft.participantId} / {draft.sessionId} · {draft.frames.length} кадров · {draft.segments.map((segment) => segment.kind === 'sign' ? segment.gloss : segment.kind).join(' → ')}</span>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => { setPreviewDraftId(draft.id); setPreviewFrameIndex(0); setIsPlayingPreview(false); }}>Просмотреть</button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setDrafts((previous) => previous.filter((item) => item.id !== draft.id))}>Удалить запись</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {previewDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" role="presentation" onClick={() => { setPreviewDraftId(null); setIsPlayingPreview(false); }}>
          <section className="w-full max-w-2xl space-y-4 rounded-2xl border border-white/10 bg-[#101614] p-4 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="sequence-preview-title" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="sequence-preview-title" className="text-xl font-semibold text-white">Landmark sequence review</h2>
                <p className="mt-1 text-sm text-white/50">{previewDraft.participantId} · {previewDraft.frames.length} frames · {previewDraft.segments.length} annotations</p>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { setPreviewDraftId(null); setIsPlayingPreview(false); }} aria-label="Close sequence preview">Close</button>
            </div>
            <canvas ref={previewCanvasRef} className="aspect-video w-full rounded-xl border border-white/10" aria-label="Landmark frame preview; no camera video is stored" role="img" />
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-white/65">
              <span>Frame {previewFrameIndex + 1} / {previewDraft.frames.length} · {previewDraft.frames[previewFrameIndex]?.timestampMs} ms · {previewDraft.frames[previewFrameIndex]?.handCount} hands</span>
              <span>{previewDraft.segments.find((segment) => previewFrameIndex >= segment.startFrame && previewFrameIndex < segment.endFrame)?.kind === 'sign'
                ? previewDraft.segments.find((segment) => previewFrameIndex >= segment.startFrame && previewFrameIndex < segment.endFrame)?.gloss
                : previewDraft.segments.find((segment) => previewFrameIndex >= segment.startFrame && previewFrameIndex < segment.endFrame)?.kind || 'Unlabelled'}</span>
            </div>
            <input type="range" min={0} max={Math.max(0, previewDraft.frames.length - 1)} value={previewFrameIndex} onChange={(event) => setPreviewFrameIndex(Number(event.target.value))} className="w-full accent-green-400" aria-label="Sequence frame" />
            <button type="button" className="btn btn-accent" onClick={() => setIsPlayingPreview((playing) => !playing)}>{isPlayingPreview ? 'Pause' : 'Play at 10 FPS'}</button>
          </section>
        </div>
      )}
    </section>
  );
}
