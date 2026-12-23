import spec from '../data/uzslBaseline.json';

type Totals = Readonly<{ attempts: number; top1: number; top3: number }>;
type Counts = Totals & Readonly<{ firstAnswers: Readonly<Partial<Record<number, number>>> }>;
export type BaselineSelfCheck = Readonly<Partial<Record<number, Counts>>>;

const empty: Totals = { attempts: 0, top1: 0, top3: 0 };
const validIndex = (index: number) => Number.isInteger(index) && index >= 0 && index < spec.labels.length;

// No capture geometry, timestamps, identifiers or per-attempt predictions are retained.
export function recordBaselineSelfCheck(
  previous: BaselineSelfCheck, target: number, ids: readonly number[],
): BaselineSelfCheck {
  if (!validIndex(target) || ids.length !== 3 || new Set(ids).size !== 3 || !ids.every(validIndex)) return previous;
  const row = previous[target] ?? { ...empty, firstAnswers: {} };
  return { ...previous, [target]: {
    attempts: row.attempts + 1,
    top1: row.top1 + Number(ids[0] === target),
    top3: row.top3 + Number(ids.includes(target)),
    firstAnswers: { ...row.firstAnswers, [ids[0]]: (row.firstAnswers[ids[0]] ?? 0) + 1 },
  }};
}

export function baselineSelfCheckReport(previous: BaselineSelfCheck) {
  const classes = spec.labels.flatMap((classId, index) => {
    const row = previous[index];
    if (!row) return [];
    const { firstAnswers, ...counts } = row;
    return [{ classId, ...counts, firstAnswers: spec.labels.flatMap((id, output) => {
      const count = firstAnswers[output];
      return count ? [{ classId: id, count }] : [];
    }) }];
  });
  const totals = classes.reduce((acc, row) => ({
    attempts: acc.attempts + row.attempts,
    top1: acc.top1 + row.top1,
    top3: acc.top3 + row.top3,
  }), empty);
  return {
    schema: 'signal.uzsl.baseline-self-check.v1',
    scope: 'self-reported-local-only',
    independentEvaluation: false,
    modelSha256: spec.sha256,
    graphSha256: spec.graphSha256,
    totals, classes,
  };
}

type Report = ReturnType<typeof baselineSelfCheckReport>;
const LIMIT_REPORTS = 100;
function hasKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(value, k));
}
function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 10000;
}
function normalizeSelfCheck(value: unknown): BaselineSelfCheck {
  if (!hasKeys(value, ['schema','scope','independentEvaluation','modelSha256','graphSha256','totals','classes']) ||
      value.schema !== 'signal.uzsl.baseline-self-check.v1' || value.scope !== 'self-reported-local-only' ||
      value.independentEvaluation !== false || value.modelSha256 !== spec.sha256 ||
      value.graphSha256 !== spec.graphSha256 || !Array.isArray(value.classes) ||
      !value.classes.length || value.classes.length > spec.labels.length) {
    throw new Error('Несовместимый отчёт самопроверки или версия модели.');
  }
  const result: Partial<Record<number, Counts>> = {};
  for (const entry of value.classes) {
    if (!hasKeys(entry, ['classId','attempts','top1','top3','firstAnswers']) ||
        typeof entry.classId !== 'string' || !count(entry.attempts) || entry.attempts === 0 ||
        !count(entry.top1) || !count(entry.top3) || entry.top1 > entry.top3 || entry.top3 > entry.attempts ||
        !Array.isArray(entry.firstAnswers) || !entry.firstAnswers.length || entry.firstAnswers.length > spec.labels.length) {
      throw new Error('Некорректная сводка класса.');
    }
    const id = spec.labels.indexOf(entry.classId);
    if (!validIndex(id) || result[id]) throw new Error('Неизвестный или дублирующийся класс.');
    const firstAnswers: Partial<Record<number, number>> = {};
    for (const prediction of entry.firstAnswers) {
      if (!hasKeys(prediction, ['classId','count']) || typeof prediction.classId !== 'string' ||
          !count(prediction.count) || prediction.count === 0) throw new Error('Некорректный первый ответ.');
      const output = spec.labels.indexOf(prediction.classId);
      if (!validIndex(output) || firstAnswers[output]) throw new Error('Неизвестный или дублирующийся ответ.');
      firstAnswers[output] = prediction.count;
    }
    if (Object.values(firstAnswers).reduce<number>((sum, n) => sum + (n ?? 0), 0) !== entry.attempts ||
        (firstAnswers[id] ?? 0) !== entry.top1) throw new Error('Несогласованные числа первых ответов.');
    result[id] = { attempts: entry.attempts, top1: entry.top1, top3: entry.top3, firstAnswers };
  }
  const totals = baselineSelfCheckReport(result).totals;
  if (!hasKeys(value.totals, ['attempts','top1','top3']) ||
      value.totals.attempts !== totals.attempts || value.totals.top1 !== totals.top1 ||
      value.totals.top3 !== totals.top3) throw new Error('Итог отчёта не совпадает с классами.');
  return result;
}

export function importBaselineSelfCheckReport(previous: readonly BaselineSelfCheck[], value: unknown): BaselineSelfCheck[] {
  if (previous.length >= LIMIT_REPORTS) throw new Error('Не более 100 отчётов за одну сессию.');
  const normalized = normalizeSelfCheck(value);
  const key = JSON.stringify(baselineSelfCheckReport(normalized));
  if (previous.some(r => JSON.stringify(baselineSelfCheckReport(r)) === key)) {
    throw new Error('Повтор отчёта: одинаковые агрегаты не складываются дважды.');
  }
  return [...previous, normalized];
}

export function mergeBaselineSelfChecks(reports: readonly BaselineSelfCheck[]): Report {
  const merged: Partial<Record<number, Counts>> = {};
  for (const report of reports) {
    for (const [key, row] of Object.entries(report)) {
      if (!row) continue;
      const id = Number(key);
      const old = merged[id] ?? { ...empty, firstAnswers: {} };
      const firstAnswers = { ...old.firstAnswers };
      for (const [output, n] of Object.entries(row.firstAnswers)) {
        const index = Number(output);
        firstAnswers[index] = (firstAnswers[index] ?? 0) + (n ?? 0);
      }
      merged[id] = {attempts:old.attempts + row.attempts, top1:old.top1 + row.top1,
        top3:old.top3 + row.top3, firstAnswers};
    }
  }
  return baselineSelfCheckReport(merged);
}
