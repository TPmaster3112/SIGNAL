import { resolveCanonicalCategory, toUzbekSearchKey } from '../data/uzslVocabulary';
import type { UzSLSemanticRelation } from '../types/uzslSemanticGraph';
import type { UzSLEntry } from '../types/uzslVocabulary';

export type UzSLClusterBasis =
  | 'text_similarity'
  | 'normalized_spelling'
  | 'translation_similarity'
  | 'semantic_relation'
  | 'manual_review';

export type UzSLClusterReviewStatus = 'unreviewed' | 'queued_for_review' | 'reviewed';

export interface UzSLLexicalCluster {
  clusterId: string;
  basis: UzSLClusterBasis;
  similarityDomain: 'lexical_only';
  gestureSimilarityClaimed: false;
  label: string;
  category: string;
  conceptIds: string[];
  similarityScore: number;
  evidence: string;
  reviewStatus: UzSLClusterReviewStatus;
  warning?: string;
}

export interface UzSLCategoryClusterSummary {
  category: string;
  clusterCount: number;
  conceptsInClusters: number;
  nearDuplicateCount: number;
  synonymCandidateCount: number;
}

export interface UzSLLexicalClusteringReport {
  schema: 'signal.uzsl.lexical-clustering';
  schemaVersion: 1;
  dataVersion: string;
  baselineManifestVersion: 'baseline-50-v1';
  similarityDomain: 'lexical_only';
  disclaimer: string;
  totalConceptsAnalyzed: number;
  clusterCount: number;
  clusters: UzSLLexicalCluster[];
  nearDuplicateWarnings: UzSLLexicalCluster[];
  spellingVariantClusters: UzSLLexicalCluster[];
  synonymCandidateClusters: UzSLLexicalCluster[];
  linguisticReviewQueue: string[];
  categorySummaries: UzSLCategoryClusterSummary[];
}

function diceBigrams(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      intersection += 1;
      bigramsA.set(bg, count - 1);
    }
  }
  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

export function buildLexicalClusters(
  entries: UzSLEntry[],
  relations: UzSLSemanticRelation[] = [],
  options: { textSimilarityThreshold?: number; dataVersion?: string } = {}
): UzSLLexicalClusteringReport {
  const threshold = options.textSimilarityThreshold ?? 0.8;
  const dataVersion = options.dataVersion ?? 'v3.0.0';
  const eligible = entries.filter((e) => e.recognitionStatus !== 'alphabet');
  const clusters: UzSLLexicalCluster[] = [];
  const seenClusterSignatures = new Set<string>();

  function addCluster(cluster: UzSLLexicalCluster) {
    const sortedIds = [...new Set(cluster.conceptIds)].sort();
    if (sortedIds.length < 2) return;
    const sig = `${cluster.basis}::${sortedIds.join(',')}`;
    if (seenClusterSignatures.has(sig)) return;
    seenClusterSignatures.add(sig);
    clusters.push({ ...cluster, conceptIds: sortedIds });
  }

  // 1. Normalized spelling / near-duplicate variants
  const normGroups = new Map<string, { cat: string; ids: string[] }>();
  for (const entry of eligible) {
    const cat = resolveCanonicalCategory(entry.category);
    const stripped = entry.latin.replace(/\s*\([^)]*\)\s*/g, '').trim();
    const key = `${toUzbekSearchKey(stripped)}::${cat}`;
    const group = normGroups.get(key) || { cat, ids: [] };
    group.ids.push(entry.id);
    normGroups.set(key, group);
  }
  for (const [key, group] of normGroups.entries()) {
    if (group.ids.length > 1) {
      addCluster({
        clusterId: `norm_${clusters.length + 1}`,
        basis: 'normalized_spelling',
        similarityDomain: 'lexical_only',
        gestureSimilarityClaimed: false,
        label: `Normalized spelling group (${key.split('::')[0]})`,
        category: group.cat,
        conceptIds: group.ids,
        similarityScore: 0.96,
        evidence: 'Identical normalized Uzbek Latin/Cyrillic spelling after apostrophe/parenthetical folding.',
        reviewStatus: 'queued_for_review',
        warning: 'Potential near-duplicate or spelling variant; do not merge automatically.',
      });
    }
  }

  // 2. Translation similarity (shared core English meaning within same category)
  const transGroups = new Map<string, { cat: string; eng: string; ids: string[] }>();
  for (const entry of eligible) {
    const cat = resolveCanonicalCategory(entry.category);
    const engCore = entry.english.split('/')[0].replace(/\([^)]*\)/g, '').trim().toLowerCase();
    if (engCore.length < 3) continue;
    const key = `${engCore}::${cat}`;
    const group = transGroups.get(key) || { cat, eng: engCore, ids: [] };
    group.ids.push(entry.id);
    transGroups.set(key, group);
  }
  for (const group of transGroups.values()) {
    if (group.ids.length > 1) {
      addCluster({
        clusterId: `trans_${clusters.length + 1}`,
        basis: 'translation_similarity',
        similarityDomain: 'lexical_only',
        gestureSimilarityClaimed: false,
        label: `Shared English gloss "${group.eng}"`,
        category: group.cat,
        conceptIds: group.ids,
        similarityScore: 0.85,
        evidence: `Entries share English core translation "${group.eng}" in category "${group.cat}".`,
        reviewStatus: 'queued_for_review',
        warning: 'Lexical synonym candidate; UzSL may use distinct or identical signs.',
      });
    }
  }

  // 3. Semantic relation synonym_candidates
  const entryCatMap = new Map(eligible.map((e) => [e.id, resolveCanonicalCategory(e.category)]));
  for (const rel of relations) {
    if (rel.type === 'synonym_candidate' && entryCatMap.has(rel.sourceId) && entryCatMap.has(rel.targetId)) {
      addCluster({
        clusterId: `sem_${rel.id}`,
        basis: 'semantic_relation',
        similarityDomain: 'lexical_only',
        gestureSimilarityClaimed: false,
        label: `Semantic synonym candidate (${rel.sourceId} / ${rel.targetId})`,
        category: entryCatMap.get(rel.sourceId) || 'society',
        conceptIds: [rel.sourceId, rel.targetId],
        similarityScore: rel.confidence,
        evidence: rel.evidence,
        reviewStatus: rel.reviewStatus === 'reviewed' ? 'reviewed' : 'queued_for_review',
      });
    }
  }

  // 4. Deterministic character-bigram text similarity within each category
  const byCategory = new Map<string, Array<{ entry: UzSLEntry; key: string }>>();
  for (const entry of eligible) {
    const cat = resolveCanonicalCategory(entry.category);
    const list = byCategory.get(cat) || [];
    list.push({ entry, key: toUzbekSearchKey(entry.latin) });
    byCategory.set(cat, list);
  }
  for (const [cat, items] of byCategory.entries()) {
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (a.key.length < 4 || b.key.length < 4) continue;
        if (Math.abs(a.key.length - b.key.length) > 3) continue;
        const score = diceBigrams(a.key, b.key);
        if (score >= threshold && a.key !== b.key) {
          addCluster({
            clusterId: `text_${clusters.length + 1}`,
            basis: 'text_similarity',
            similarityDomain: 'lexical_only',
            gestureSimilarityClaimed: false,
            label: `Similar spelling: ${a.entry.latin} ~ ${b.entry.latin}`,
            category: cat,
            conceptIds: [a.entry.id, b.entry.id],
            similarityScore: Number(score.toFixed(3)),
            evidence: `Deterministic bigram Dice similarity (${score.toFixed(2)} >= ${threshold}).`,
            reviewStatus: 'unreviewed',
          });
        }
      }
    }
  }

  clusters.sort((a, b) => b.similarityScore - a.similarityScore || a.clusterId.localeCompare(b.clusterId));

  const nearDuplicateWarnings = clusters.filter((c) => c.basis === 'normalized_spelling');
  const spellingVariantClusters = clusters.filter(
    (c) => c.basis === 'normalized_spelling' || c.basis === 'text_similarity'
  );
  const synonymCandidateClusters = clusters.filter(
    (c) => c.basis === 'translation_similarity' || c.basis === 'semantic_relation'
  );

  const reviewQueueSet = new Set<string>();
  for (const c of clusters) {
    if (c.reviewStatus !== 'reviewed') {
      for (const id of c.conceptIds) reviewQueueSet.add(id);
    }
  }

  const catSummaryMap = new Map<string, { clusters: number; concepts: Set<string>; nearDups: number; syns: number }>();
  for (const c of clusters) {
    const summary = catSummaryMap.get(c.category) || {
      clusters: 0,
      concepts: new Set<string>(),
      nearDups: 0,
      syns: 0,
    };
    summary.clusters += 1;
    c.conceptIds.forEach((id) => summary.concepts.add(id));
    if (c.basis === 'normalized_spelling') summary.nearDups += 1;
    if (c.basis === 'translation_similarity' || c.basis === 'semantic_relation') summary.syns += 1;
    catSummaryMap.set(c.category, summary);
  }

  const categorySummaries: UzSLCategoryClusterSummary[] = [...catSummaryMap.entries()]
    .map(([category, s]) => ({
      category,
      clusterCount: s.clusters,
      conceptsInClusters: s.concepts.size,
      nearDuplicateCount: s.nearDups,
      synonymCandidateCount: s.syns,
    }))
    .sort((a, b) => b.clusterCount - a.clusterCount || a.category.localeCompare(b.category));

  return {
    schema: 'signal.uzsl.lexical-clustering',
    schemaVersion: 1,
    dataVersion,
    baselineManifestVersion: 'baseline-50-v1',
    similarityDomain: 'lexical_only',
    disclaimer:
      'Lexical similarity clusters reflect written Uzbek/English text only. They NEVER indicate visual or physical gesture similarity in UzSL.',
    totalConceptsAnalyzed: eligible.length,
    clusterCount: clusters.length,
    clusters,
    nearDuplicateWarnings,
    spellingVariantClusters,
    synonymCandidateClusters,
    linguisticReviewQueue: [...reviewQueueSet].sort(),
    categorySummaries,
  };
}
