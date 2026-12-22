const splits = ['train', 'validation', 'test'] as const;
type Split = typeof splits[number];

export interface Coverage {
  schema: 'signal.uzsl.collection-coverage';
  schemaVersion: 1;
  coverageOnly: true;
  participantCount: number;
  seed: number;
  splitErrors: string[];
  classes: Record<string, {
    samples: number;
    participants: number;
    samplesMissing: number;
    participantsMissing: number;
    bySplit: Record<Split, number>;
    missingSplits: Split[];
    evaluationOnly: boolean;
  }>;
}

const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const exact = (value: unknown, keys: readonly string[]) => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).length === keys.length &&
  keys.every(key => Object.prototype.hasOwnProperty.call(value, key));

/** Only accept aggregate counts. No raw recordings, participant lists or approval flags. */
export function validateCoverage(value: unknown): string[] {
  const report = value as Coverage;
  const invalid = ['Нужен сводный файл coverage.json из проверки записей SIGNAL.'];
  if (!exact(report, ['schema','schemaVersion','coverageOnly','participantCount','seed','splitErrors','classes']) ||
      report.schema !== 'signal.uzsl.collection-coverage' || report.schemaVersion !== 1 ||
      report.coverageOnly !== true || !count(report.participantCount) || !count(report.seed) ||
      report.seed >= 2**32 || !Array.isArray(report.splitErrors) ||
      report.splitErrors.some(error => typeof error !== 'string') ||
      (report.participantCount < 3) !== (report.splitErrors.length > 0) ||
      !report.classes || typeof report.classes !== 'object' || Array.isArray(report.classes) ||
      !Object.keys(report.classes).length) return invalid;
  for (const [label, row] of Object.entries(report.classes)) {
    if (!/^[a-z0-9_']{1,128}$/.test(label) ||
        !exact(row, ['samples','participants','samplesMissing','participantsMissing','bySplit','missingSplits','evaluationOnly']) ||
        !count(row.samples) || !count(row.participants) || row.participants > report.participantCount ||
        row.participants > row.samples || (row.samples === 0) !== (row.participants === 0) ||
        typeof row.evaluationOnly !== 'boolean' ||
        row.samplesMissing !== Math.max(0, 15 - row.samples) ||
        row.participantsMissing !== Math.max(0, 3 - row.participants) ||
        !exact(row.bySplit, splits) || !splits.every(name => count(row.bySplit[name])) ||
        splits.reduce((sum, name) => sum + row.bySplit[name], 0) !== (report.splitErrors.length ? 0 : row.samples) ||
        JSON.stringify(row.missingSplits) !== JSON.stringify(splits.filter(name => row.bySplit[name] === 0)) ||
        3 - row.missingSplits.length > row.participants) return invalid;
  }
  return [];
}

export function coverageRows(report: Coverage, onlyMissing: boolean, query: string) {
  const term = query.toLowerCase().trim().replace(/[’‘ʻʼ]/g, "'").replace(/\s+/g, '_');
  return Object.entries(report.classes).filter(([label, row]) =>
    label.includes(term) && (!onlyMissing || row.samplesMissing || row.participantsMissing || row.missingSplits.length)
  ).sort(([,a],[,b]) => b.samplesMissing-a.samplesMissing ||
    b.participantsMissing-a.participantsMissing || b.missingSplits.length-a.missingSplits.length);
}
