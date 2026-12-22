import { useMemo, useRef, useState } from 'react';
import spec from '../data/uzslResearch.json';
import pilot from '../data/uzslPilot.json';
import { toUzbekSearchKey } from '../services/uzslLexicon';
import { pilotProgress, pilotRepeats, substitutions, pilotSuggestions, type TrialSummary } from '../services/research/practice';

const words = spec.labels.map((word, id) => ({ word, id, key: toUzbekSearchKey(word) }));
const favorites = pilotSuggestions(spec.labels, pilot);
const pageSize = 18;

type Props = {
  target: number | null;
  onSelect: (id: number | null) => void;
  disabled: boolean;
  trials: TrialSummary;
  onReset: () => void;
};

export function ResearchPractice({ target, onSelect, disabled, trials, onReset }: Props) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const { completed, total, next } = pilotProgress(trials, favorites);
  const pairs = useMemo(() => substitutions(trials), [trials]);
  const key = toUzbekSearchKey(search);
  const matches = key ? words.filter(word => word.key.includes(key)) : words;
  const select = (id: number) => {
    if (disabled) return;
    onSelect(id);
    if (panel.current) {
      panel.current.open = false;
      panel.current.querySelector('summary')?.focus();
    }
  };

  return (
    <section className="min-w-0 rounded-2xl border border-white/15 bg-white/[.03] px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <details ref={panel} className="min-w-0 grow">
          <summary className="cursor-pointer font-semibold text-green-300">
            {target === null ? 'Поиск по меткам и самопроверка' : 'Проверяем · ' + spec.labels[target]}
          </summary>
          <p className="my-3 max-w-2xl text-white/70">
            Выберите слово до включения камеры и покажите жест. Модель не получает выбранное слово.
            После записи сравним его с тремя подсказками. Учитываются только попытки с камеры.
          </p>
          <fieldset disabled={disabled} className="min-w-0 space-y-3 disabled:opacity-60">
            <legend className="sr-only">Слово для самопроверки</legend>
            <div className="flex flex-wrap gap-2">
              {favorites.map(id => <button type="button" key={id}
                className="rounded-full border border-green-400/30 px-3 py-2 text-green-200 hover:bg-green-400/15"
                onClick={() => select(id)}>{spec.labels[id]}</button>)}
            </div>
            <input type="search" className="input w-full" value={search} onChange={(event) => {
              setSearch(event.target.value);
              setLimit(pageSize);
            }} aria-label="Поиск по меткам" placeholder="Например, Rahmat или Раҳмат" />
            <p className="text-white/65" role="status">Найдено {matches.length} из {words.length}. Совпадение текста не доказывает распознавание.</p>
            <ul className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2 md:grid-cols-3">
              {matches.slice(0, limit).map(({ id, word }) => (
                <li key={id}><button type="button" className="w-full rounded-lg px-2 py-2 text-left hover:bg-white/10"
                  onClick={() => select(id)} aria-label={'Проверить слово ' + word}>{word}</button></li>
              ))}
              {matches.length > limit && <li><button className="p-2 text-green-300 underline" type="button"
                onClick={() => setLimit(old => old + pageSize)}>Показать ещё</button></li>}
            </ul>
          </fieldset>
          {disabled && <p className="mt-2 text-white/75">Выбрать другое слово можно после остановки камеры и вычисления.</p>}
        </details>
        {target !== null && <button type="button" disabled={disabled} onClick={() => onSelect(null)}
          className="text-white/75 underline disabled:opacity-40">Без самопроверки</button>}
      </div>
      {total > 0 && <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold">Серия · {completed} из {total}</p>
          <p className="text-xs text-white/70">{favorites.length} слов по {pilotRepeats} сравнения. Сбои не учитываются.</p>
        </div>
        {next === null ? <span className="text-green-300">Серия завершена</span> :
          next === target ? <span className="text-green-300">Покажите {spec.labels[next]}</span> :
          <button type="button" disabled={disabled} onClick={() => select(next)}
            className="rounded-xl bg-green-400/15 px-3 py-2 font-semibold text-green-200 disabled:opacity-40">
            {completed ? 'Далее' : 'Начать серию'} · {spec.labels[next]}
          </button>}
      </div>}
      {trials.last && <div className="mt-3 border-t border-white/10 pt-3">
        <p role="status" className="font-semibold">
          {spec.labels[trials.last.target]} · {trials.last.rank === null ? 'нет результата' :
            trials.last.rank ? 'место ' + trials.last.rank + ' из трёх' : 'в тройку не попало'}
        </p>
        <p className="mt-1 text-white/75">
          Сравнений {trials.totals.scored} · На первом месте {trials.totals.first} · В тройке {trials.totals.inThree} · Без результата {trials.totals.failed}
        </p>
        <details className="mt-2">
          <summary className="cursor-pointer text-white/75">По словам и сброс счёта</summary>
          <div className="my-3 max-h-52 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead><tr><th>Метка</th><th>Сравнений</th><th>№ 1</th><th>Топ-3</th><th>Сбой</th></tr></thead>
              <tbody>{Array.from(trials.byTarget, ([id, item]) =>
                <tr key={id}><th className="py-1" scope="row">{spec.labels[id]}</th><td>{item.scored}</td>
                  <td>{item.first}</td><td>{item.inThree}</td><td>{item.failed}</td></tr>)}</tbody>
            </table>
          </div>
          {pairs.length > 0 && <div className="mb-3">
            <h3 className="font-semibold">Что модель ставила первым вместо выбранного слова</h3>
            <p className="mb-1 text-xs text-white/70">Выбрано → первый вариант · число замен</p>
            <ul className="max-h-40 overflow-auto">
              {pairs.map(({ target: id, predicted, count }) =>
                <li key={id + '-' + predicted}>
                  <button type="button" disabled={disabled} onClick={() => select(id)}
                    className="py-2 text-left text-green-200 underline disabled:opacity-40"
                    aria-label={'Повторить ' + spec.labels[id] + ', первым было ' + spec.labels[predicted] + ', замен ' + count}>
                    {spec.labels[id]} → {spec.labels[predicted]} · {count}
                  </button>
                </li>)}
            </ul>
            <p className="text-xs text-white/70">Нажмите на пару, чтобы повторить выбранное слово.</p>
          </div>}
          <p className="mb-2 text-white/70">Это личные попытки без проверки правильности жеста. Судить о точности для других людей по ним нельзя. Счёт исчезнет при выходе со страницы.</p>
          <button type="button" disabled={disabled} className="underline disabled:opacity-40" onClick={onReset}>Сбросить счёт</button>
        </details>
      </div>}
    </section>
  );
}
