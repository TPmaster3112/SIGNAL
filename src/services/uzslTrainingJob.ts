import { validateTrainingConfig } from './uzslTrainingConfig';
import type { UzSLTrainingConfig } from '../types/uzslTrainingConfig';
import type { UzSLTrainingJob, UzSLTrainingJobStatus } from '../types/uzslTrainingJob';

const JOB_TRANSITIONS: Record<UzSLTrainingJobStatus, readonly UzSLTrainingJobStatus[]> = {
  draft: ['queued', 'cancelled', 'rejected'],
  queued: ['running', 'cancelled', 'rejected'],
  running: ['completed', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
  rejected: [],
};

export function createTrainingJob(
  config: UzSLTrainingConfig,
  options: {
    jobId: string;
    executionMode?: 'dry_run' | 'offline_worker';
    validationReportRef?: string | null;
  }
): { ok: true; job: UzSLTrainingJob } | { ok: false; errors: string[] } {
  const errors = validateTrainingConfig(config);
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  const mode = options.executionMode ?? 'dry_run';
  return {
    ok: true,
    job: {
      schema: 'signal.uzsl.training-job',
      schemaVersion: 1,
      jobId: options.jobId,
      executionMode: mode,
      didTrainRealWeights: false,
      datasetVersion: config.datasetVersion,
      configId: config.configId,
      configVersion: config.configVersion,
      architectureId: config.architectureId,
      classManifest: [...config.classManifest],
      randomSeed: config.randomSeed,
      environment: {
        hardwareProfile: config.hardwareProfile,
        runner: mode === 'dry_run' ? 'browser-dry-run-planner' : 'offline-python-trainer',
      },
      startedAt: null,
      endedAt: null,
      status: 'draft',
      outputArtifactRef: null,
      logsRef: null,
      validationReportRef: options.validationReportRef ?? null,
    },
  };
}

export function canTransitionJobStatus(
  from: UzSLTrainingJobStatus,
  to: UzSLTrainingJobStatus
): { allowed: boolean; reason?: string } {
  if (from === to) return { allowed: false, reason: 'Job is already in this status.' };
  const allowedTargets = JOB_TRANSITIONS[from] || [];
  if (!allowedTargets.includes(to)) {
    return {
      allowed: false,
      reason: `Invalid job transition "${from}" -> "${to}".`,
    };
  }
  return { allowed: true };
}

export function transitionTrainingJob(
  job: UzSLTrainingJob,
  to: UzSLTrainingJobStatus,
  meta: { timestamp?: string; reason?: string; outputArtifactRef?: string; logsRef?: string } = {}
): { ok: true; job: UzSLTrainingJob } | { ok: false; error: string } {
  const check = canTransitionJobStatus(job.status, to);
  if (!check.allowed) {
    return { ok: false, error: check.reason || 'Transition rejected.' };
  }
  if (to === 'completed' && job.executionMode === 'dry_run') {
    return {
      ok: false,
      error: 'A dry_run job cannot transition to completed as if it trained real weights.',
    };
  }
  const ts = meta.timestamp ?? new Date().toISOString();
  return {
    ok: true,
    job: {
      ...job,
      status: to,
      statusReason: meta.reason ?? job.statusReason,
      startedAt: to === 'running' ? ts : job.startedAt,
      endedAt: ['completed', 'failed', 'cancelled', 'rejected'].includes(to) ? ts : job.endedAt,
      outputArtifactRef: meta.outputArtifactRef ?? job.outputArtifactRef,
      logsRef: meta.logsRef ?? job.logsRef,
    },
  };
}
