// In-memory self-checks, separate from the offline evaluation of reviewed signer data.
export type TrialCounts = { scored: number; first: number; inThree: number; failed: number };
export type TrialSummary = {
  totals: TrialCounts;
  misses: ReadonlyMap<number, ReadonlyMap<number, number>>;
  byTarget: ReadonlyMap<number, TrialCounts>;
  last: { target: number; rank: number | null } | null;
};

const zero = (): TrialCounts => ({ scored: 0, first: 0, inThree: 0, failed: 0 });
export function emptyTrials(): TrialSummary {
  return { totals: zero(), byTarget: new Map(), misses: new Map(), last: null };
}

/** A null result means the capture could not be classified. Rank zero means a real miss. */
export function addTrial(
  previous: TrialSummary, target: number, result: readonly { id: number }[] | null, classes: number
): TrialSummary {
  const valid = (index: number) => Number.isInteger(index) && index >= 0 && index < classes;
  if (!valid(target) || (result && (result.length !== 3 || !result.every(item => valid(item.id)) ||
      new Set(result.map(item => item.id)).size !== result.length))) {
    throw new Error('Ошибка списка меток для самопроверки.');
  }
  const rank = result ? result.findIndex(item => item.id === target) + 1 : null;
  const count = (old: TrialCounts): TrialCounts => ({
    scored: old.scored + Number(rank !== null),
    first: old.first + Number(rank === 1),
    inThree: old.inThree + Number(rank !== null && rank > 0),
    failed: old.failed + Number(rank === null),
  });
  const byTarget = new Map(previous.byTarget);
  byTarget.set(target, count(byTarget.get(target) ?? zero()));
  const misses = new Map(previous.misses);
  if (result && rank !== 1) {
    const predicted = result[0].id;
    const row = new Map(misses.get(target));
    row.set(predicted, (row.get(predicted) ?? 0) + 1);
    misses.set(target, row);
  }
  return { totals: count(previous.totals), byTarget, misses, last: { target, rank } };
}

export function pilotSuggestions(
  labels: readonly string[], pilot: readonly { gloss: string; evaluationOnly: boolean }[]
) {
  // Textual hints to pick a trial only. Never treat them as reviewed class mappings.
  return pilot.filter(word => !word.evaluationOnly).map(word => labels.indexOf(word.gloss))
    .filter(index => index >= 0);
}

export function substitutions(trials: TrialSummary) {
  return Array.from(trials.misses, ([target, row]) =>
    Array.from(row, ([predicted, count]) => ({ target, predicted, count }))
  ).flat().sort((a, b) => b.count - a.count || a.target - b.target || a.predicted - b.predicted);
}

export const pilotRepeats = 3;

export function pilotProgress(trials: TrialSummary, targets: readonly number[]) {
  let next: number | null = null;
  let minimum = pilotRepeats;
  let completed = 0;
  for (const id of targets) {
    const scored = trials.byTarget.get(id)?.scored ?? 0;
    completed += Math.min(scored, pilotRepeats);
    if (scored < minimum) {
      minimum = scored;
      next = id;
    }
  }
  return { completed, total: targets.length * pilotRepeats, next };
}
