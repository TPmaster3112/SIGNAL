import { UzslPilotReview } from '../components/UzslPilotReview';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { COMPLETE_VOCABULARY, UZSL_CATEGORIES } from '../data/uzslVocabulary';
import {
  exportCollectionTasksAsCsv,
  generateCollectionTaskBatch,
  validateCollectionTaskManifest,
} from '../services/uzslCollectionTaskGenerator';
import {
  prioritizeExpansionCandidates,
  type UzSLPriorityTier,
} from '../services/uzslExpansionEngine';
import { readAndValidateJsonFile } from '../services/uzslJsonIo';
import type { UzSLCollectionTaskBatchManifest } from '../types/uzslCollectionTask';

export function UzSLCollectionTasksPage() {
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<UzSLPriorityTier | 'all'>('all');
  const [batchSize, setBatchSize] = useState(25);
  const [minSamples, setMinSamples] = useState(15);
  const [minParticipants, setMinParticipants] = useState(3);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [importedManifest, setImportedManifest] = useState<UzSLCollectionTaskBatchManifest | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const handleImportManifest = async (file?: File) => {
    if (!file) return;
    const result = await readAndValidateJsonFile<UzSLCollectionTaskBatchManifest>(
      file,
      validateCollectionTaskManifest
    );
    if (result.ok && result.data) {
      setImportedManifest(result.data);
      setImportErrors([]);
    } else {
      setImportedManifest(null);
      setImportErrors(result.errors);
    }
    if (importInputRef.current) importInputRef.current.value = '';
  };

  const prioritization = useMemo(
    () => prioritizeExpansionCandidates(COMPLETE_VOCABULARY),
    []
  );

  const taskBatch = useMemo(
    () =>
      generateCollectionTaskBatch(prioritization.scoredCandidates, {
        batchId: `tasks-${categoryFilter}-${priorityFilter}-${batchSize}`,
        manifestVersion: '3.0.0-planning',
        categoryFilter,
        priorityFilter,
        batchSize,
        minSamplesPerConcept: minSamples,
        minParticipantsPerConcept: minParticipants,
        consentGateConfirmed: false,
      }),
    [prioritization.scoredCandidates, categoryFilter, priorityFilter, batchSize, minSamples, minParticipants]
  );

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-8">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs uppercase tracking-[0.3em] text-green-400">
            SIGNAL / COLLECTION PREPARATION
          </div>
          <Link
            to="/expansion"
            className="rounded-full border border-white/15 px-4 py-1.5 text-xs text-white/75 hover:bg-white/10"
          >
            ← Kengaytirish paneliga qaytish
          </Link>
        </div>
        <h1 className="text-4xl font-semibold text-white md:text-5xl">
          Bo‘sh yig‘ish <span className="text-green-400">topshiriqlari</span>
        </h1>
        <p className="max-w-3xl text-sm text-white/60">
          Bu sahifa UzSL mutaxassisi tekshiruvi va yig‘ish topshiriqlarini (JSON/CSV) tayyorlash uchun.
          Video yozib olinmaydi, biomedik ma’lumot saqlanmaydi va lingvistik tekshiruvsiz
          hech bir topshiriq yig‘ishga tayyor deb belgilanmaydi.
        </p>
      </header>

      <UzslPilotReview />

      <div className="grid gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5 md:grid-cols-5">
        <label className="space-y-1 text-xs text-white/60">
          <span>Kategoriya</span>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-sm text-white"
          >
            <option value="all">Barcha kategoriyalar</option>
            {UZSL_CATEGORIES.filter((c) => c.id !== 'alphabet').map((c) => (
              <option key={c.id} value={c.id}>
                {c.labelUz}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-xs text-white/60">
          <span>Ustuvorlik</span>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as UzSLPriorityTier | 'all')}
            className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-sm text-white"
          >
            <option value="all">Hammasi</option>
            <option value="P1-Critical">P1-Critical</option>
            <option value="P2-High">P2-High</option>
            <option value="P3-Medium">P3-Medium</option>
            <option value="P4-Low">P4-Low</option>
          </select>
        </label>

        <label className="space-y-1 text-xs text-white/60">
          <span>Partiya hajmi</span>
          <select
            value={batchSize}
            onChange={(e) => setBatchSize(Number(e.target.value))}
            className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-sm text-white"
          >
            <option value={15}>15 ta</option>
            <option value={25}>25 ta</option>
            <option value={50}>50 ta</option>
            <option value={100}>100 ta</option>
          </select>
        </label>

        <label className="space-y-1 text-xs text-white/60">
          <span>Min. namuna / klass</span>
          <input
            type="number"
            min={5}
            max={100}
            value={minSamples}
            onChange={(e) => setMinSamples(Math.max(5, Number(e.target.value) || 15))}
            className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-sm text-white"
          />
        </label>

        <label className="space-y-1 text-xs text-white/60">
          <span>Min. ishtirokchi</span>
          <input
            type="number"
            min={3}
            max={50}
            value={minParticipants}
            onChange={(e) => setMinParticipants(Math.max(3, Number(e.target.value) || 3))}
            className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-sm text-white"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-2xl font-semibold text-white">{taskBatch.summary.totalTasks}</div>
          <div className="text-xs text-white/50">Topshiriqlar</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-2xl font-semibold text-white">
            {taskBatch.summary.totalPlannedMinSamples}
          </div>
          <div className="text-xs text-white/50">Rejadagi min. namunalar</div>
        </div>
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
          <div className="text-2xl font-semibold text-amber-300">
            {taskBatch.summary.blockedByLinguisticReview}
          </div>
          <div className="text-xs text-white/55">Lingvistik tekshiruv kutmoqda</div>
        </div>
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
          <div className="text-2xl font-semibold text-amber-300">
            {taskBatch.summary.blockedByConsentGate}
          </div>
          <div className="text-xs text-white/55">Rozilik darvozasi yopiq</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() =>
            downloadFile(
              JSON.stringify(taskBatch, null, 2),
              `signal-${taskBatch.batchId}.json`,
              'application/json'
            )
          }
          className="rounded-xl border border-green-400/50 bg-green-500/15 px-4 py-2 text-sm text-green-300 hover:bg-green-500/25"
        >
          JSON eksport
        </button>
        <button
          type="button"
          onClick={() =>
            downloadFile(
              exportCollectionTasksAsCsv(taskBatch),
              `signal-${taskBatch.batchId}.csv`,
              'text/csv;charset=utf-8'
            )
          }
          className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-sm text-white/85 hover:bg-white/10"
        >
          CSV eksport
        </button>
        <label className="cursor-pointer rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-sm text-white/85 hover:bg-white/10">
          JSON manifestni tekshirish / import
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => handleImportManifest(e.target.files?.[0])}
            className="sr-only"
          />
        </label>
      </div>

      {importErrors.length > 0 && (
        <div role="alert" className="rounded-2xl border border-red-500/35 bg-red-500/10 p-4 text-xs text-red-200 space-y-1">
          <div className="font-semibold">Manifest importi rad etildi:</div>
          {importErrors.map((err) => (
            <div key={err}>• {err}</div>
          ))}
        </div>
      )}

      {importedManifest && (
        <div className="rounded-2xl border border-green-500/35 bg-green-500/10 p-4 text-xs text-green-200 space-y-1">
          <div className="font-semibold">
            Manifest tekshiruvdan o‘tdi: {importedManifest.batchId} (v{importedManifest.manifestVersion})
          </div>
          <div>
            Topshiriqlar: {importedManifest.tasks.length} • Tayyor: {importedManifest.summary.collectionReadyTasks} • Lingvistik blok: {importedManifest.summary.blockedByLinguisticReview}
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-white/10">
        <table className="w-full text-left text-xs text-white/80">
          <thead className="border-b border-white/10 bg-white/[0.04] text-white/55">
            <tr>
              <th className="p-3">Tushuncha</th>
              <th className="p-3">Tarjima</th>
              <th className="p-3">Ustuvorlik</th>
              <th className="p-3">Maqsad (namuna / signer)</th>
              <th className="p-3">Holat</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {taskBatch.tasks.map((task) => (
              <tr key={task.conceptId} className="hover:bg-white/[0.02]">
                <td className="p-3">
                  <div className="font-medium text-white">{task.displayGloss}</div>
                  <div className="text-white/45">{task.latin}</div>
                </td>
                <td className="p-3 text-white/70">{task.translation}</td>
                <td className="p-3">
                  {task.priorityTier} ({task.priorityScore})
                </td>
                <td className="p-3">
                  {task.requiredSampleTarget} (tavsiya {task.recommendedSampleTarget}) /{' '}
                  ≥{task.minParticipantTarget} (tavsiya {task.recommendedParticipantTarget})
                </td>
                <td className="p-3 text-amber-300">
                  {task.isCollectionReady ? 'Tayyor' : 'Bloklangan (tekshiruv + rozilik)'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default UzSLCollectionTasksPage;
