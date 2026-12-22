import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TimedGestureRecorder } from '../components/TimedGestureRecorder';
import spec from '../data/uzslBaseline.json';
import { openBaselineGraph } from '../services/uzslBrowserModel';
import { clipSuggestions, clipWindow, type ClipFrame } from '../services/uzslClip';
import { uzslDisplayName } from '../services/uzslInference';

type Model = Awaited<ReturnType<typeof openBaselineGraph>>;
type Result = { ids: number[]; count: number; duration: number; visible: number };

export default function UzSLClipPage() {
  const [params] = useSearchParams();
  const [target, setTarget] = useState(() => spec.labels.indexOf(params.get('target') ?? ''));
  const model = useRef<Model>();
  const controller = useRef<AbortController>();
  const [state, setState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => () => {
    controller.current?.abort();
    void model.current?.release();
    model.current = undefined;
  }, []);

  async function load(file?: File) {
    if (state !== 'idle') return;
    const task = new AbortController();
    controller.current = task;
    setError('');
    setState('loading');
    try {
      const graph = await openBaselineGraph(task.signal, file);
      if (task.signal.aborted) { await graph.release(); return; }
      model.current = graph;
      setState('ready');
    } catch (cause) {
      if (task.signal.aborted) return;
      task.abort();
      setState('idle');
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить модель.');
    }
  }

  async function classify(frames: ClipFrame[]) {
    if (!model.current) throw new Error('Сначала загрузите модель.');
    const input = clipWindow(frames);
    const count = frames.length;
    const duration = frames[count - 1].timestampMs - frames[0].timestampMs;
    const visible = frames.filter(f => f.landmarks.slice(1536).some(Boolean)).length;
    const ids = clipSuggestions(await model.current.predict(input));
    if (!controller.current?.signal.aborted) setResult({ ids, count, duration, visible });
  }

  return <section className="mx-auto max-w-4xl space-y-5" lang="ru">
    <header className="space-y-3">
      <Link className="text-sm text-green-300 underline" to="/learn">← Все 50 жестов UzSL</Link>
      <h1 className="text-4xl font-semibold">Проверка <span className="text-green-300">целого жеста</span></h1>
      <p className="max-w-2xl text-white/75">Покажите одно движение от начала до конца. Здесь можно использовать одну или две руки.
        Приложение распределит 32 кадра по всей записи и покажет три варианта основной модели.</p>
    </header>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="card min-w-0 space-y-4">
        <label className="block text-sm">Слово для самопроверки
          <select className="input mt-1 w-full" disabled={active} value={target}
            onChange={e => { setResult(null); setTarget(Number(e.target.value)); }}>
            <option value={-1}>Без выбранного слова</option>
            {spec.labels.map((id, index) => <option key={id} value={index}>{uzslDisplayName(id)}</option>)}
          </select>
        </label>
        <p className="text-sm text-white/70">Выбранное слово не передаётся модели. Камера отслеживает лицо, тело и кисти через MediaPipe с jsDelivr. Видео и координаты остаются на устройстве.</p>
        {state !== 'ready' ? <>
          <button className="btn btn-accent w-full" disabled={state === 'loading'} onClick={() => void load()}>
            {state === 'loading' ? 'Загрузка…' : 'Загрузить модель · 7,1 МБ'}
          </button>
          <p className="text-sm text-white/70">Веса загружаются с GitHub. Камера включается отдельно.</p>
          <details className="text-sm"><summary className="cursor-pointer underline">Открыть локальный файл</summary>
            <input type="file" className="mt-2 w-full" accept=".pth" aria-label="best_model.pth" disabled={state === 'loading'}
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void load(file);
              }}/>
          </details>
        </> : <TimedGestureRecorder hands="clip" testing onActive={value => {
          if (value) setResult(null);
          setActive(value);
        }} onComplete={classify} />}
        {error && <p className="break-words text-sm text-amber-200" role="alert">{error}</p>}
      </div>
      <div className="card min-w-0 space-y-3">
        <h2 className="text-xl font-semibold">Варианты модели</h2>
        <div role="status">
          {result ? <>
            {target >= 0 && <p className="mb-3 font-semibold text-green-300">
              {uzslDisplayName(spec.labels[target])} · {result.ids.includes(target)
                ? 'место ' + (result.ids.indexOf(target) + 1) + ' из трёх' : 'в тройку не попало'}
            </p>}
            <ol className="space-y-2">{result.ids.map((id, index) =>
              <li key={id} className="rounded-xl border border-white/15 p-3">
                <span className="mr-3 font-mono text-green-300">{index + 1}</span>{uzslDisplayName(spec.labels[id])}
              </li>)}</ol>
            <p className="mt-3 text-sm text-white/65">Кадров с рукой · {result.visible} из {result.count} · {(result.duration / 1000).toFixed(1)} с</p>
          </> : <p className="text-white/65">Три подсказки появятся после завершения жеста.</p>}
        </div>
        {result && <button className="text-sm underline" onClick={() => setResult(null)}>Отклонить варианты</button>}
        <p className="text-sm text-white/65">Это эксперимент с границами жеста. Модель может предложить слово даже для незнакомого движения.
          Совпадение не подтверждает правильность выполнения. Подсказки не добавляются в историю разговора.</p>
        <Link className="block text-sm text-green-300 underline" to="/talk">К потоковому распознаванию →</Link>
      </div>
    </div>
  </section>;
}
