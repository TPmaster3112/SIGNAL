import presetsJson from '../data/uzslTrainingPresets.json';
import { UZSL_50_WORDS } from '../data/uzslBaselineVocabulary';
import type { UzSLEntry } from '../types/uzslVocabulary';
import type { UzSLTrainingConfig } from '../types/uzslTrainingConfig';

const BASELINE_IDS = UZSL_50_WORDS.map((w) => w.id);

export const TRAINING_PRESETS: UzSLTrainingConfig[] = (presetsJson as UzSLTrainingConfig[]).map(
  (preset) => ({
    ...preset,
    classManifest: preset.classManifest.length > 0 ? preset.classManifest : [...BASELINE_IDS],
    numClasses: preset.classManifest.length > 0 ? preset.classManifest.length : BASELINE_IDS.length,
  })
);

export function validateTrainingConfig(
  value: unknown,
  options: {
    vocabulary?: UzSLEntry[];
    approvedExpansionIds?: ReadonlySet<string>;
  } = {}
): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['Training configuration must be an object'];
  const cfg = value as Partial<UzSLTrainingConfig>;

  if (cfg.schema !== 'signal.uzsl.training-config' || cfg.schemaVersion !== 1) {
    errors.push('Unsupported training configuration schema/version');
  }
  if (!cfg.configId?.trim() || !cfg.configVersion?.trim()) {
    errors.push('configId and configVersion are required');
  }
  if (!cfg.datasetVersion?.trim() || !cfg.vocabularyManifestVersion?.trim()) {
    errors.push('datasetVersion and vocabularyManifestVersion are required');
  }
  if (cfg.sequenceLength !== 32) errors.push('sequenceLength must be 32');
  if (cfg.featureDimensions !== 708) errors.push('featureDimensions must be 708');
  if (cfg.rawVectorSize !== 1662) errors.push('rawVectorSize must be 1662');

  if (!cfg.splits || cfg.splits.strategy !== 'participant_separated') {
    errors.push('splits.strategy must be participant_separated');
  } else {
    if ((cfg.splits.allowParticipantLeakage as unknown) !== false) {
      errors.push('splits.allowParticipantLeakage must be false');
    }
    const sum =
      (cfg.splits.trainRatio ?? 0) +
      (cfg.splits.validationRatio ?? 0) +
      (cfg.splits.testRatio ?? 0);
    if (Math.abs(sum - 1) > 0.001) {
      errors.push(`Split ratios must sum to 1.0 (got ${sum.toFixed(3)})`);
    }
    if ((cfg.splits.testRatio ?? 0) <= 0 || (cfg.splits.validationRatio ?? 0) <= 0) {
      errors.push('validationRatio and testRatio must be > 0');
    }
  }

  if (!Number.isInteger(cfg.batchSize) || (cfg.batchSize ?? 0) < 1) {
    errors.push('batchSize must be a positive integer');
  }
  if (typeof cfg.learningRate !== 'number' || cfg.learningRate <= 0 || cfg.learningRate > 0.1) {
    errors.push('learningRate must be in (0, 0.1]');
  }
  if (!Number.isInteger(cfg.maxEpochs) || (cfg.maxEpochs ?? 0) < 1) {
    errors.push('maxEpochs must be a positive integer');
  }

  if (!Array.isArray(cfg.classManifest) || cfg.classManifest.length < BASELINE_IDS.length) {
    errors.push('classManifest must include at least the 50 baseline classes');
  } else {
    if (cfg.numClasses !== cfg.classManifest.length) {
      errors.push('numClasses must match classManifest.length');
    }
    if (new Set(cfg.classManifest).size !== cfg.classManifest.length) {
      errors.push('classManifest contains duplicate class IDs');
    }
    const prefixMatches = BASELINE_IDS.every((id, idx) => cfg.classManifest?.[idx] === id);
    if (!prefixMatches) {
      errors.push('classManifest must preserve the exact 50 baseline class IDs and order as prefix');
    }

    const extraIds = cfg.classManifest.slice(BASELINE_IDS.length);
    if (extraIds.length > 0 && options.vocabulary) {
      const vocabMap = new Map(options.vocabulary.map((v) => [v.id, v]));
      for (const id of extraIds) {
        const entry = vocabMap.get(id);
        if (!entry) {
          errors.push(`Unknown class ID in classManifest: ${id}`);
        } else if (
          entry.recognitionStatus === 'dictionary' ||
          entry.recognitionStatus === 'alphabet' ||
          (!entry.verified && !options.approvedExpansionIds?.has(id))
        ) {
          errors.push(`Unapproved or dictionary-only class cannot enter training config: ${id}`);
        }
      }
    }
  }

  return errors;
}
