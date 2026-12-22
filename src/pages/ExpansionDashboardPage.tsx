import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  COMPLETE_VOCABULARY,
  UZSL_CATEGORIES,
  computeVocabularyStats,
  getCategoryMeta,
  paginateVocabulary,
  resolveCanonicalCategory,
  toUzbekSearchKey,
} from '../data/uzslVocabulary';
import {
  READINESS_STAGES,
  READINESS_STAGE_META,
  buildBaselineCategoryCounts,
  generateBatchExpansionManifest,
  prioritizeExpansionCandidates,
  runVocabularyQualityCheck,
  type UzSLCandidateScore,
  type UzSLPriorityTier,
} from '../services/uzslExpansionEngine';
import {
  CURATED_SEMANTIC_RELATIONS,
  buildSemanticGraph,
  findOrphanConcepts,
  getHierarchy,
  getNeighbors,
  getSemanticGraphStats,
} from '../services/uzslSemanticGraph';
import { buildLexicalClusters } from '../services/uzslConceptClustering';
import {
  createUndocumentedGestureRecord,
  summarizeGestureDocumentation,
  validateGestureRecord,
} from '../services/uzslGestureRecord';
import { readAndValidateJsonFile } from '../services/uzslJsonIo';
import type { UzSLGestureRecord } from '../types/uzslGestureRecord';
import { exportRecognitionArchitectureSpec } from '../services/uzslRecognitionArchitecture';
import {
  exportCollectionTasksAsCsv,
  generateCollectionTaskBatch,
} from '../services/uzslCollectionTaskGenerator';
import {
  UZSL_SOURCE_INVENTORY,
  buildExpansionRoadmap,
  buildV7ClassCoverageReport,
  exportV7BatchesAsCsv,
  generateV7ExpansionBatches,
} from '../services/uzslExpansionV7';
import { INITIAL_DATASET_REGISTRY } from '../services/uzslDatasetRegistry';
import { INITIAL_MODEL_REGISTRY } from '../services/uzslModelRegistry';

const PAGE_SIZE = 24;

const TIER_BADGE: Record<UzSLPriorityTier, string> = {
  'P1-Critical': 'border-green-400/45 bg-green-500/15 text-green-300',
  'P2-High': 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300',
  'P3-Medium': 'border-amber-400/35 bg-amber-500/15 text-amber-300',
  'P4-Low': 'border-white/15 bg-white/10 text-white/60',
};

type DashboardTab =
  | 'candidates'
  | 'quality'
  | 'manifest'
  | 'roadmap_v7'
  | 'semantic_graph'
  | 'clusters'
  | 'gesture_docs'
  | 'architecture'
  | 'collection_prep';

export function ExpansionDashboardPage() {
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<UzSLPriorityTier | 'all'>('all');
  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState<DashboardTab>('candidates');
  const [selectedCandidate, setSelectedCandidate] = useState<UzSLCandidateScore | null>(null);
  const [batchSize, setBatchSize] = useState(25);
  const [graphConceptQuery, setGraphConceptQuery] = useState('oila');
  const [gestureConceptId, setGestureConceptId] = useState('oila');
  const [importedGestureRecord, setImportedGestureRecord] = useState<UzSLGestureRecord | null>(null);
  const [gestureImportErrors, setGestureImportErrors] = useState<string[]>([]);
  const gestureFileRef = useRef<HTMLInputElement>(null);
  const [selectedV7BatchId, setSelectedV7BatchId] = useState('v7-batch-1-plus50');
  const [v7BatchCategory, setV7BatchCategory] = useState('all');

  const stats = useMemo(() => computeVocabularyStats(COMPLETE_VOCABULARY), []);
  const qualityReport = useMemo(() => runVocabularyQualityCheck(COMPLETE_VOCABULARY), []);

  const nearDuplicateIds = useMemo(
    () => new Set(qualityReport.nearDuplicates.flatMap((group) => group.ids)),
    [qualityReport]
  );

  const prioritization = useMemo(
    () => prioritizeExpansionCandidates(COMPLETE_VOCABULARY, { nearDuplicateIds }),
    [nearDuplicateIds]
  );

  const baselineCategoryCounts = useMemo(() => buildBaselineCategoryCounts(), []);

  const categoryCoverageRows = useMemo(() => {
    const candidateCounts = new Map<string, number>();
    const totalCounts = new Map<string, number>();
    for (const entry of COMPLETE_VOCABULARY) {
      const cat = resolveCanonicalCategory(entry.category);
      totalCounts.set(cat, (totalCounts.get(cat) || 0) + 1);
      if (entry.recognitionStatus === 'expansion_candidate') {
        candidateCounts.set(cat, (candidateCounts.get(cat) || 0) + 1);
      }
    }
    return UZSL_CATEGORIES.filter((c) => c.id !== 'alphabet').map((cat) => ({
      id: cat.id,
      labelUz: cat.labelUz,
      baseline: baselineCategoryCounts.get(cat.id) || 0,
      candidates: candidateCounts.get(cat.id) || 0,
      total: totalCounts.get(cat.id) || 0,
    }));
  }, [baselineCategoryCounts]);

  const filteredCandidates = useMemo(() => {
    const q = toUzbekSearchKey(query);
    return prioritization.scoredCandidates.filter((item) => {
      if (priorityFilter !== 'all' && item.priorityTier !== priorityFilter) return false;
      if (
        categoryFilter !== 'all' &&
        resolveCanonicalCategory(item.entry.category) !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        toUzbekSearchKey(item.entry.uzbek).includes(q) ||
        toUzbekSearchKey(item.entry.latin).includes(q) ||
        toUzbekSearchKey(item.entry.english).includes(q)
      );
    });
  }, [prioritization.scoredCandidates, priorityFilter, categoryFilter, query]);

  const paginated = useMemo(
    () => paginateVocabulary(filteredCandidates, page, PAGE_SIZE),
    [filteredCandidates, page]
  );

  const batchManifest = useMemo(
    () =>
      generateBatchExpansionManifest(prioritization.scoredCandidates, {
        batchId: `batch-${categoryFilter}-${priorityFilter}-${batchSize}`,
        manifestVersion: '2.0.0-candidate-draft',
        batchSize,
        categoryFilter,
        tierFilter: priorityFilter === 'all' ? undefined : priorityFilter,
      }),
    [prioritization.scoredCandidates, categoryFilter, priorityFilter, batchSize]
  );

  const semanticGraph = useMemo(
    () => buildSemanticGraph(COMPLETE_VOCABULARY, CURATED_SEMANTIC_RELATIONS),
    []
  );
  const graphStats = useMemo(() => getSemanticGraphStats(semanticGraph), [semanticGraph]);
  const orphanConcepts = useMemo(() => findOrphanConcepts(semanticGraph), [semanticGraph]);
  const graphNeighbors = useMemo(
    () => getNeighbors(semanticGraph, graphConceptQuery.trim()),
    [semanticGraph, graphConceptQuery]
  );
  const graphHierarchy = useMemo(
    () => getHierarchy(semanticGraph, graphConceptQuery.trim()),
    [semanticGraph, graphConceptQuery]
  );

  const lexicalClusters = useMemo(
    () => buildLexicalClusters(COMPLETE_VOCABULARY, CURATED_SEMANTIC_RELATIONS),
    []
  );

  const gestureDocsSummary = useMemo(() => {
    const records = COMPLETE_VOCABULARY.map((entry) => createUndocumentedGestureRecord(entry));
    return summarizeGestureDocumentation(records, COMPLETE_VOCABULARY.length);
  }, []);

  const knownConceptIds = useMemo(
    () => new Set(COMPLETE_VOCABULARY.map((entry) => entry.id)),
    []
  );

  const v7Roadmap = useMemo(
    () => buildExpansionRoadmap(COMPLETE_VOCABULARY, INITIAL_DATASET_REGISTRY, INITIAL_MODEL_REGISTRY),
    []
  );
  const v7Batches = useMemo(() => generateV7ExpansionBatches(COMPLETE_VOCABULARY), []);
  const v7Coverage = useMemo(
    () => buildV7ClassCoverageReport(v7Batches, INITIAL_DATASET_REGISTRY),
    [v7Batches]
  );
  const activeV7Batch = useMemo(
    () => v7Batches.find((b) => b.batchId === selectedV7BatchId) || v7Batches[0],
    [v7Batches, selectedV7BatchId]
  );
  const filteredV7Concepts = useMemo(
    () =>
      (activeV7Batch?.concepts || []).filter(
        (c) => v7BatchCategory === 'all' || c.category === v7BatchCategory
      ),
    [activeV7Batch, v7BatchCategory]
  );

  useEffect(() => {
    const conceptParam = searchParams.get('concept');
    const tabParam = searchParams.get('tab') as DashboardTab | null;
    if (conceptParam) {
      setGraphConceptQuery(conceptParam);
      setGestureConceptId(conceptParam);
      const match = prioritization.scoredCandidates.find((c) => c.id === conceptParam);
      if (match && !tabParam) setSelectedCandidate(match);
    }
    if (
      tabParam &&
      [
        'candidates',
        'quality',
        'manifest',
        'roadmap_v7',
        'semantic_graph',
        'clusters',
        'gesture_docs',
        'architecture',
        'collection_prep',
      ].includes(tabParam)
    ) {
      setActiveTab(tabParam);
    }
  }, [searchParams, prioritization.scoredCandidates]);

  const activeGestureRecord = useMemo(() => {
    if (importedGestureRecord && importedGestureRecord.conceptId === gestureConceptId) {
      return importedGestureRecord;
    }
    const entry =
      COMPLETE_VOCABULARY.find((e) => e.id === gestureConceptId) || COMPLETE_VOCABULARY[0];
    return createUndocumentedGestureRecord(entry);
  }, [importedGestureRecord, gestureConceptId]);

  const handleImportGestureRecord = async (file?: File) => {
    if (!file) return;
    const res = await readAndValidateJsonFile<UzSLGestureRecord>(file, (parsed) =>
      validateGestureRecord(parsed, knownConceptIds)
    );
    if (res.ok && res.data) {
      setImportedGestureRecord(res.data);
      setGestureConceptId(res.data.conceptId);
      setGestureImportErrors([]);
    } else {
      setGestureImportErrors(res.errors);
    }
    if (gestureFileRef.current) gestureFileRef.current.value = '';
  };

  const architectureSpec = useMemo(() => exportRecognitionArchitectureSpec(), []);

  const collectionTaskBatch = useMemo(
    () =>
      generateCollectionTaskBatch(prioritization.scoredCandidates, {
        batchId: `prep-${categoryFilter}-${priorityFilter}-${batchSize}`,
        manifestVersion: '3.0.0-planning',
        categoryFilter,
        priorityFilter,
        batchSize,
        consentGateConfirmed: false,
      }),
    [prioritization.scoredCandidates, categoryFilter, priorityFilter, batchSize]
  );

  const downloadBatchManifest = () => {
    const blob = new Blob([JSON.stringify(batchManifest, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `signal-uzsl-${batchManifest.batchId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-8">
      <header className="space-y-3">
        <div className="text-xs uppercase tracking-[0.3em] text-green-400">
          SIGNAL / EXPANSION ENGINE V2
        </div>
        <h1 className="text-4xl font-semibold text-white md:text-6xl">
          UzSL <span className="text-green-400">Kengaytirish</span>
        </h1>
        <p className="max-w-3xl text-white/60">
          50 ta asosiy klassni buzmasdan UzSL lug‘atini tizimli kengaytirish,
          nomzodlarni ustuvorlashtirish, sifat nazorati va versiyalangan manifest
          tayyorlash boshqaruv paneli.
        </p>
        <Link to="/collection-tasks" className="inline-block text-green-300 underline">Первый набор для проверки носителем UzSL →</Link>
      </header>

      {/* Top Metrics */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="text-2xl md:text-3xl font-semibold text-white">
            {stats.total.toLocaleString('uz-UZ')}
          </div>
          <div className="mt-1 text-xs text-white/50">Jami lug‘at</div>
        </div>
        <div className="rounded-2xl border border-green-500/25 bg-green-500/[0.07] p-4">
          <div className="text-2xl md:text-3xl font-semibold text-green-300">
            {stats.trained}
          </div>
          <div className="mt-1 text-xs text-white/55">Himoyalangan model klasslari</div>
        </div>
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
          <div className="text-2xl md:text-3xl font-semibold text-amber-300">
            {stats.expansionCandidate}
          </div>
          <div className="mt-1 text-xs text-white/55">Kengaytirish nomzodlari</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="text-2xl md:text-3xl font-semibold text-white">
            {stats.dictionary}
          </div>
          <div className="mt-1 text-xs text-white/50">Faqat lug‘at yozuvlari</div>
        </div>
      </div>

      {/* Priority, Metadata, Linguistic Review & Dataset Readiness */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
          <div className="text-xs uppercase tracking-[0.2em] text-green-400">
            Ustuvorlik taqsimoti
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {(Object.keys(prioritization.priorityDistribution) as UzSLPriorityTier[]).map((tier) => (
              <div
                key={tier}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2"
              >
                <span className="text-white/75">{tier}</span>
                <span className="font-semibold text-white">
                  {prioritization.priorityDistribution[tier]}
                </span>
              </div>
            ))}
          </div>
          <div className="text-xs text-white/45">
            O‘rtacha ball: {prioritization.meanScore} / 100
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
          <div className="text-xs uppercase tracking-[0.2em] text-green-400">
            Metadata va lingvistik holat
          </div>
          <div className="space-y-2 text-sm text-white/80">
            <div className="flex justify-between">
              <span className="text-white/55">Metadata to‘liqligi</span>
              <span>{Math.round(prioritization.metadataCompletenessRate * 100)}%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/55">Lingvistik tekshirilgan (yangi)</span>
              <span className="text-amber-300">0 / {stats.expansionCandidate}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/55">Sifat tekshiruvi eslatmalari</span>
              <span>{qualityReport.totalIssues}</span>
            </div>
          </div>
          <div className="text-xs text-white/45">
            Hech bir nomzod ekspert tekshiruvisiz tasdiqlanmaydi.
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
          <div className="text-xs uppercase tracking-[0.2em] text-green-400">
            Dataset tayyorligi
          </div>
          <div className="space-y-2 text-sm text-white/80">
            <div className="flex justify-between">
              <span className="text-white/55">Dataset-tayyor nomzodlar</span>
              <span>{stats.dataReady}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/55">Minimal ishtirokchi talabi</span>
              <span>≥ 3 (tavsiya: 10)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/55">Minimal namuna / klass</span>
              <span>≥ 15 segment</span>
            </div>
          </div>
          <div className="text-xs text-white/45">
            Kontrakt: 1662 raw → 32×708 (baseline o‘zgarmas).
          </div>
        </div>
      </div>

      {/* Overall Expansion Readiness (6 separate dimensions, never combined) */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
        <div className="text-xs uppercase tracking-[0.2em] text-green-400">
          Umumiy kengaytirish tayyorligi (6 ta mustaqil ko‘rsatkich)
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <div className="rounded-xl border border-white/10 bg-black/30 p-3">
            <div className="text-lg font-semibold text-white">{stats.total}</div>
            <div className="text-[11px] text-white/50">1. Leksik baza</div>
          </div>
          <div className="rounded-xl border border-amber-500/20 bg-black/30 p-3">
            <div className="text-lg font-semibold text-amber-300">0 / {stats.expansionCandidate}</div>
            <div className="text-[11px] text-white/50">2. Lingvistik tekshiruv</div>
          </div>
          <div className="rounded-xl border border-amber-500/20 bg-black/30 p-3">
            <div className="text-lg font-semibold text-amber-300">
              {gestureDocsSummary.documentedCount} / {gestureDocsSummary.totalConcepts}
            </div>
            <div className="text-[11px] text-white/50">3. Imo-ishora hujjati</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/30 p-3">
            <div className="text-lg font-semibold text-white">
              {collectionTaskBatch.summary.totalTasks} reja
            </div>
            <div className="text-[11px] text-white/50">4. Yig‘ish tayyorligi</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/30 p-3">
            <div className="text-lg font-semibold text-white">{stats.dataReady} / {stats.expansionCandidate}</div>
            <div className="text-[11px] text-white/50">5. Dataset tayyorligi</div>
          </div>
          <div className="rounded-xl border border-green-500/25 bg-black/30 p-3">
            <div className="text-lg font-semibold text-green-300">50 bazaviy</div>
            <div className="text-[11px] text-white/50">6. Model baholash</div>
          </div>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {[
          { id: 'candidates', label: `Nomzodlar (${prioritization.scoredCandidates.length})` },
          { id: 'quality', label: `Sifat hisoboti (${qualityReport.totalIssues})` },
          { id: 'manifest', label: 'Batch manifestlar' },
          { id: 'roadmap_v7', label: 'Yo‘l xaritasi V7' },
          { id: 'semantic_graph', label: `Semantik graf (${graphStats.totalRelations})` },
          { id: 'clusters', label: `Leksik klasterlar (${lexicalClusters.clusterCount})` },
          { id: 'gesture_docs', label: 'Imo-ishora hujjatlari' },
          { id: 'architecture', label: 'Tanish arxitekturasi' },
          { id: 'collection_prep', label: 'Yig‘ish tayyorligi' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as DashboardTab)}
            className={`rounded-full border px-4 py-2 text-sm transition ${
              activeTab === tab.id
                ? 'border-green-400/50 bg-green-500/15 text-green-300'
                : 'border-white/10 text-white/60 hover:bg-white/10'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'candidates' && (
        <div className="space-y-5">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Nomzod qidirish: кирилл, lotin yoki inglizcha..."
            className="w-full rounded-2xl border border-white/10 bg-white/[0.05] px-5 py-3.5 text-white placeholder:text-white/35 outline-none focus:border-green-400/60"
          />

          <div className="flex flex-wrap gap-2">
            {(['all', 'P1-Critical', 'P2-High', 'P3-Medium', 'P4-Low'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  setPriorityFilter(tier);
                  setPage(1);
                }}
                className={`rounded-full border px-3.5 py-1.5 text-xs transition ${
                  priorityFilter === tier
                    ? 'border-green-400/50 bg-green-500/15 text-green-300'
                    : 'border-white/10 text-white/60 hover:bg-white/10'
                }`}
              >
                {tier === 'all' ? 'Barcha ustuvorliklar' : tier}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all');
                setPage(1);
              }}
              className={`rounded-xl border px-3 py-1.5 text-xs transition ${
                categoryFilter === 'all'
                  ? 'border-green-400/50 bg-green-500/15 text-green-300'
                  : 'border-white/10 text-white/55 hover:bg-white/10'
              }`}
            >
              Barcha kategoriyalar
            </button>
            {categoryCoverageRows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => {
                  setCategoryFilter(row.id);
                  setPage(1);
                }}
                className={`rounded-xl border px-3 py-1.5 text-xs transition ${
                  categoryFilter === row.id
                    ? 'border-green-400/50 bg-green-500/15 text-green-300'
                    : 'border-white/10 text-white/55 hover:bg-white/10'
                }`}
              >
                {row.labelUz} ({row.candidates} / base:{row.baseline})
              </button>
            ))}
          </div>

          <div className="grid gap-2.5 md:grid-cols-2">
            {paginated.items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedCandidate(item)}
                className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 text-left transition hover:border-green-400/35 hover:bg-white/[0.04]"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-white">{item.entry.uzbek}</span>
                    <span className="text-sm text-white/55">{item.entry.latin}</span>
                  </div>
                  <div className="text-xs text-white/45">{item.entry.english}</div>
                  <div className="text-[11px] text-white/40">
                    {getCategoryMeta(item.entry.category)?.labelUz} •{' '}
                    {READINESS_STAGE_META[item.readinessStatus].label}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
                      TIER_BADGE[item.priorityTier]
                    }`}
                  >
                    {item.priorityTier}
                  </span>
                  <span className="text-xs font-semibold text-white/75">
                    {item.priorityScore} ball
                  </span>
                </div>
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={paginated.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white disabled:opacity-30"
            >
              ← Oldingi
            </button>
            <span className="text-sm text-white/50">
              {paginated.page} / {paginated.totalPages} ({paginated.totalItems} nomzod)
            </span>
            <button
              type="button"
              disabled={paginated.page >= paginated.totalPages}
              onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
              className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white disabled:opacity-30"
            >
              Keyingi →
            </button>
          </div>
        </div>
      )}

      {activeTab === 'quality' && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            {[
              { label: 'Takroriy IDlar', value: qualityReport.duplicateIds.length },
              { label: 'Takroriy tushunchalar', value: qualityReport.duplicateNormalizedConcepts.length },
              { label: 'Lotin/Kirill nomuvofiqligi', value: qualityReport.latinCyrillicInconsistencies.length },
              { label: 'Inglizcha tarjimasiz', value: qualityReport.missingEnglishTranslations.length },
              { label: 'Ta’rifsiz yozuvlar', value: qualityReport.emptyDefinitions.length },
              { label: 'Noto‘g‘ri kategoriya', value: qualityReport.invalidCategories.length },
              { label: 'Status nomuvofiqligi', value: qualityReport.inconsistentRecognitionStatuses.length },
              { label: 'Yaqin dublikatlar', value: qualityReport.nearDuplicates.length },
              { label: 'Sinonim nomzodlari', value: qualityReport.synonymCandidates.length },
            ].map((metric) => (
              <div
                key={metric.label}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-4"
              >
                <div className="text-2xl font-semibold text-white">{metric.value}</div>
                <div className="mt-1 text-xs text-white/50">{metric.label}</div>
              </div>
            ))}
          </div>

          {qualityReport.synonymCandidates.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 space-y-2">
              <div className="text-sm font-medium text-white">
                Sinonim / yaqin ma’no guruhlari (avtomatik birlashtirilmaydi)
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {qualityReport.synonymCandidates.slice(0, 12).map((group) => (
                  <div
                    key={`${group.category}-${group.englishKey}`}
                    className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/70"
                  >
                    <span className="text-green-300">{group.englishKey}</span> ({group.category}):{' '}
                    {group.ids.join(', ')}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'manifest' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <div className="space-y-1">
              <div className="text-sm font-medium text-white">
                Versiyalangan Batch Manifest (50 ta bazaviy klass + {batchSize} ta nomzod)
              </div>
              <div className="text-xs text-white/50">
                Ishlab chiqarish inferensiyasidan ajratilgan. Yangi nomzodlar `eligibleForTraining: false` bilan eksport qilinadi.
              </div>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={batchSize}
                onChange={(e) => setBatchSize(Number(e.target.value))}
                aria-label="Batch hajmi"
                className="rounded-xl border border-white/15 bg-black px-3 py-2 text-sm text-white"
              >
                <option value={25}>+25 nomzod</option>
                <option value={50}>+50 nomzod</option>
                <option value={100}>+100 nomzod</option>
              </select>
              <button
                type="button"
                onClick={downloadBatchManifest}
                className="rounded-xl border border-green-400/50 bg-green-500/15 px-4 py-2 text-sm text-green-300 hover:bg-green-500/25"
              >
                Manifestni yuklab olish (JSON)
              </button>
            </div>
          </div>

          <pre className="max-h-96 overflow-auto rounded-2xl border border-white/10 bg-black/60 p-4 text-xs text-white/75">
            {JSON.stringify(
              {
                ...batchManifest,
                classes: [
                  ...batchManifest.classes.slice(0, 3),
                  { note: `... ${batchManifest.classes.length - 6} middle classes omitted in preview ...` },
                  ...batchManifest.classes.slice(-3),
                ],
              },
              null,
              2
            )}
          </pre>
        </div>
      )}

      {activeTab === 'roadmap_v7' && (
        <div className="space-y-6 text-xs">
          <div className="rounded-2xl border border-green-500/25 bg-green-500/[0.06] p-4 text-green-200">
            <strong>Haqiqiy tanish sig‘imi: 50 ta bazaviy klass.</strong> Quyidagi 100 → 2,000 bosqichlar
            rejalashtirish maqsadlari bo‘lib, tasdiqlangan UzSL yozuvlarisiz o‘qitilgan klass deb hisoblanmaydi.
          </div>

          {/* Visual Milestone Progression 50 -> 2000 */}
          <div className="grid gap-3 md:grid-cols-3">
            {v7Roadmap.map((m) => {
              const trainedPct = Math.min(
                100,
                Math.round((m.classesActuallyTrainedAndEvaluated / m.targetClasses) * 100)
              );
              return (
                <div key={m.targetClasses} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">{m.label}</span>
                    <span className="text-green-300">{trainedPct}% o‘qitilgan</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-green-400"
                      style={{ width: `${trainedPct}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-white/65 pt-1">
                    <div>Bazaviy: {m.existingProductionClasses}</div>
                    <div>Nomzodlar: {m.uniqueCandidateConcepts}</div>
                    <div>Lug‘at-only: {m.dictionaryOnlyConcepts}</div>
                    <div>Zaxira sig‘im: {m.reservedFutureCapacity}</div>
                    <div>Manbali: {m.sourceBackedSignConcepts}</div>
                    <div>Dataset-tayyor: {m.dataReadyClasses}</div>
                    <div>Treningga tayyor: {m.classesEligibleForTraining}</div>
                    <div className="text-amber-300">Yetishmaydi: {m.missingClassesToMilestone}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* V7 Expansion Batches (+50, +150, +250, +500) */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-white">
                  Kengaytirish partiyalari (+50, +150, +250, +500)
                </div>
                <div className="text-white/50">
                  Jami qamrov: {v7Coverage.totalTrackedClasses} ta tushuncha • Dataset-tayyor: {v7Coverage.suitableSamplesCount} • Treningga tayyor: {v7Coverage.eligibleForTrainingCount}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob(
                      [JSON.stringify({ roadmap: v7Roadmap, batches: v7Batches, coverage: v7Coverage }, null, 2)],
                      { type: 'application/json' }
                    );
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'signal-v7-expansion-roadmap.json';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="rounded-xl border border-green-400/45 bg-green-500/15 px-3 py-1.5 text-green-300 hover:bg-green-500/25"
                >
                  JSON eksport
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const csv = exportV7BatchesAsCsv(v7Batches);
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'signal-v7-expansion-batches.csv';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-white/85 hover:bg-white/10"
                >
                  CSV eksport
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {v7Batches.map((b) => (
                <button
                  key={b.batchId}
                  type="button"
                  onClick={() => setSelectedV7BatchId(b.batchId)}
                  className={`rounded-xl border px-3 py-1.5 transition ${
                    selectedV7BatchId === b.batchId
                      ? 'border-green-400/50 bg-green-500/15 text-green-300'
                      : 'border-white/10 text-white/60 hover:bg-white/10'
                  }`}
                >
                  {b.batchName} ({b.expansionCandidateCount} nomzod + {b.dictionaryConceptCount} lug‘at)
                </button>
              ))}
              <select
                value={v7BatchCategory}
                onChange={(e) => setV7BatchCategory(e.target.value)}
                aria-label="V7 partiya kategoriyasi"
                className="rounded-xl border border-white/15 bg-black px-3 py-1.5 text-white"
              >
                <option value="all">Barcha kategoriyalar</option>
                {UZSL_CATEGORIES.filter((c) => c.id !== 'alphabet').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.labelUz}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-2 md:grid-cols-3">
              {filteredV7Concepts.slice(0, 18).map((c) => (
                <div key={c.conceptId} className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-1">
                  <div className="font-medium text-white">
                    {c.uzbek} ({c.latin})
                  </div>
                  <div className="text-white/55">{c.english} • {c.category}</div>
                  <div className="text-amber-300">{c.evidenceStatus} • {c.priorityScore} ball</div>
                </div>
              ))}
            </div>
          </div>

          {/* Verified UzSL Data Source Inventory */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
            <div className="text-sm font-semibold text-white">
              Tekshirilgan UzSL ma’lumot manbalari reyestri
            </div>
            <div className="grid gap-2.5 md:grid-cols-2">
              {UZSL_SOURCE_INVENTORY.map((src) => (
                <div key={src.sourceId} className="rounded-xl border border-white/10 p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{src.name}</span>
                    <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-amber-300">
                      {src.authorizationStatus}
                    </span>
                  </div>
                  <div className="text-white/60">{src.languageCovered} • Litsenziya: {src.license}</div>
                  <div className="text-white/45">{src.notes}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'semantic_graph' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold text-white">{graphStats.totalConcepts}</div>
              <div className="text-xs text-white/50">Jami tushunchalar</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold text-white">{graphStats.totalRelations}</div>
              <div className="text-xs text-white/50">Bog‘lanishlar</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold text-white">{orphanConcepts.length}</div>
              <div className="text-xs text-white/50">Yolg‘iz tushunchalar</div>
            </div>
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
              <div className="text-2xl font-semibold text-amber-300">{graphStats.unreviewedCount}</div>
              <div className="text-xs text-white/55">Tekshirilmagan aloqalar</div>
            </div>
            <div className="rounded-xl border border-green-500/25 bg-green-500/[0.06] p-4">
              <div className="text-2xl font-semibold text-green-300">
                {semanticGraph.validation.isValid ? '0 xato' : 'Xato bor'}
              </div>
              <div className="text-xs text-white/55">Graf yaxlitligi</div>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
            <div className="text-xs uppercase tracking-[0.2em] text-green-400">
              Tushuncha aloqalari tadqiqotchisi (ID bo‘yicha)
            </div>
            <input
              type="text"
              value={graphConceptQuery}
              onChange={(e) => setGraphConceptQuery(e.target.value)}
              placeholder="Masalan: oila, taom, rang, shifokor, kichik..."
              className="w-full rounded-xl border border-white/15 bg-black/60 px-4 py-2.5 text-sm text-white outline-none focus:border-green-400/60"
            />
            <div className="grid gap-3 md:grid-cols-2 text-xs">
              <div className="rounded-xl border border-white/10 p-3">
                <div className="font-medium text-white/85 mb-1">Ierarxiya (Broader / Narrower)</div>
                <div className="text-white/60">Yuqori (broader): {graphHierarchy.broader.join(', ') || 'Yo‘q'}</div>
                <div className="text-white/60 mt-1">Quyi (narrower): {graphHierarchy.narrower.join(', ') || 'Yo‘q'}</div>
              </div>
              <div className="rounded-xl border border-white/10 p-3">
                <div className="font-medium text-white/85 mb-1">Qo‘shni aloqalar ({graphNeighbors.length})</div>
                {graphNeighbors.slice(0, 6).map((n) => (
                  <div key={n.relation.id} className="text-white/65">
                    • {n.neighborId} [{n.relation.type}] ({n.relation.reviewStatus})
                  </div>
                ))}
                {graphNeighbors.length === 0 && (
                  <div className="text-white/45">
                    Bu tushuncha uchun tasdiqlangan yoki leksik aloqalar mavjud emas.
                    Aloqalar faqat dalil asosida qo‘shiladi.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'clusters' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            Muhim ogohlantirish: {lexicalClusters.disclaimer}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold text-white">{lexicalClusters.clusterCount}</div>
              <div className="text-xs text-white/50">Jami leksik klasterlar</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold text-white">{lexicalClusters.nearDuplicateWarnings.length}</div>
              <div className="text-xs text-white/50">Yaqin dublikat ogohlantirishlari</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold text-white">{lexicalClusters.synonymCandidateClusters.length}</div>
              <div className="text-xs text-white/50">Sinonim nomzod guruhlari</div>
            </div>
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
              <div className="text-2xl font-semibold text-amber-300">{lexicalClusters.linguisticReviewQueue.length}</div>
              <div className="text-xs text-white/55">Lingvistik tekshiruv navbati</div>
            </div>
          </div>
          <div className="grid gap-2.5 md:grid-cols-2">
            {lexicalClusters.clusters.slice(0, 14).map((cluster) => (
              <div key={cluster.clusterId} className="rounded-xl border border-white/10 bg-white/[0.025] p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white">{cluster.label}</span>
                  <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-green-300">
                    {cluster.basis}
                  </span>
                </div>
                <div className="text-white/60">Tushunchalar: {cluster.conceptIds.join(', ')}</div>
                <div className="text-white/40">{cluster.evidence}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'gesture_docs' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs text-white/70">
            Hujjatlashtirilmagan tushunchalar uchun imo-ishora shakli, harakati yoki joylashuvi o‘ylab topilmaydi.
            Barcha maydonlar faqat UzSL mutaxassisi tekshiruvidan keyin to‘ldiriladi.
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-xl border border-green-500/25 bg-green-500/[0.06] p-4">
              <div className="text-2xl font-semibold text-green-300">{gestureDocsSummary.documentedCount}</div>
              <div className="text-xs text-white/55">Tekshirilgan hujjatlar</div>
            </div>
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
              <div className="text-2xl font-semibold text-amber-300">{gestureDocsSummary.awaitingReviewCount}</div>
              <div className="text-xs text-white/55">Ekspert tekshiruvi kutilmoqda</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold text-white">{gestureDocsSummary.conflictingEvidenceCount}</div>
              <div className="text-xs text-white/50">Ziddiyatli dalillar</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold text-white">{gestureDocsSummary.notDocumentedCount}</div>
              <div className="text-xs text-white/50">Hujjatlashtirilmagan</div>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs uppercase tracking-[0.2em] text-green-400">
                Imo-ishora metadata yozuvini tekshirish
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(activeGestureRecord, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `gesture-record-${activeGestureRecord.conceptId}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white/85 hover:bg-white/10"
                >
                  JSON eksport
                </button>
                <label className="cursor-pointer rounded-xl border border-green-400/45 bg-green-500/15 px-3 py-1.5 text-xs text-green-300 hover:bg-green-500/25">
                  JSON yozuvni tekshirish
                  <input
                    ref={gestureFileRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => handleImportGestureRecord(e.target.files?.[0])}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <input
              type="text"
              value={gestureConceptId}
              onChange={(e) => setGestureConceptId(e.target.value)}
              placeholder="Tushuncha ID (masalan: oila, shifokor, bahor)..."
              aria-label="Imo-ishora metadata uchun tushuncha ID"
              className="w-full rounded-xl border border-white/15 bg-black/60 px-4 py-2 text-sm text-white outline-none focus:border-green-400/60"
            />

            {gestureImportErrors.length > 0 && (
              <div role="alert" className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
                {gestureImportErrors.map((err) => (
                  <div key={err}>• {err}</div>
                ))}
              </div>
            )}

            <div className="grid gap-2 md:grid-cols-3 text-xs">
              <div className="rounded-xl border border-white/10 p-3">
                <div className="text-white/45">Holat</div>
                <div className="mt-1 font-medium text-amber-300">{activeGestureRecord.reviewStatus}</div>
              </div>
              <div className="rounded-xl border border-white/10 p-3">
                <div className="text-white/45">Qo‘l shakli / Harakat / Joylashuv</div>
                <div className="mt-1 text-white/75">
                  {activeGestureRecord.annotations?.handshape || 'Hujjatlashtirilmagan'} /{' '}
                  {activeGestureRecord.annotations?.movement || 'Hujjatlashtirilmagan'} /{' '}
                  {activeGestureRecord.annotations?.signingLocation || 'Hujjatlashtirilmagan'}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 p-3">
                <div className="text-white/45">Biometrik / Video saqlash</div>
                <div className="mt-1 text-green-300">
                  Taqiqlangan (rawVideoStored: {String(activeGestureRecord.provenance.rawVideoStored)})
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'architecture' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-green-500/25 bg-green-500/[0.06] p-5 text-xs space-y-1">
            <div className="font-semibold text-green-300">
              Himoyalangan ishlab chiqarish bazasi: {architectureSpec.productionBaseline.modelVersion} ({architectureSpec.productionBaseline.classCount} klass)
            </div>
            <div className="text-white/70">
              Kirish: {architectureSpec.productionBaseline.sequenceFrames} kadr × {architectureSpec.productionBaseline.featureChannels} xususiyat ({architectureSpec.productionBaseline.rawLandmarkValues} xom nuqta) • SHA-256: {architectureSpec.productionBaseline.checkpointSha256}
            </div>
            <div className="text-white/50">
              To‘liq texnik qaror hujjati: docs/EXPANSION_V3_RECOGNITION_ARCHITECTURE.md (ishlab chiqarish inferensiyasi o‘zgartirilmagan).
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {architectureSpec.options.map((opt) => (
              <div key={opt.id} className="rounded-xl border border-white/10 bg-white/[0.025] p-4 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">{opt.name}</span>
                  <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-white/70">
                    CPU: {opt.cpuSuitability}
                  </span>
                </div>
                <div className="text-white/60">Model oilasi: {opt.modelFamily}</div>
                <div className="text-white/55">Xotira: {opt.memoryFootprint} • Moslik: {opt.compatibility32x708}</div>
                <div className="text-green-300/85">+ {opt.advantages[0]}</div>
                <div className="text-amber-300/85">- {opt.disadvantages[0]}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'collection_prep' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <div className="space-y-1 text-xs">
              <div className="text-sm font-medium text-white">
                Bo‘sh yig‘ish topshiriqlari ({collectionTaskBatch.summary.totalTasks} ta nomzod)
              </div>
              <div className="text-white/55">
                Maqsad: har bir klass uchun ≥{collectionTaskBatch.planningTargets.minParticipantsPerConcept} ishtirokchi (tavsiya {collectionTaskBatch.planningTargets.recommendedParticipantsPerConcept}) va ≥{collectionTaskBatch.planningTargets.minSamplesPerConcept} namuna.
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                to="/collection-tasks"
                className="rounded-xl border border-green-400/50 bg-green-500/15 px-4 py-2 text-xs text-green-300 hover:bg-green-500/25"
              >
                To‘liq topshiriqlar sahifasini ochish ↗
              </Link>
              <button
                type="button"
                onClick={() => {
                  const csv = exportCollectionTasksAsCsv(collectionTaskBatch);
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `signal-${collectionTaskBatch.batchId}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs text-white/85 hover:bg-white/10"
              >
                CSV yuklab olish
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedCandidate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedCandidate(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/15 bg-[#0c120e] p-6 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-[0.2em] text-green-400">
                  {selectedCandidate.priorityTier} • {selectedCandidate.priorityScore} / 100
                </div>
                <h2 className="mt-1 text-2xl font-semibold">
                  {selectedCandidate.entry.uzbek} ({selectedCandidate.entry.latin})
                </h2>
                <div className="text-sm text-white/65">{selectedCandidate.entry.english}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCandidate(null)}
                className="rounded-lg border border-white/15 px-3 py-1 text-sm text-white/70 hover:bg-white/10"
              >
                Yopish
              </button>
            </div>

            <div className="mt-5 space-y-2">
              <div className="text-xs uppercase tracking-[0.15em] text-white/45">
                Ball omillari
              </div>
              {selectedCandidate.factors.map((factor) => (
                <div
                  key={factor.name}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-medium text-white/90">{factor.name}</div>
                    <div className="text-white/45">{factor.reason}</div>
                  </div>
                  <div className="shrink-0 font-semibold text-green-300">
                    {factor.score} / {factor.maxScore}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 space-y-2">
              <div className="text-xs uppercase tracking-[0.15em] text-white/45">
                Tayyorlik bosqichlari (ketma-ket)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {READINESS_STAGES.map((stage) => (
                  <span
                    key={stage}
                    className={`rounded-full border px-2.5 py-1 text-[11px] ${
                      stage === selectedCandidate.readinessStatus
                        ? 'border-green-400/50 bg-green-500/20 text-green-300'
                        : 'border-white/10 text-white/40'
                    }`}
                  >
                    {READINESS_STAGE_META[stage].label}
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-5 space-y-2 text-xs">
              <div className="uppercase tracking-[0.15em] text-white/45">
                Tekshiruv talablari
              </div>
              <ul className="list-disc space-y-1 pl-5 text-white/75">
                {selectedCandidate.reviewRequirements.map((req) => (
                  <li key={req}>{req}</li>
                ))}
              </ul>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-2 text-xs">
              <div className="rounded-xl border border-white/10 p-3 space-y-1">
                <div className="font-medium text-white/85">Semantik graf aloqalari</div>
                {getNeighbors(semanticGraph, selectedCandidate.id).slice(0, 4).map((n) => (
                  <div key={n.relation.id} className="text-white/65">
                    • {n.neighborId} [{n.relation.type}]
                  </div>
                ))}
                {getNeighbors(semanticGraph, selectedCandidate.id).length === 0 && (
                  <div className="text-white/45">Aloqa hujjatlashtirilmagan.</div>
                )}
              </div>
              <div className="rounded-xl border border-white/10 p-3 space-y-1">
                <div className="font-medium text-white/85">Leksik klasterlar (faqat matn)</div>
                {lexicalClusters.clusters
                  .filter((c) => c.conceptIds.includes(selectedCandidate.id))
                  .slice(0, 3)
                  .map((c) => (
                    <div key={c.clusterId} className="text-white/65">
                      • {c.label} [{c.basis}]
                    </div>
                  ))}
                {lexicalClusters.clusters.filter((c) => c.conceptIds.includes(selectedCandidate.id))
                  .length === 0 && <div className="text-white/45">Klaster topilmadi.</div>}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={() => {
                  setGraphConceptQuery(selectedCandidate.id);
                  setActiveTab('semantic_graph');
                  setSelectedCandidate(null);
                }}
                className="rounded-xl border border-green-400/45 bg-green-500/15 px-3 py-1.5 text-xs text-green-300 hover:bg-green-500/25"
              >
                Semantik grafda ko‘rish
              </button>
              <button
                type="button"
                onClick={() => {
                  setGestureConceptId(selectedCandidate.id);
                  setActiveTab('gesture_docs');
                  setSelectedCandidate(null);
                }}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white/85 hover:bg-white/10"
              >
                Imo-ishora hujjatini ko‘rish
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default ExpansionDashboardPage;
