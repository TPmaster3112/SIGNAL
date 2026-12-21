import curatedRelationsJson from '../data/uzslSemanticRelations.json';
import { resolveCanonicalCategory } from '../data/uzslVocabulary';
import type { UzSLEntry } from '../types/uzslVocabulary';
import type {
  UzSLRelationOrigin,
  UzSLRelationReviewStatus,
  UzSLRelationType,
  UzSLSemanticGraph,
  UzSLSemanticGraphExport,
  UzSLSemanticGraphStats,
  UzSLSemanticGraphValidationReport,
  UzSLSemanticRelation,
} from '../types/uzslSemanticGraph';

export const SEMANTIC_GRAPH_DATA_VERSION = 'v3.0.0';
export const CURATED_SEMANTIC_RELATIONS = curatedRelationsJson as UzSLSemanticRelation[];

const SYMMETRIC_TYPES = new Set<UzSLRelationType>([
  'related',
  'synonym_candidate',
  'homonym',
  'contrast',
  'same_category',
]);

function canonicalPairKey(a: string, b: string, type: UzSLRelationType): string {
  if (SYMMETRIC_TYPES.has(type)) {
    return a <= b ? `${a}::${b}::${type}` : `${b}::${a}::${type}`;
  }
  return `${a}::${b}::${type}`;
}

function undirectedPairKey(a: string, b: string): string {
  return a <= b ? `${a}::${b}` : `${b}::${a}`;
}

function detectHierarchyCycles(relations: UzSLSemanticRelation[]): string[][] {
  // Normalize broader (source -> target) and narrower (target -> source) into directed parent->child edges
  const adj = new Map<string, Set<string>>();
  for (const rel of relations) {
    if (rel.type === 'broader') {
      const set = adj.get(rel.sourceId) || new Set<string>();
      set.add(rel.targetId);
      adj.set(rel.sourceId, set);
    } else if (rel.type === 'narrower') {
      const set = adj.get(rel.targetId) || new Set<string>();
      set.add(rel.sourceId);
      adj.set(rel.targetId, set);
    }
  }

  const state = new Map<string, 'visiting' | 'visited'>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  function dfs(node: string) {
    state.set(node, 'visiting');
    stack.push(node);
    const neighbors = [...(adj.get(node) || [])].sort();
    for (const next of neighbors) {
      const nextState = state.get(next);
      if (nextState === 'visiting') {
        const idx = stack.indexOf(next);
        cycles.push([...stack.slice(idx), next]);
      } else if (!nextState) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(node, 'visited');
  }

  for (const node of [...adj.keys()].sort()) {
    if (!state.has(node)) dfs(node);
  }
  return cycles;
}

export function validateSemanticGraph(
  entries: UzSLEntry[],
  relations: UzSLSemanticRelation[]
): UzSLSemanticGraphValidationReport {
  const validIds = new Set(entries.map((e) => e.id));
  const invalidReferences: Array<{ relationId: string; missingConceptId: string }> = [];
  const selfReferences: string[] = [];
  const edgeMap = new Map<string, string[]>();
  const pairTypes = new Map<string, Array<{ id: string; type: UzSLRelationType; sourceId: string; targetId: string }>>();

  for (const rel of relations) {
    if (!validIds.has(rel.sourceId)) {
      invalidReferences.push({ relationId: rel.id, missingConceptId: rel.sourceId });
    }
    if (!validIds.has(rel.targetId)) {
      invalidReferences.push({ relationId: rel.id, missingConceptId: rel.targetId });
    }
    if (rel.sourceId === rel.targetId) {
      selfReferences.push(rel.id);
    }

    const edgeKey = canonicalPairKey(rel.sourceId, rel.targetId, rel.type);
    const list = edgeMap.get(edgeKey) || [];
    list.push(rel.id);
    edgeMap.set(edgeKey, list);

    const pKey = undirectedPairKey(rel.sourceId, rel.targetId);
    const pList = pairTypes.get(pKey) || [];
    pList.push({ id: rel.id, type: rel.type, sourceId: rel.sourceId, targetId: rel.targetId });
    pairTypes.set(pKey, pList);
  }

  const duplicateEdges = [...edgeMap.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([key, relationIds]) => ({ key, relationIds }));

  const contradictoryRelations: Array<{ pairKey: string; relationIds: string[]; reason: string }> = [];
  for (const [pairKey, items] of pairTypes.entries()) {
    const types = new Set(items.map((i) => i.type));
    if (types.has('contrast') && types.has('synonym_candidate')) {
      contradictoryRelations.push({
        pairKey,
        relationIds: items.map((i) => i.id),
        reason: 'Pair cannot be both contrast and synonym_candidate',
      });
    }
    if (types.has('broader') && types.has('narrower')) {
      // Check if same direction (A broader B and A narrower B)
      const broaderDirs = new Set(items.filter((i) => i.type === 'broader').map((i) => `${i.sourceId}->${i.targetId}`));
      const narrowerDirs = new Set(items.filter((i) => i.type === 'narrower').map((i) => `${i.sourceId}->${i.targetId}`));
      for (const dir of broaderDirs) {
        if (narrowerDirs.has(dir)) {
          contradictoryRelations.push({
            pairKey,
            relationIds: items.map((i) => i.id),
            reason: `Same direction (${dir}) marked both broader and narrower`,
          });
        }
      }
    }
  }

  const cycles = detectHierarchyCycles(relations);

  return {
    invalidReferences,
    duplicateEdges,
    selfReferences,
    contradictoryRelations,
    cycles,
    isValid:
      invalidReferences.length === 0 &&
      duplicateEdges.length === 0 &&
      selfReferences.length === 0 &&
      contradictoryRelations.length === 0 &&
      cycles.length === 0,
  };
}

export function buildSemanticGraph(
  entries: UzSLEntry[],
  relations: UzSLSemanticRelation[] = CURATED_SEMANTIC_RELATIONS,
  dataVersion = SEMANTIC_GRAPH_DATA_VERSION
): UzSLSemanticGraph {
  const conceptIds = entries.map((e) => e.id).sort();
  const conceptCategories: Record<string, string> = {};
  for (const entry of entries) {
    conceptCategories[entry.id] = resolveCanonicalCategory(entry.category);
  }
  const sortedRelations = [...relations].sort((a, b) => a.id.localeCompare(b.id));
  const validation = validateSemanticGraph(entries, sortedRelations);

  return {
    dataVersion,
    conceptIds,
    conceptCategories,
    relations: sortedRelations,
    validation,
  };
}

export function filterRelations(
  graph: UzSLSemanticGraph,
  filters: {
    type?: UzSLRelationType | 'all';
    reviewStatus?: UzSLRelationReviewStatus | 'all';
    origin?: UzSLRelationOrigin | 'all';
    conceptId?: string;
  } = {}
): UzSLSemanticRelation[] {
  return graph.relations.filter((rel) => {
    if (filters.type && filters.type !== 'all' && rel.type !== filters.type) return false;
    if (filters.reviewStatus && filters.reviewStatus !== 'all' && rel.reviewStatus !== filters.reviewStatus) {
      return false;
    }
    if (filters.origin && filters.origin !== 'all' && rel.origin !== filters.origin) return false;
    if (filters.conceptId && rel.sourceId !== filters.conceptId && rel.targetId !== filters.conceptId) {
      return false;
    }
    return true;
  });
}

export function getNeighbors(
  graph: UzSLSemanticGraph,
  conceptId: string,
  type?: UzSLRelationType
): Array<{ neighborId: string; relation: UzSLSemanticRelation; direction: 'outgoing' | 'incoming' }> {
  const results: Array<{
    neighborId: string;
    relation: UzSLSemanticRelation;
    direction: 'outgoing' | 'incoming';
  }> = [];

  for (const rel of graph.relations) {
    if (type && rel.type !== type) continue;
    if (rel.sourceId === conceptId) {
      results.push({ neighborId: rel.targetId, relation: rel, direction: 'outgoing' });
    } else if (rel.targetId === conceptId) {
      results.push({ neighborId: rel.sourceId, relation: rel, direction: 'incoming' });
    }
  }
  return results.sort((a, b) => a.neighborId.localeCompare(b.neighborId) || a.relation.id.localeCompare(b.relation.id));
}

export function getHierarchy(
  graph: UzSLSemanticGraph,
  conceptId: string
): { broader: string[]; narrower: string[] } {
  const broader = new Set<string>();
  const narrower = new Set<string>();
  for (const rel of graph.relations) {
    if (rel.type === 'broader') {
      if (rel.targetId === conceptId) broader.add(rel.sourceId);
      if (rel.sourceId === conceptId) narrower.add(rel.targetId);
    } else if (rel.type === 'narrower') {
      if (rel.sourceId === conceptId) broader.add(rel.targetId);
      if (rel.targetId === conceptId) narrower.add(rel.sourceId);
    }
  }
  return {
    broader: [...broader].sort(),
    narrower: [...narrower].sort(),
  };
}

export function getCategorySubgraph(
  graph: UzSLSemanticGraph,
  category: string
): { conceptIds: string[]; relations: UzSLSemanticRelation[] } {
  const canonical = resolveCanonicalCategory(category);
  const inCat = new Set(
    graph.conceptIds.filter((id) => graph.conceptCategories[id] === canonical)
  );
  const relations = graph.relations.filter(
    (rel) => inCat.has(rel.sourceId) && inCat.has(rel.targetId)
  );
  return { conceptIds: [...inCat].sort(), relations };
}

export function findOrphanConcepts(graph: UzSLSemanticGraph): string[] {
  const connected = new Set<string>();
  for (const rel of graph.relations) {
    connected.add(rel.sourceId);
    connected.add(rel.targetId);
  }
  return graph.conceptIds.filter((id) => !connected.has(id));
}

export function getSemanticGraphStats(graph: UzSLSemanticGraph): UzSLSemanticGraphStats {
  const byType: Record<UzSLRelationType, number> = {
    broader: 0,
    narrower: 0,
    related: 0,
    synonym_candidate: 0,
    homonym: 0,
    contrast: 0,
    same_category: 0,
  };
  const byReviewStatus: Record<UzSLRelationReviewStatus, number> = {
    unreviewed: 0,
    awaiting_review: 0,
    reviewed: 0,
    rejected: 0,
  };
  const byOrigin: Record<UzSLRelationOrigin, number> = {
    curated_lexical: 0,
    machine_suggested: 0,
    expert_reviewed: 0,
  };

  let unreviewedCount = 0;
  let signVerifiedCount = 0;

  for (const rel of graph.relations) {
    byType[rel.type] += 1;
    byReviewStatus[rel.reviewStatus] += 1;
    byOrigin[rel.origin] += 1;
    if (rel.reviewStatus !== 'reviewed') unreviewedCount += 1;
    if (rel.isSignLanguageVerified) signVerifiedCount += 1;
  }

  return {
    totalConcepts: graph.conceptIds.length,
    totalRelations: graph.relations.length,
    byType,
    byReviewStatus,
    byOrigin,
    orphanCount: findOrphanConcepts(graph).length,
    unreviewedCount,
    signVerifiedCount,
  };
}

export function exportSemanticGraph(
  graph: UzSLSemanticGraph,
  sourceVocabularyVersion = 'v1.410'
): UzSLSemanticGraphExport {
  return {
    schema: 'signal.uzsl.semantic-graph',
    schemaVersion: 1,
    dataVersion: graph.dataVersion,
    baselineManifestVersion: 'baseline-50-v1',
    sourceVocabularyVersion,
    integrityValidation: graph.validation,
    relations: graph.relations,
  };
}

export function validateSemanticGraphImport(
  payload: unknown,
  entries: UzSLEntry[]
): { valid: boolean; errors: string[]; validationReport?: UzSLSemanticGraphValidationReport } {
  const errors: string[] = [];
  if (!payload || typeof payload !== 'object') {
    return { valid: false, errors: ['Semantic graph payload must be an object'] };
  }
  const obj = payload as Partial<UzSLSemanticGraphExport>;
  if (obj.schema !== 'signal.uzsl.semantic-graph' || obj.schemaVersion !== 1) {
    errors.push('Unsupported semantic graph schema/version');
  }
  if (!Array.isArray(obj.relations)) {
    errors.push('Semantic graph payload must include a relations array');
    return { valid: false, errors };
  }

  const validationReport = validateSemanticGraph(entries, obj.relations);
  if (!validationReport.isValid) {
    if (validationReport.invalidReferences.length) {
      errors.push(`${validationReport.invalidReferences.length} invalid concept reference(s)`);
    }
    if (validationReport.duplicateEdges.length) {
      errors.push(`${validationReport.duplicateEdges.length} duplicate edge(s)`);
    }
    if (validationReport.selfReferences.length) {
      errors.push(`${validationReport.selfReferences.length} self-reference(s)`);
    }
    if (validationReport.contradictoryRelations.length) {
      errors.push(`${validationReport.contradictoryRelations.length} contradictory relation(s)`);
    }
    if (validationReport.cycles.length) {
      errors.push(`${validationReport.cycles.length} hierarchy cycle(s)`);
    }
  }

  return { valid: errors.length === 0, errors, validationReport };
}
