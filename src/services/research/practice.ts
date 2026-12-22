// In-memory self-checks, separate from the offline evaluation of reviewed signer data.
export type TrialCounts = { scored: number; first: number; inThree: number; failed: number };
export type TrialSummary = {
  totals: TrialCounts;
  byTarget: ReadonlyMap<number, TrialCounts>;
  last: { target: number; rank: number | null } | null;
};

const zero = (): TrialCounts => ({ scored: 0, first: 0, inThree: 0, failed: 0 });
export function emptyTrials(): TrialSummary {
  return { totals: zero(), byTarget: new Map(), last: null };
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
  return { totals: count(previous.totals), byTarget, last: { target, rank } };
}

export function pilotSuggestions(
  labels: readonly string[], pilot: readonly { gloss: string; evaluationOnly: boolean }[]
) {
  // Textual hints to pick a trial only. Never treat them as reviewed class mappings.
  return pilot.filter(word => !word.evaluationOnly).map(word => labels.indexOf(word.gloss))
    .filter(index => index >= 0);
}
