import type { UzSLEvaluationReport } from '../types/uzslModelRegistry';

function inUnitInterval(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

export function validateEvaluationReport(
  value: unknown,
  options: { expectedNumClasses?: number; requireHeldOutSplit?: boolean } = {}
): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['Evaluation report must be an object'];
  const r = value as Partial<UzSLEvaluationReport>;

  if (r.schema !== 'signal.uzsl.evaluation-report' || r.schemaVersion !== 1) {
    errors.push('Unsupported evaluation report schema/version');
  }
  if (!r.reportId?.trim() || !r.modelId?.trim() || !r.datasetVersion?.trim()) {
    errors.push('reportId, modelId, and datasetVersion are required');
  }
  if (!r.splitType || !['train', 'validation', 'held_out_test', 'cross_participant'].includes(r.splitType)) {
    errors.push('Invalid splitType');
  } else if (options.requireHeldOutSplit && r.splitType !== 'held_out_test' && r.splitType !== 'cross_participant') {
    errors.push(`Split type "${r.splitType}" cannot be used as held-out test evidence`);
  }

  if (!inUnitInterval(r.accuracy)) errors.push('accuracy must be in [0, 1]');
  if (!inUnitInterval(r.macroPrecision)) errors.push('macroPrecision must be in [0, 1]');
  if (!inUnitInterval(r.macroRecall)) errors.push('macroRecall must be in [0, 1]');
  if (!inUnitInterval(r.macroF1)) errors.push('macroF1 must be in [0, 1]');
  if (!inUnitInterval(r.unknownRejectionRate)) errors.push('unknownRejectionRate must be in [0, 1]');

  if (!r.perClassMetrics || typeof r.perClassMetrics !== 'object' || Object.keys(r.perClassMetrics).length === 0) {
    errors.push('perClassMetrics must be a non-empty object');
  } else {
    for (const [cls, m] of Object.entries(r.perClassMetrics)) {
      if (!inUnitInterval(m.precision) || !inUnitInterval(m.recall) || !inUnitInterval(m.f1)) {
        errors.push(`perClassMetrics.${cls} values must be in [0, 1]`);
      }
      if (!Number.isInteger(m.support) || m.support < 0) {
        errors.push(`perClassMetrics.${cls}.support must be a non-negative integer`);
      }
    }
  }

  if (!Array.isArray(r.confusionMatrix) || r.confusionMatrix.length === 0) {
    errors.push('confusionMatrix must be a non-empty square matrix');
  } else {
    const n = r.confusionMatrix.length;
    if (options.expectedNumClasses && n !== options.expectedNumClasses) {
      errors.push(`confusionMatrix size (${n}) does not match expectedNumClasses (${options.expectedNumClasses})`);
    }
    for (let i = 0; i < n; i += 1) {
      const row = r.confusionMatrix[i];
      if (!Array.isArray(row) || row.length !== n || !row.every((v) => Number.isInteger(v) && v >= 0)) {
        errors.push(`confusionMatrix row ${i} must have ${n} non-negative integers`);
        break;
      }
    }
  }

  return errors;
}

export function compareEvaluationReports(
  baseline: UzSLEvaluationReport,
  candidate: UzSLEvaluationReport
): {
  accuracyDelta: number;
  macroF1Delta: number;
  macroPrecisionDelta: number;
  macroRecallDelta: number;
} {
  return {
    accuracyDelta: Number((candidate.accuracy - baseline.accuracy).toFixed(4)),
    macroF1Delta: Number((candidate.macroF1 - baseline.macroF1).toFixed(4)),
    macroPrecisionDelta: Number((candidate.macroPrecision - baseline.macroPrecision).toFixed(4)),
    macroRecallDelta: Number((candidate.macroRecall - baseline.macroRecall).toFixed(4)),
  };
}
