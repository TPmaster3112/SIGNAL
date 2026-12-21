import { BASELINE_CHECKPOINT_SHA256 } from './uzslExpansionEngine';
import { validateEvaluationReport } from './uzslEvaluation';
import { validateDatasetRegistryEntry } from './uzslDatasetRegistry';
import { validateModelRegistryEntry } from './uzslModelRegistry';
import type { UzSLDatasetRegistryEntry } from '../types/uzslDatasetRegistry';
import type { UzSLModelRegistryEntry } from '../types/uzslModelRegistry';

export interface UzSLPromotionCheckResult {
  eligible: boolean;
  blockingReasons: string[];
  warnings: string[];
}

export interface UzSLProposedDeploymentManifest {
  schema: 'signal.uzsl.proposed-deployment-manifest';
  schemaVersion: 1;
  autoDeploy: false;
  productionReplaced: false;
  activeProductionModel: {
    modelId: 'uzsl-baseline-50';
    modelVersion: 'baseline-50-v1';
    checkpointSha256: string;
  };
  proposedCandidate: {
    modelId: string;
    modelVersion: string;
    checkpointSha256: string;
    datasetVersion: string;
    numClasses: number;
    evaluationReportId: string;
    approverId: string;
    approvedAt: string;
  };
}

export function evaluatePromotionEligibility(
  model: UzSLModelRegistryEntry | null | undefined,
  dataset: UzSLDatasetRegistryEntry | null | undefined,
  context: {
    expectedCheckpointSha256?: string;
    approverId?: string;
  } = {}
): UzSLPromotionCheckResult {
  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  if (!model) {
    return { eligible: false, blockingReasons: ['Model artifact not found'], warnings };
  }
  if (model.isImmutableBaseline) {
    blockingReasons.push('Immutable baseline model is already the active production model.');
  }
  const modelErrors = validateModelRegistryEntry(model);
  blockingReasons.push(...modelErrors);

  if (!context.expectedCheckpointSha256 || model.checkpointSha256 !== context.expectedCheckpointSha256) {
    blockingReasons.push('Checkpoint SHA-256 verification failed.');
  }
  if (model.compatibilityStatus !== 'compatible') {
    blockingReasons.push(`Model compatibilityStatus is "${model.compatibilityStatus}" (must be "compatible").`);
  }
  if (model.approvalStatus !== 'approved') {
    blockingReasons.push(`Model approvalStatus is "${model.approvalStatus}" (must be "approved").`);
  }

  if (!dataset) {
    blockingReasons.push('Dataset manifest not found.');
  } else {
    blockingReasons.push(...validateDatasetRegistryEntry(dataset));
    if (dataset.datasetVersion !== model.datasetVersion || !dataset.participantSeparated ||
        dataset.classManifest.length !== model.numClasses ||
        dataset.classManifest.some((label, i) => model.classManifest[i] !== label)) {
      blockingReasons.push('Dataset version, participant split or output labels differ from model.');
    }
    if (dataset.status !== 'approved_for_training') {
      blockingReasons.push(`Dataset status is "${dataset.status}" (must be approved_for_training).`);
    }
    if (!dataset.provenance.consentVerified) {
      blockingReasons.push('Dataset provenance consentVerified is false.');
    }
  }

  if (!model.evaluationReport) {
    blockingReasons.push('Evaluation report is missing.');
  } else {
    blockingReasons.push(
      ...validateEvaluationReport(model.evaluationReport, {
        expectedNumClasses: model.numClasses,
        requireHeldOutSplit: true,
      })
    );
    const report = model.evaluationReport;
    if (report.modelId !== model.modelId || report.modelVersion !== model.modelVersion ||
        report.datasetVersion !== model.datasetVersion) {
      blockingReasons.push('Evaluation evidence refers to a different model or dataset.');
    }
    if (model.classManifest.some((label, index) => {
      const support = report.perClassMetrics?.[label]?.support;
      const row = report.confusionMatrix?.[index];
      return !Number.isInteger(support) || support <= 0 || !Array.isArray(row) ||
        support !== row.reduce((sum, count) => sum + count, 0);
    })) blockingReasons.push('Every model label needs matching positive held-out support.');
    if (!model.evaluationReport.participantSeparated) {
      blockingReasons.push('Evaluation report must be participant-separated.');
    }
  }

  if (!context.approverId?.trim()) {
    blockingReasons.push('Explicit approverId is required for promotion.');
  }

  return {
    eligible: blockingReasons.length === 0,
    blockingReasons: [...new Set(blockingReasons)],
    warnings,
  };
}

export function proposeModelPromotion(
  model: UzSLModelRegistryEntry,
  dataset: UzSLDatasetRegistryEntry,
  context: { expectedCheckpointSha256?: string; approverId: string; approvedAt?: string }
): { ok: true; manifest: UzSLProposedDeploymentManifest } | { ok: false; blockingReasons: string[] } {
  const check = evaluatePromotionEligibility(model, dataset, context);
  if (!check.eligible || !model.evaluationReport) {
    return { ok: false, blockingReasons: check.blockingReasons };
  }

  return {
    ok: true,
    manifest: {
      schema: 'signal.uzsl.proposed-deployment-manifest',
      schemaVersion: 1,
      autoDeploy: false,
      productionReplaced: false,
      activeProductionModel: {
        modelId: 'uzsl-baseline-50',
        modelVersion: 'baseline-50-v1',
        checkpointSha256: BASELINE_CHECKPOINT_SHA256,
      },
      proposedCandidate: {
        modelId: model.modelId,
        modelVersion: model.modelVersion,
        checkpointSha256: model.checkpointSha256,
        datasetVersion: dataset.datasetVersion,
        numClasses: model.numClasses,
        evaluationReportId: model.evaluationReport.reportId,
        approverId: context.approverId.trim(),
        approvedAt: context.approvedAt ?? new Date().toISOString(),
      },
    },
  };
}
