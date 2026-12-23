type Rate = number | null;
type ModelSpec = { sha256: string; graphSha256: string; labels: readonly string[] };
interface ClassReport {
  outputIndex: number | null;
  word: string | null;
  participants: number;
  attempted: number;
  scored: number;
  unusable: number;
  hitsAtOne: number | null;
  hitsAtThree: number | null;
  precision: Rate;
  recall: Rate;
  f1: Rate;
  topThreeRate: Rate;
  firstChoices: { outputIndex: number; word: string; count: number }[];
}

export interface ResearchReport {
  schema: 'signal.uzsl.research-evaluation';
  schemaVersion: 1;
  scope: 'isolated_research_signs';
  reviewSha256: string;
  checkpointSha256: string;
  graphSha256: string;
  outputLabelsSha256: string;
  preprocessingSha256: string;
  workerSha256: string;
  trainingPermitted: false;
  promotionPermitted: false;
  participants: number;
  participantsWithScoredKnownSigns: number;
  knownScored: number;
  unusable: number;
  hitsAtOne: number;
  hitsAtThree: number;
  topOneRate: Rate;
  topThreeRate: Rate;
  participantMeanTopOneRate: Rate;
  participantMeanTopThreeRate: Rate;
  outsideCatalogScored: number;
  automaticUnknownRejection: false;
  outsideCatalogWithSuggestions: number;
  perClass: Record<string, ClassReport>;
}

const count = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x < 2 ** 31;
const fields = (obj: unknown, keys: string[]) => !!obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(obj, k));
const digest = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const ratio = (rate: Rate, n: number, d: number) => d ? rate === n / d : rate === null;
const mean = (rate: Rate, n: number) => n ? typeof rate === 'number' && rate >= 0 && rate <= 1 : rate === null;

/** Accept aggregates only. Checking their arithmetic cannot authenticate a reviewer or a sample. */
export function validateResearchReport(value: unknown, spec: ModelSpec, labelsDigest: string): string[] {
  const r = value as ResearchReport;
  const invalid = ['Нужна согласованная сводка research-report.json из проверки этой версии модели.'];
  if (!fields(r, ['schema', 'schemaVersion', 'scope', 'reviewSha256', 'checkpointSha256', 'graphSha256',
    'outputLabelsSha256', 'preprocessingSha256', 'workerSha256', 'trainingPermitted', 'promotionPermitted',
    'participants', 'participantsWithScoredKnownSigns', 'knownScored', 'unusable', 'hitsAtOne', 'hitsAtThree',
    'topOneRate', 'topThreeRate', 'participantMeanTopOneRate', 'participantMeanTopThreeRate',
    'outsideCatalogScored', 'automaticUnknownRejection', 'outsideCatalogWithSuggestions', 'perClass']) ||
      r.schema !== 'signal.uzsl.research-evaluation' || r.schemaVersion !== 1 || r.scope !== 'isolated_research_signs' ||
      r.trainingPermitted !== false || r.promotionPermitted !== false || r.automaticUnknownRejection !== false ||
      r.checkpointSha256 !== spec.sha256 || r.graphSha256 !== spec.graphSha256 ||
      r.outputLabelsSha256 !== labelsDigest || ![r.workerSha256, r.reviewSha256, r.preprocessingSha256].every(digest) ||
      ![r.participants, r.participantsWithScoredKnownSigns, r.knownScored, r.unusable, r.hitsAtOne,
        r.hitsAtThree, r.outsideCatalogScored].every(count) || r.participants < 1 ||
      r.outsideCatalogWithSuggestions !== r.outsideCatalogScored ||
      r.participants > r.knownScored + r.outsideCatalogScored + r.unusable ||
      r.participantsWithScoredKnownSigns > Math.min(r.participants, r.knownScored) ||
      (!r.participantsWithScoredKnownSigns !== !r.knownScored) ||
      !ratio(r.topOneRate, r.hitsAtOne, r.knownScored) || !ratio(r.topThreeRate, r.hitsAtThree, r.knownScored) ||
      !mean(r.participantMeanTopOneRate, r.knownScored) || !mean(r.participantMeanTopThreeRate, r.knownScored) ||
      (r.participantMeanTopOneRate ?? 0) > (r.participantMeanTopThreeRate ?? 0) ||
      !r.perClass || typeof r.perClass !== 'object' || Array.isArray(r.perClass) ||
      !Object.keys(r.perClass).length) return invalid;

  const votes = new Map<number, number>();
  const mapped = new Set<number>();
  const isOutput = (id: number, word: string | null) => count(id) && id < spec.labels.length && spec.labels[id] === word;
  let topOne = 0, topThree = 0, outside = 0, known = 0, unusable = 0;
  for (const [code, row] of Object.entries(r.perClass)) {
    if (!/^[a-z0-9_']{1,128}$/.test(code) || !fields(row, ['outputIndex', 'word', 'participants', 'attempted',
        'scored', 'unusable', 'hitsAtOne', 'hitsAtThree', 'precision', 'recall', 'f1', 'topThreeRate', 'firstChoices']) ||
        ![row.participants, row.attempted, row.scored, row.unusable].every(count) ||
        row.participants < 1 || row.participants > Math.min(row.attempted, r.participants) ||
        row.attempted !== row.scored + row.unusable || !Array.isArray(row.firstChoices)) return invalid;
    const seen = new Set<number>();
    let sum = 0, correct = 0;
    for (const answer of row.firstChoices) {
      if (!fields(answer, ['outputIndex', 'word', 'count']) || !isOutput(answer.outputIndex, answer.word) ||
          seen.has(answer.outputIndex) || !count(answer.count) || !answer.count) return invalid;
      seen.add(answer.outputIndex);
      votes.set(answer.outputIndex, (votes.get(answer.outputIndex) ?? 0) + answer.count);
      sum += answer.count;
      if (answer.outputIndex === row.outputIndex) correct = answer.count;
    }
    if (sum !== row.scored) return invalid;
    unusable += row.unusable;
    if (row.outputIndex === null) {
      if (![row.word, row.hitsAtOne, row.hitsAtThree, row.precision, row.recall, row.f1, row.topThreeRate]
        .every(item => item === null)) return invalid;
      outside += sum;
    } else {
      if (!isOutput(row.outputIndex, row.word) || mapped.has(row.outputIndex) || row.hitsAtOne !== correct ||
          !count(row.hitsAtThree) || row.hitsAtThree < correct || row.hitsAtThree > sum ||
          !ratio(row.recall, correct, sum) || !ratio(row.topThreeRate, row.hitsAtThree, sum)) return invalid;
      mapped.add(row.outputIndex);
      known += sum;
      topOne += correct;
      topThree += row.hitsAtThree;
    }
  }
  for (const row of Object.values(r.perClass)) {
    if (row.outputIndex === null || row.hitsAtOne === null) continue;
    const selected = votes.get(row.outputIndex) ?? 0;
    if (!ratio(row.precision, row.hitsAtOne, selected) ||
        !ratio(row.f1, 2 * row.hitsAtOne, row.scored ? selected + row.scored : 0)) return invalid;
  }
  return topOne === r.hitsAtOne && topThree === r.hitsAtThree && outside === r.outsideCatalogScored &&
    known === r.knownScored && unusable === r.unusable ? [] : invalid;
}

export interface BaselineReport extends Omit<ResearchReport, 'schema' | 'scope'> {
  schema: 'signal.uzsl.baseline-evaluation';
  scope: 'isolated_baseline_signs';
  knownAttempted: number;
  knownUnusable: number;
  endToEndTopOneRate: Rate;
  endToEndTopThreeRate: Rate;
  coveredBaselineClasses: number;
  baselineClassCount: number;
}

/** Validate the separate consent/evaluation result without accepting raw records or foreign versions. */
export function validateBaselineReport(value: unknown, spec: ModelSpec, labelsDigest: string): string[] {
  const invalid = ['Нужна согласованная сводка baseline-evaluation.json из независимой проверки 50 жестов.'];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid;
  const {schema, scope, knownAttempted, knownUnusable, endToEndTopOneRate, endToEndTopThreeRate,
    coveredBaselineClasses, baselineClassCount, ...base} = value as BaselineReport;
  if (schema !== 'signal.uzsl.baseline-evaluation' || scope !== 'isolated_baseline_signs' ||
      ![knownAttempted, knownUnusable, coveredBaselineClasses].every(count) ||
      baselineClassCount !== spec.labels.length || baselineClassCount !== 50 ||
      validateResearchReport({...base, schema:'signal.uzsl.research-evaluation', scope:'isolated_research_signs'},
        spec, labelsDigest).length) return invalid;
  const known = Object.values(base.perClass).filter(row=>row.outputIndex !== null);
  const attempted = known.reduce((n,row)=>n+row.attempted,0);
  const unusable = known.reduce((n,row)=>n+row.unusable,0);
  return coveredBaselineClasses === known.length && knownAttempted === attempted && knownUnusable === unusable &&
    knownAttempted === base.knownScored + knownUnusable &&
    ratio(endToEndTopOneRate,base.hitsAtOne,knownAttempted) &&
    ratio(endToEndTopThreeRate,base.hitsAtThree,knownAttempted) ? [] : invalid;
}
