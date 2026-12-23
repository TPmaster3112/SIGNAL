import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TimedGestureRecorder } from '../components/TimedGestureRecorder';
import spec from '../data/uzslBaseline.json';
import { openBaselineGraph } from '../services/uzslBrowserModel';
import { clipStats, clipSuggestions, clipWindow, type ClipFrame } from '../services/uzslClip';
import { useRemoteClip } from '../hooks/useRemoteClip';
import { baselineSelfCheckReport, recordBaselineSelfCheck, type BaselineSelfCheck } from '../services/uzslBaselineSelfCheck';
import { appendUzslWord, PHRASE_LIMIT } from '../services/uzslPhrase';
import { UZSL_SERVER, uzslDisplayName } from '../services/uzslInference';

type Model = Awaited<ReturnType<typeof openBaselineGraph>>;
type ClipStats = ReturnType<typeof clipStats>;
type Result = ClipStats & { ids: number[] };

export default function UzSLClipPage() {
  const [params] = useSearchParams();
  const [target, setTarget] = useState(() => spec.labels.indexOf(params.get('target') ?? ''));
  const model = useRef<Model>();
  const controller = useRef<AbortController>();
  const [state, setState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [pending, setPending] = useState<ClipStats | null>(null);
  const [phrase, setPhrase] = useState('');
  const [phraseNotice, setPhraseNotice] = useState('');
  const [selfCheck, setSelfCheck] = useState<BaselineSelfCheck | null>(null);
  const resetRemote = useCallback(() => {
    setPending(null);
    setResult(null);
    setActive(false);
    setTarget(index => index < spec.labels.length ? index : -1);
  }, []);
  const remote = useRemoteClip(resetRemote);
  const {phase, contract} = remote.session;
  const labels = contract?.labels ?? spec.labels;
  const choosing = phase === 'idle' && state !== 'ready';
  const locked = active || phase === 'pending' || phase === 'sending' || phase === 'connecting';
  const selfCheckReport = selfCheck === null ? null : baselineSelfCheckReport(selfCheck);

  useEffect(() => () => {
    controller.current?.abort();
    void model.current?.release();
    model.current = undefined;
  }, []);

  async function load(file?: File) {
    if (state !== 'idle') return;
    remote.clearError();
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
    const stats = clipStats(frames);
    if (phase === 'ready') {
      remote.prepare(frames);
      setPending(stats);
      return;
    }
    if (!model.current) throw new Error('Сначала загрузите модель.');
    const ids = clipSuggestions(await model.current.predict(clipWindow(frames)));
    if (!controller.current?.signal.aborted) {
      setResult({ ids, ...stats });
      setSelfCheck(previous => previous === null ? null : recordBaselineSelfCheck(previous, target, ids));
    }
  }

  async function confirmUpload() {
    if (!pending) return;
    const ids = await remote.confirm();
    if (ids) {
      setResult({ids, ...pending});
      setPending(null);
    }
  }

  function addToPhrase(id: number) {
    if (locked || !result?.ids.includes(id) || !labels[id]) return;
    const next = appendUzslWord(phrase, uzslDisplayName(labels[id]));
    if (next === null) { setPhraseNotice('Фраза слишком длинная. Сократите её перед добавлением.'); return; }
    setPhrase(next);
    setPhraseNotice('Слово добавлено.');
    setResult(null);
  }

  async function copyPhrase() {
    try {
      await navigator.clipboard.writeText(phrase);
      setPhraseNotice('Фраза скопирована.');
    } catch {
      setPhraseNotice('Не удалось скопировать автоматически. Выделите текст вручную.');
    }
  }

  function downloadSelfCheck() {
    if (!selfCheckReport?.totals.attempts) return;
    const blob = new Blob([JSON.stringify(selfCheckReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'signal-baseline-self-check.json';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function closeLocal() {
    controller.current?.abort();
    void model.current?.release();
    model.current = undefined;
    setState('idle');
    setResult(null);
    setError('');
  }

  return <section className="mx-auto max-w-4xl space-y-5" lang="ru">
    <header className="space-y-3">
      <Link className="text-sm text-green-300 underline" to="/learn">← Все 50 жестов UzSL</Link>
      <h1 className="text-4xl font-semibold">Проверка <span className="text-green-300">целого жеста</span></h1>
      <p className="max-w-2xl text-white/75">Покажите одно движение от начала до конца. Здесь можно использовать одну или две руки.
        Приложение распределит 32 кадра по всей записи и покажет три варианта выбранной модели.</p>
    </header>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="card min-w-0 space-y-4">
        <label className="block text-sm">Слово для самопроверки
          <select className="input mt-1 w-full" disabled={locked} value={target}
            onChange={e => { setResult(null); setTarget(Number(e.target.value)); }}>
            <option value={-1}>Без выбранного слова</option>
            {labels.map((id, index) => <option key={id} value={index}>{uzslDisplayName(id)}</option>)}
          </select>
        </label>
        <p className="text-sm text-white/70">Выбранное слово не передаётся модели. Камера отслеживает лицо, тело и кисти через MediaPipe с jsDelivr. Видео остаётся на устройстве.</p>
        {choosing && <>
          <h2 className="text-xl font-semibold">На устройстве · {spec.labels.length} жестов</h2>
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
          {UZSL_SERVER && <details className="space-y-2 border-t border-white/15 pt-3 text-sm">
            <summary className="cursor-pointer text-green-300">Проверка на сервере</summary>
            <p className="break-words">Сервер {UZSL_SERVER.url} сообщит, какие классы доступны.
              Для этого запроса камера и запись жеста не нужны.</p>
            <p>Отправка координат лица и рук потребует отдельного подтверждения после записи.</p>
            <button className="btn btn-outline btn-sm" disabled={state === 'loading'}
              onClick={() => { setError(''); void remote.connect(); }}>Запросить список жестов сервера</button>
          </details>}
        </>}
        {phase === 'connecting' && <p role="status">Получаем список классов с сервера…</p>}
        {contract && <div className="space-y-2 text-sm">
          <h2 className="text-xl font-semibold">Классов на сервере · {labels.length}</h2>
          <p className="break-words text-white/75">{UZSL_SERVER?.url}</p>
          <p>До вашего подтверждения координаты остаются на устройстве. При уходе со страницы запись удаляется.</p>
        </div>}
        {state === 'ready' && <p className="text-sm text-green-200">На устройстве · координаты остаются в браузере.</p>}
        {(state === 'ready' || phase === 'ready') && <TimedGestureRecorder hands="clip" testing onActive={value => {
          if (value) setResult(null);
          setActive(value);
        }} onComplete={classify} />}
        {phase === 'pending' && pending && <div className="space-y-3 rounded-xl border border-amber-300/40 p-3 text-sm">
          <p role="status">Камера выключена. Подготовлено кадров · {pending.count}.</p>
          <p>При отправке сервер получит время и координаты X и Y 118 точек лица и кистей для одной проверки.
            Это чувствительные данные. Сервис не сохраняет запись и не использует её для обучения.</p>
          <button className="btn btn-accent w-full" onClick={() => void confirmUpload()}>Отправить этот жест</button>
          <button className="btn btn-outline w-full" onClick={() => { remote.reject(); setPending(null); }}>Удалить без отправки</button>
        </div>}
        {phase === 'sending' && <p role="status" className="text-sm">Идёт проверка. При отмене сервер уже мог получить координаты.</p>}
        {phase !== 'idle' && <button className="text-sm underline" disabled={active} onClick={remote.close}>
          {phase === 'sending' || phase === 'connecting' ? 'Отменить запрос' : 'Завершить серверную проверку'}
        </button>}
        {state === 'ready' && !active && <button className="text-sm underline" onClick={closeLocal}>Сменить способ проверки</button>}
        {(error || remote.error) && <p className="break-words text-sm text-amber-200" role="alert">{error || remote.error}</p>}
      </div>
      <div className="card min-w-0 space-y-3">
        <h2 className="text-xl font-semibold">Варианты модели</h2>
        <div role="status">
          {result ? <>
            {target >= 0 && <p className="mb-3 font-semibold text-green-300">
              {uzslDisplayName(labels[target])} · {result.ids.includes(target)
                ? 'место ' + (result.ids.indexOf(target) + 1) + ' из трёх' : 'в тройку не попало'}
            </p>}
            <ol className="space-y-2">{result.ids.map((id, index) =>
              <li key={id} className="rounded-xl border border-white/15 p-3">
                <span className="mr-3 font-mono text-green-300">{index + 1}</span>{uzslDisplayName(labels[id])}
                <button type="button" className="btn btn-outline btn-sm mt-2 block w-full" disabled={locked}
                  aria-label={`Добавить ${uzslDisplayName(labels[id])} в фразу`}
                  onClick={() => addToPhrase(id)}>Добавить в фразу</button>
              </li>)}</ol>
            <p className="mt-3 text-sm text-white/65">Кадров с рукой · {result.visible} из {result.count} · {(result.duration / 1000).toFixed(1)} с</p>
          </> : <p className="text-white/65">Три подсказки появятся после завершения жеста.</p>}
        </div>
        {result && <button className="text-sm underline" onClick={() => setResult(null)}>Отклонить варианты</button>}
        <p className="text-sm text-white/65">Это эксперимент с границами жеста. Модель может предложить слово даже для незнакомого движения.
          Совпадение не подтверждает правильность выполнения. Подсказки не добавляются автоматически.</p>
        <section className="space-y-3 border-t border-white/15 pt-3" aria-label="Фраза для общения">
          <h3 className="text-lg font-semibold">Фраза для общения</h3>
          <p className="text-sm text-white/65">Выберите нужное слово из вариантов, затем покажите следующий жест.
            Можно исправить текст вручную. Это выбранные вами слова, а не перевод связной речи.</p>
          <label className="block text-sm">Текст фразы
            <textarea className="input mt-1 min-h-24 w-full resize-y text-lg" rows={3}
              maxLength={PHRASE_LIMIT} value={phrase}
              onChange={e => { setPhrase(e.target.value); setPhraseNotice(''); }}
              placeholder="Добавьте слово или напишите текст…" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline btn-sm" disabled={!phrase.trim()}
              onClick={() => void copyPhrase()}>Копировать фразу</button>
            <button type="button" className="btn btn-outline btn-sm" disabled={!phrase}
              onClick={() => { setPhrase(''); setPhraseNotice('Фраза очищена.'); }}>Очистить фразу</button>
          </div>
          <p className="text-xs text-white/65" role="status">{phraseNotice || 'Текст не отправляется автоматически и удаляется при выходе со страницы.'}</p>
        </section>
        {(state === 'ready' || selfCheckReport) && <section className="space-y-3 border-t border-white/15 pt-3" aria-label="Серия самопроверки">
          <h3 className="text-lg font-semibold">Серия самопроверки · локальная модель</h3>
          <p className="text-sm text-white/65">Заранее выбирайте слово и показывайте его. В отчёте только суммы попаданий и первых ответов по словам.
            Без видео, координат, имён и времени. Серверные, отменённые и незаданные попытки не учитываются.</p>
          {selfCheckReport ? <>
            <div className="grid grid-cols-3 gap-2 text-sm" role="status">
              <span>Попытки: {selfCheckReport.totals.attempts}</span>
              <span>Топ-1: {selfCheckReport.totals.top1}</span>
              <span>Топ-3: {selfCheckReport.totals.top3}</span>
            </div>
            {selfCheckReport.classes.length > 0 && <ul className="max-h-44 space-y-1 overflow-auto text-sm">
              {selfCheckReport.classes.map(row => <li key={row.classId} className="break-words">
                {uzslDisplayName(row.classId)}: первое место {row.top1}/{row.attempts}, в тройке {row.top3}/{row.attempts}
              </li>)}
            </ul>}
            <button className="btn btn-outline w-full" disabled={locked || !selfCheckReport.totals.attempts}
              onClick={downloadSelfCheck}>Скачать отчёт самопроверки</button>
            <button className="text-sm underline" disabled={locked} onClick={() => setSelfCheck({})}>Очистить серию</button>
            <p className="text-xs text-white/65">Серия хранится только до ухода со страницы; файл скачивается по вашему действию.
              Это самопроверка с выбранными вами словами, не независимая оценка или обучающие записи.</p>
          </> : <button className="btn btn-outline w-full" disabled={locked || state !== 'ready'}
            onClick={() => setSelfCheck({})}>Начать серию самопроверки</button>}
        </section>}
        <Link className="block text-sm text-green-300 underline" to="/talk">К потоковому распознаванию →</Link>
      </div>
    </div>
  </section>;
}
