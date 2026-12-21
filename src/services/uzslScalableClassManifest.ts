import { UZSL_50_WORDS, resolveCanonicalCategory } from '../data/uzslVocabulary';
import { hashCanonicalObject } from './uzslHash';
import type { UzSLSemanticRelation } from '../types/uzslSemanticGraph';
import type { UzSLEntry } from '../types/uzslVocabulary';
import type {
  UzSLManifestComparisonReport,
  UzSLScalableApprovalStatus,
  UzSLScalableClassEntry,
  UzSLScalableClassManifest,
  UzSLVocabularyPartition,
  UzSLVocabularyPartitionStrategy,
  UzSLVocabularyShard,
} from '../types/uzslScalableArchitectureV6';

const BASELINE_IDS = UZSL_50_WORDS.map((w) => w.id);

function mapApprovalStatus(entry: UzSLEntry): UzSLScalableApprovalStatus {
  if (entry.recognitionStatus === 'trained') return 'baseline_trained';
  if (entry.recognitionStatus === 'validated' && entry.verified) return 'validated_trainable';
  if (entry.verificationStatus === 'linguistic_review') return 'linguistically_reviewed';
  if (entry.recognitionStatus === 'expansion_candidate') return 'expansion_candidate';
  return 'dictionary_only';
}

export function buildScalableClassManifest(
  additionalEntries: UzSLEntry[] = [],
  options: {
    manifestVersion?: string;
    dataVersion?: string;
    sourceManifestVersion?: string;
  } = {}
): UzSLScalableClassManifest {
  const manifestVersion = options.manifestVersion ?? '6.0.0-spec';
  const dataVersion = options.dataVersion ?? 'v6.0.0';
  const sourceVersion = options.sourceManifestVersion ?? 'baseline-50-v1';

  const baselineClasses: UzSLScalableClassEntry[] = UZSL_50_WORDS.map((word, index) => ({
    classId: word.id,
    outputIndex: index,
    approvalStatus: 'baseline_trained',
    trainable: true,
    sourceManifestVersion: 'baseline-50-v1',
    category: resolveCanonicalCategory(word.category),
  }));

  const seenIds = new Set(baselineClasses.map((c) => c.classId));
  const extraClasses: UzSLScalableClassEntry[] = [];

  for (const entry of additionalEntries) {
    if (seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    const approvalStatus = mapApprovalStatus(entry);
    extraClasses.push({
      classId: entry.id,
      outputIndex: baselineClasses.length + extraClasses.length,
      approvalStatus,
      trainable: approvalStatus === 'validated_trainable',
      sourceManifestVersion: sourceVersion,
      category: entry.category ? resolveCanonicalCategory(entry.category) : undefined,
    });
  }

  const classes = [...baselineClasses, ...extraClasses];
  const manifestSha256 = hashCanonicalObject({
    manifestVersion,
    dataVersion,
    baselinePrefixCount: 50,
    classes,
  });

  return {
    schema: 'signal.uzsl.scalable-class-manifest',
    schemaVersion: 1,
    manifestVersion,
    dataVersion,
    baselinePrefixCount: 50,
    manifestSha256,
    classes,
  };
}

export function validateScalableClassManifest(manifest: unknown): string[] {
  const errors: string[] = [];
  if (!manifest || typeof manifest !== 'object') {
    return ['Scalable class manifest must be an object'];
  }
  const m = manifest as Partial<UzSLScalableClassManifest>;
  if (m.schema !== 'signal.uzsl.scalable-class-manifest' || m.schemaVersion !== 1) {
    errors.push('Unsupported scalable class manifest schema/version');
  }
  if (!m.manifestVersion?.trim() || !m.manifestSha256?.trim()) {
    errors.push('manifestVersion and manifestSha256 are required');
  }
  if (!Array.isArray(m.classes) || m.classes.length < BASELINE_IDS.length) {
    errors.push('Manifest must include at least the 50 baseline production classes');
    return errors;
  }

  const prefixOk = BASELINE_IDS.every(
    (id, idx) =>
      m.classes?.[idx]?.classId === id &&
      m.classes?.[idx]?.outputIndex === idx &&
      m.classes?.[idx]?.approvalStatus === 'baseline_trained'
  );
  if (!prefixOk) {
    errors.push('Manifest must preserve the exact 50 baseline class IDs and indices 0..49 as an immutable prefix');
  }

  const seenIds = new Set<string>();
  const seenIndices = new Set<number>();

  m.classes.forEach((cls, idx) => {
    if (!cls.classId?.trim()) errors.push(`classes[${idx}].classId is required`);
    if (seenIds.has(cls.classId)) errors.push(`Duplicate classId: ${cls.classId}`);
    seenIds.add(cls.classId);

    if (seenIndices.has(cls.outputIndex)) errors.push(`Duplicate outputIndex: ${cls.outputIndex}`);
    seenIndices.add(cls.outputIndex);
    if (cls.outputIndex !== idx) errors.push(`Non-sequential outputIndex at ${cls.classId}`);

    if (
      (cls.approvalStatus === 'dictionary_only' || cls.approvalStatus === 'expansion_candidate') &&
      cls.trainable
    ) {
      errors.push(`Unvalidated ${cls.approvalStatus} class ${cls.classId} cannot be marked trainable`);
    }
  });

  return errors;
}

export function compareScalableManifests(
  base: UzSLScalableClassManifest,
  target: UzSLScalableClassManifest
): UzSLManifestComparisonReport {
  const baseMap = new Map(base.classes.map((c) => [c.classId, c]));
  const targetMap = new Map(target.classes.map((c) => [c.classId, c]));

  const addedClassIds = target.classes.filter((c) => !baseMap.has(c.classId)).map((c) => c.classId);
  const removedClassIds = base.classes.filter((c) => !targetMap.has(c.classId)).map((c) => c.classId);
  const indexShifts: UzSLManifestComparisonReport['indexShifts'] = [];
  const approvalChanges: UzSLManifestComparisonReport['approvalChanges'] = [];

  for (const cls of target.classes) {
    const prev = baseMap.get(cls.classId);
    if (!prev) continue;
    if (prev.outputIndex !== cls.outputIndex) {
      indexShifts.push({ classId: cls.classId, fromIndex: prev.outputIndex, toIndex: cls.outputIndex });
    }
    if (prev.approvalStatus !== cls.approvalStatus) {
      approvalChanges.push({ classId: cls.classId, from: prev.approvalStatus, to: cls.approvalStatus });
    }
  }

  const isCompatibleWithBaselinePrefix =
    BASELINE_IDS.every(
      (id, idx) => target.classes[idx]?.classId === id && target.classes[idx]?.outputIndex === idx
    ) && indexShifts.every((s) => s.fromIndex >= 50 && s.toIndex >= 50);

  return {
    baseVersion: base.manifestVersion,
    targetVersion: target.manifestVersion,
    addedClassIds,
    removedClassIds,
    indexShifts,
    approvalChanges,
    isCompatibleWithBaselinePrefix,
  };
}

export function partitionVocabulary(
  manifest: UzSLScalableClassManifest,
  strategy: UzSLVocabularyPartitionStrategy,
  options: {
    shardSize?: number;
    reviewedHierarchyRelations?: UzSLSemanticRelation[];
  } = {}
): UzSLVocabularyPartition {
  const shards: UzSLVocabularyShard[] = [];
  const reverseMapping: UzSLVocabularyPartition['reverseMapping'] = {};
  const incompleteReasons: string[] = [];

  if (strategy === 'flat') {
    shards.push({
      shardId: 'flat_all',
      label: 'All Manifest Classes (Flat)',
      classIds: manifest.classes.map((c) => c.classId),
      globalIndices: manifest.classes.map((c) => c.outputIndex),
    });
  } else if (strategy === 'sharded') {
    const size = Math.max(10, options.shardSize ?? 50);
    for (let i = 0; i < manifest.classes.length; i += size) {
      const slice = manifest.classes.slice(i, i + size);
      shards.push({
        shardId: `shard_${Math.floor(i / size) + 1}`,
        label: `Shard ${Math.floor(i / size) + 1} (indices ${i}..${i + slice.length - 1})`,
        classIds: slice.map((c) => c.classId),
        globalIndices: slice.map((c) => c.outputIndex),
      });
    }
  } else if (strategy === 'category') {
    const groups = new Map<string, UzSLScalableClassEntry[]>();
    for (const cls of manifest.classes) {
      const cat = cls.category?.trim() || 'unassigned';
      if (cat === 'unassigned') {
        incompleteReasons.push(`Class ${cls.classId} lacks approved category metadata`);
      }
      const list = groups.get(cat) || [];
      list.push(cls);
      groups.set(cat, list);
    }
    for (const [cat, list] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      shards.push({
        shardId: `cat_${cat}`,
        label: `Category: ${cat}`,
        classIds: list.map((c) => c.classId),
        globalIndices: list.map((c) => c.outputIndex),
      });
    }
  } else if (strategy === 'hierarchical') {
    const reviewed = (options.reviewedHierarchyRelations || []).filter(
      (r) => (r.type === 'broader' || r.type === 'narrower') && r.isSignLanguageVerified
    );
    const parentOf = new Map<string, string>();
    for (const rel of reviewed) {
      if (rel.type === 'broader') parentOf.set(rel.targetId, rel.sourceId);
      else parentOf.set(rel.sourceId, rel.targetId);
    }
    const groups = new Map<string, UzSLScalableClassEntry[]>();
    for (const cls of manifest.classes) {
      const root = parentOf.get(cls.classId) || 'unassigned_hierarchy';
      if (root === 'unassigned_hierarchy') {
        incompleteReasons.push(`Class ${cls.classId} lacks sign-verified hierarchy parent`);
      }
      const list = groups.get(root) || [];
      list.push(cls);
      groups.set(root, list);
    }
    for (const [root, list] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      shards.push({
        shardId: `hier_${root}`,
        label: `Hierarchy Node: ${root}`,
        classIds: list.map((c) => c.classId),
        globalIndices: list.map((c) => c.outputIndex),
      });
    }
  }

  for (const shard of shards) {
    shard.classIds.forEach((classId, localIndex) => {
      reverseMapping[classId] = {
        shardId: shard.shardId,
        localIndex,
        globalIndex: shard.globalIndices[localIndex],
      };
    });
  }

  return {
    strategy,
    partitionId: `part-${strategy}-${manifest.manifestVersion}`,
    version: manifest.manifestVersion,
    isComplete: incompleteReasons.length === 0,
    incompleteReasons,
    shards,
    reverseMapping,
  };
}
