import type {
  UzSLExperimentRecord,
  UzSLReproducibilityDiff,
} from '../types/uzslTrainingPipelineV5';

export function finalizeExperimentRecord(
  record: UzSLExperimentRecord
): { ok: true; record: UzSLExperimentRecord } | { ok: false; error: string } {
  if (record.finalized) {
    return {
      ok: false,
      error: `Experiment ${record.experimentId}@${record.experimentVersion} is already finalized and immutable. Create a new experiment version.`,
    };
  }
  const frozen: UzSLExperimentRecord = {
    ...record,
    classManifest: [...record.classManifest],
    stageStatuses: { ...record.stageStatuses },
    artifactHashes: { ...record.artifactHashes },
    finalized: true,
  };
  return { ok: true, record: Object.freeze(frozen) };
}

export function updateExperimentRecord(
  record: UzSLExperimentRecord,
  patch: Partial<UzSLExperimentRecord>
): { ok: true; record: UzSLExperimentRecord } | { ok: false; error: string } {
  if (record.finalized) {
    return {
      ok: false,
      error: `Cannot modify finalized experiment ${record.experimentId}@${record.experimentVersion}; create a new experiment version instead.`,
    };
  }
  return {
    ok: true,
    record: {
      ...record,
      ...patch,
      finalized: false,
    },
  };
}

export function compareExperimentReproducibility(
  expA: UzSLExperimentRecord,
  expB: UzSLExperimentRecord
): UzSLReproducibilityDiff {
  const fields: Array<keyof UzSLExperimentRecord> = [
    'pipelineVersion',
    'datasetVersion',
    'datasetSha256',
    'vocabularyManifestHash',
    'trainingConfigHash',
    'architectureId',
    'featureSchemaVersion',
    'randomSeed',
    'executionMode',
  ];

  const differences: UzSLReproducibilityDiff['differences'] = [];
  for (const field of fields) {
    if (expA[field] !== expB[field]) {
      differences.push({
        field,
        valueA: expA[field],
        valueB: expB[field],
      });
    }
  }

  if (JSON.stringify(expA.classManifest) !== JSON.stringify(expB.classManifest)) {
    differences.push({
      field: 'classManifest',
      valueA: `${expA.classManifest.length} classes`,
      valueB: `${expB.classManifest.length} classes`,
    });
  }

  return {
    experimentA: `${expA.experimentId}@${expA.experimentVersion}`,
    experimentB: `${expB.experimentId}@${expB.experimentVersion}`,
    identicalInputs: differences.length === 0,
    differences,
  };
}

export function validateExperimentRegistry(records: unknown): string[] {
  if (!Array.isArray(records)) return ['Experiment registry must be an array'];
  const errors: string[] = [];
  const seen = new Set<string>();

  records.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      errors.push(`experiments[${idx}] must be an object`);
      return;
    }
    const r = item as Partial<UzSLExperimentRecord>;
    if (r.schema !== 'signal.uzsl.experiment-record' || r.schemaVersion !== 1) {
      errors.push(`experiments[${idx}] has unsupported schema/version`);
    }
    const key = `${r.experimentId}::${r.experimentVersion}`;
    if (!r.experimentId?.trim() || !r.experimentVersion?.trim()) {
      errors.push(`experiments[${idx}] requires experimentId and experimentVersion`);
    } else if (seen.has(key)) {
      errors.push(`Duplicate experimentId+version: ${key}`);
    } else {
      seen.add(key);
    }
    if (r.executionMode === 'dry_run' && r.didTrainRealWeights) {
      errors.push(`experiments[${idx}] dry_run cannot claim didTrainRealWeights=true`);
    }
  });

  return errors;
}
