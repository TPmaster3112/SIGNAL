import { useEffect, useMemo, useRef, useState } from 'react';
import { hasFaceReference, hasSampledFaceReference, MISSING_FACE_REFERENCE, type UzslAnnotatedSegment, type UzslFrameRange, type UzslLandmarkFrame } from '../services/uzslLandmarkDataset';
import { hasShoulderScale, normalizeFrame } from '../services/research/motion';

type Props = {
  frames: UzslLandmarkFrame[];
  segments: UzslAnnotatedSegment[];
  pendingGloss?: string;
  initial?: UzslFrameRange;
  forEvaluation: boolean;
  baselineEvaluation?: boolean;
  onClose: () => void;
  onConfirm?: (range: UzslFrameRange) => void;
};

export function UzslSequenceReview({ frames, segments, pendingGloss, initial, forEvaluation, baselineEvaluation = false, onConfirm, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(initial?.startFrame ?? 0);
  const [start, setStart] = useState(initial?.startFrame ?? 0);
  const [end, setEnd] = useState(initial?.endFrame ?? frames.length);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const frame = frames[index];
  const segment = segments.find(s => index >= s.startFrame && index < s.endFrame);
  const label = pendingGloss ?? (segment?.kind === 'sign' ? segment.gloss :
    segment?.kind === 'transition' ? 'Переход' : 'Фон');
  const count = end - start;
  const quality = useMemo(() => {
    const selected = frames.slice(start, end);
    const visible = selected.filter(f => f.handCount > 0).length;
    const anchors = selected.filter(f => forEvaluation && !baselineEvaluation ? hasShoulderScale(normalizeFrame(f.landmarks))
      : hasFaceReference(f.landmarks)).length;
    const issue = count < 8 ? 'Выберите минимум 8 кадров.'
      : visible < 8 || visible < count * .75 ? 'Руки должны быть видны минимум в 8 кадрах и в 75% выбранного отрезка.'
      : !forEvaluation && !hasSampledFaceReference(selected) ? MISSING_FACE_REFERENCE
      : '';
    // Keep failed observations in the denominator of independent evaluation.
    // The offline worker rechecks the raw coordinates and counts these separately.
    const missingScale = forEvaluation && (baselineEvaluation ? !hasSampledFaceReference(selected) : anchors < count * .75);
    return { visible, anchors, issue, missingScale };
  }, [frames, start, end, count, forEvaluation, baselineEvaluation]);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    canvas.width = 640;
    canvas.height = 360;
    context.fillStyle = '#0b1110';
    context.fillRect(0, 0, canvas.width, canvas.height);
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
  }, [frame]);

  useEffect(() => {
    if (!playing) return;
    const next = index + 1;
    const tick = window.setTimeout(() => {
      if (next >= end) setPlaying(false);
      else setIndex(next);
    }, next < end ? frames[next].timestampMs - frame.timestampMs : 100);
    return () => clearTimeout(tick);
  }, [playing, frame, frames, index, end]);

  function seek(frameIndex: number) {
    setPlaying(false);
    setIndex(frameIndex);
    setError('');
  }

  function confirm() {
    if (!onConfirm || quality.issue) return;
    try { onConfirm({ startFrame: start, endFrame: end }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось проверить запись.'); }
  }

  return <dialog ref={dialog} aria-labelledby="sequence-preview-title"
    onCancel={event => { event.preventDefault(); if (!pendingGloss) onClose(); }}
    className="m-auto max-h-[94dvh] w-[94vw] max-w-xl space-y-2 overflow-auto rounded-2xl border border-white/15 bg-[#101614] p-4 text-white backdrop:bg-black/85 sm:p-5">
    <header>
      <h2 id="sequence-preview-title" className="text-xl font-semibold">
        {onConfirm ? 'Уточните границы жеста' : 'Проверка последовательности'}
      </h2>
      <p className="mt-1 break-words text-sm text-white/75">{label} · {forEvaluation ? 'Только проверка модели' : 'Сбор записей'}</p>
      {pendingGloss && <p className="mt-1 text-sm text-amber-100">Сохранение только после подтверждения.</p>}
    </header>
    <canvas ref={canvasRef} className="mx-auto aspect-video max-h-[28dvh] w-full rounded-xl bg-[#0b1110] object-contain"
      aria-label="Положение рук по координатам" role="img" />
    <div className="space-y-1">
      <p className="text-sm text-white/80">Кадр {index + 1} из {frames.length} · {frame.timestampMs} мс · Рук {frame.handCount}</p>
      <input type="range" min={1} max={frames.length} value={index + 1} onChange={event => seek(Number(event.target.value) - 1)}
        className="h-7 w-full accent-green-400" aria-label="Кадр для просмотра" />
      <div className="flex flex-wrap gap-1">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => {
          if (!playing && (index < start || index >= end - 1)) setIndex(start);
          setPlaying(!playing);
        }}>{playing ? 'Пауза' : 'Смотреть'}</button>
        {onConfirm && <>
          <button type="button" className="btn btn-outline btn-sm" disabled={index >= end}
            onClick={() => { seek(index); setStart(index); }}>Начало здесь</button>
          <button type="button" className="btn btn-outline btn-sm" disabled={index < start}
            onClick={() => { seek(index); setEnd(index + 1); }}>Конец здесь</button>
        </>}
      </div>
    </div>
    {onConfirm && <div className="space-y-2 rounded-xl border border-white/10 p-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <strong className="text-green-200">Кадры {start + 1}–{end} · всего {count}</strong>
        <button type="button" className="underline" onClick={() => { setStart(0); setEnd(frames.length); seek(0); }}>Вся запись</button>
      </div>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-white/10">
        <div className="h-full bg-green-300" style={{marginLeft: (100 * start / frames.length) + '%', width: (100 * count / frames.length) + '%'}} />
      </div>
      <p>С руками {quality.visible} из {count} · {forEvaluation && !baselineEvaluation ? 'С плечами' : 'С лицом'} {quality.anchors} из {count}</p>
      {!quality.issue && quality.missingScale && <p className="text-amber-200">
        {baselineEvaluation ? 'Не виден ориентир лица для основной модели. Сохраните попытку для учёта пропуска.' : 'Для проверки модели оба плеча нужны минимум в 75% кадров. Если это попытка из серии, сохраните её для учёта пропуска.'}
      </p>}
      {quality.issue && <p role="status" className="text-amber-200">{quality.issue}</p>}
      <p className="text-white/70">Отметьте ползунком первый и последний кадр. Обе границы входят в отрезок.</p>
    </div>}
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {onConfirm && <button type="button" className="btn btn-accent btn-sm" disabled={!!quality.issue} onClick={confirm}>
        {!quality.issue && quality.missingScale ? 'Подтвердить границы для учёта пропуска'
          : pendingGloss ? 'Подтвердить границы и сохранить' : 'Сохранить границы'}
      </button>}
      <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
        {pendingGloss ? 'Удалить попытку' : 'Закрыть без изменений'}
      </button>
    </div>
  </dialog>;
}
