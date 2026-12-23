import { useEffect, useMemo, useRef, useState } from 'react';
import { PERSONAL_UZSL_MODE, personalSignsForMode } from '../data/signLanguages';
import { useNavigate } from 'react-router-dom';
import type { Landmark } from '../services/handTracking';
import { PersonalVocabularyCheck } from './PersonalVocabularyCheck';
import { runPersonalJob } from '../services/personalWorker';
import { buildSignTemplates, personalConfig } from '../services/recognition';
import { useSignStore, type Sign } from '../store/signStore';
import { TimedGestureRecorder } from './TimedGestureRecorder';
import { showError } from './Toaster';

export function PersonalSignPanel({ sign, active, onActive, openSign }: {
  sign: Sign;
  active: boolean;
  onActive: (active: boolean) => void;
  openSign: (id: string) => void;
}) {
  const navigate = useNavigate();
  const [config] = useState(personalConfig);
  const required = config.minSamples;
  const { signs, addSample, deleteSample } = useSignStore();
  const [twoHands, setTwoHands] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const attempt = useRef<AbortController|null>(null);
  const total = sign.samples.length;
  const paired = total ? sign.samples[0].landmarks[0].length === 42 : twoHands;
  const uzsl = sign.languageCode === 'uzsl';
  const vocabulary = useMemo(() => personalSignsForMode(signs, uzsl ? PERSONAL_UZSL_MODE : 'all'), [signs, uzsl]);
  const trained = vocabulary.filter(item => item.samples.length >= required);
  const canTest = total >= required;
  const hasAlternative = trained.some(item => item.id !== sign.id &&
    item.samples[0]?.landmarks[0]?.length === (paired ? 42 : 21));
  useEffect(() => {
    const stop = () => attempt.current?.abort();
    const hide = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', hide);
    };
  }, [signs]);
  useEffect(() => {
    document.getElementById('detail-heading')?.focus();
  }, [sign.id]);

  async function complete(frames: Landmark[][], duration: number) {
    if (!testing) {
      await addSample(sign.id, frames, duration);
      setFeedback('Пример сохранён на устройстве. Кадров с жестом — ' + frames.length + '.');
      return;
    }
    const controller = new AbortController();
    attempt.current = controller;
    try {
      const result = await runPersonalJob({
        kind: 'recognize', frames, templates: buildSignTemplates(trained), config,
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.signId) setFeedback('Совпадения нет. Попробуйте показать жест ещё раз.');
      else if (result.confidence === 'low') setFeedback('Неоднозначный результат. Ближайший пример — ' + result.label + '.');
      else if (result.allScores.length === 1) setFeedback('Движение похоже на единственный подходящий жест — ' + result.label + '.');
      else setFeedback((sign.id === result.signId ? 'Жест совпал' : 'Вместо выбранного жеста найден другой') +
        ' — ' + result.label + '.');
    } catch {
      if (!controller.signal.aborted) setFeedback('Не удалось сравнить жест на устройстве. Повторите попытку.');
    } finally {
      if (attempt.current === controller) attempt.current = null;
    }
  }

  async function remove(id: string) {
    if (!window.confirm('Удалить этот пример из личного словаря?')) return;
    try {
      await deleteSample(sign.id, id);
      setFeedback('');
      setTesting(false);
    } catch {
      showError('Не удалось удалить пример.');
    }
  }

  return <div className="card min-w-0 space-y-4 text-sm">
    <header>
      <h2 id="detail-heading" tabIndex={-1} className="scroll-mt-24 break-words text-2xl font-semibold">{sign.label}</h2>
      <p className="mt-1 break-words text-white/75">{sign.meaning}</p>
      <p className="mt-3 text-green-300" role="status">Примеров · {total}
        {total < required ? ' из ' + required : ' · доступно для сравнения'}</p>
    </header>
    <div className="flex flex-wrap gap-2">
      <button className={testing ? "btn btn-sm btn-outline" : "btn btn-sm btn-accent"} aria-pressed={!testing} disabled={active}
        onClick={() => { setTesting(false); setFeedback(''); }}>Запись</button>
      <button className={testing ? "btn btn-sm btn-accent" : "btn btn-sm btn-outline"} aria-pressed={testing} disabled={active}
        onClick={() => { setTesting(true); setFeedback(''); }}>Проверка</button>
    </div>
    <fieldset disabled={active || total > 0} className="flex flex-wrap gap-4">
      <legend className="mb-1 text-white/70">Сколько рук участвует в жесте</legend>
      <label><input type="radio" name="hands" checked={!paired} onChange={() => setTwoHands(false)} /> Одна рука</label>
      <label><input type="radio" name="hands" checked={paired} onChange={() => setTwoHands(true)} /> Две руки</label>
    </fieldset>
    {testing && uzsl && <p className="text-white/75">Сравниваем только с личными жестами UzSL на этом устройстве.</p>}
    {testing && canTest && !hasAlternative && <p className="text-amber-200">
      Пока можно проверить сходство только с этим жестом. Чтобы различать жесты, добавьте другой с тем же числом рук.
    </p>}
    {testing && !canTest ?
      <p>Перед проверкой запишите {required} примеров этого жеста. Старайтесь повторить движение в разном темпе.</p>
      : <TimedGestureRecorder hands={paired ? 2 : 1} testing={testing}
          onActive={value => { if (value) setFeedback(''); onActive(value); }} onComplete={complete} />}
    {feedback && <p role="status" className="break-words text-green-200">{feedback}</p>}
    {!testing && total > 0 && <div>
      <p className="mb-2 text-white/65">Для одного жеста число рук фиксируется первым примером.</p>
      <ul className="max-h-48 divide-y divide-white/10 overflow-y-auto">
        {sign.samples.map((sample, i) => <li className="flex flex-wrap items-center justify-between gap-1 py-2" key={sample.id}>
          <span>№ {i + 1} · {sample.landmarks.length} кадров · {sample.duration.toFixed(1)} с</span>
          <button className="p-1 text-pink underline" disabled={active} aria-label={'Удалить пример ' + (i + 1)}
            onClick={() => void remove(sample.id)}>Удалить</button>
        </li>)}
      </ul>
    </div>}
    {testing && <PersonalVocabularyCheck signs={vocabulary} uzsl={uzsl} config={config} active={active}
      openSign={id => {
        setFeedback('');
        setTesting(false);
        openSign(id);
      }} />}
    {total >= required && <button disabled={active} className="btn btn-outline btn-sm"
      onClick={() => navigate('/talk', {state: {personal: true, languageCode: sign.languageCode}})}>
      {uzsl ? 'Открыть мои жесты UzSL в разговоре' : 'Открыть личный словарь в разговоре'}
    </button>}
  </div>;
}
