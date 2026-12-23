import { useState } from 'react';
import {
  checkExport, collectionPlan, type CollectionGroup, type CollectionItem, type ExportReceipt,
} from '../services/uzslCollectionPlan';

export function UzslCollectionProgress({ classes, counts, current, disabled, choose }: {
  classes: CollectionItem[];
  counts: ReadonlyMap<string, number>;
  current: string;
  disabled: boolean;
  choose: (id: string) => void;
}) {
  const [group, setGroup] = useState<CollectionGroup>('all');
  const [goal, setGoal] = useState(5);
  const plan = collectionPlan(classes, group, counts, goal, current);
  const next = plan.next;
  return <details className="rounded-xl border border-white/15 px-3 py-2 text-sm">
    <summary className="cursor-pointer font-semibold text-green-200">
      План повторений · {plan.complete} из {plan.size} классов
    </summary>
    <fieldset disabled={disabled} className="mt-3 min-w-0 space-y-3">
      <label className="block">Группа жестов
        <select className="input mt-1 w-full" value={group}
          onChange={e => setGroup(e.target.value as CollectionGroup)}>
          <option value="all">Весь список</option>
          <option value="baseline">Основные 50</option>
          {classes.some(item => item.group === 'added') && <option value="added">Новые классы</option>}
          {classes.some(item => item.group === 'control') && <option value="control">Только контрольные</option>}
        </select>
      </label>
      <label className="block">Повторений на класс от этого участника
        <select className="input mt-1 w-full" value={goal} onChange={e => setGoal(Number(e.target.value))}>
          {[1, 2, 3, 5, 10, 15].map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <p className="text-white/70">Для текущего участника осталось повторений · {plan.remaining}. Считаются
        размеченные черновики и сверенные выгрузки этой страницы. План служит ориентиром при записи.</p>
      {next ? <div className="space-y-2">
        <p className="break-words">Предлагается · <strong>{next.gloss}</strong> · {next.id}</p>
        <button type="button" className="btn btn-sm btn-outline w-full" onClick={() => choose(next.id)}>
          Выбрать предложенный жест
        </button>
      </div> : <p className="text-green-200">Цель для выбранной группы выполнена. Проверьте выгрузки и границы.</p>}
      <p className="text-xs text-white/65">Смена участника, назначения или списка классов сбрасывает план.
        Статус набора проверяется отдельно по всем участникам.</p>
    </fieldset>
  </details>;
}

export function UzslBatchCheck({ receipt, count, onRelease }: {
  receipt: ExportReceipt;
  count: number;
  onRelease: () => void;
}) {
  const [state, setState] = useState<'idle'|'checking'|'different'|'match'|'unavailable'>('idle');
  return <div className="my-4 space-y-3 rounded-xl border border-green-300/30 p-3 text-sm">
    <h3 className="font-semibold">Продолжить с новой партией</h3>
    <p className="text-white/75">Выберите файл последней выгрузки для сверки на устройстве.
      Сохраняйте только одну версию каждой партии. Не объединяйте копии одних и тех же записей.</p>
    <label className="block">
      Сверить скачанный JSON
      <input type="file" accept="application/json,.json" disabled={state === 'checking'}
        className="mt-1 block w-full text-white/80"
        onChange={async e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setState('checking');
          setState(await checkExport(receipt, file));
        }}/>
    </label>
    <div role="status">
      {state === 'checking' && 'Сверяем файлы…'}
      {state === 'different' && 'Файл отличается от последней выгрузки. Черновики сохранены в памяти.'}
      {state === 'unavailable' && 'Не удалось прочитать или сверить файл. Черновики сохранены в памяти.'}
      {state === 'match' && 'Файл совпадает. Можно убрать черновики из памяти и продолжить с тем же участником.'}
    </div>
    {state === 'match' && <>
      <p className="text-amber-100">В JSON остались только выбранные кадры. После очистки исходные границы восстановить нельзя.</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={onRelease}>
        Очистить сверенные черновики ({count}) и продолжить
      </button>
    </>}
  </div>;
}
