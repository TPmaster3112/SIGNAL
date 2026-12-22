import { ResearchReportPanel } from '../components/ResearchReportPanel';
import { UzslCoveragePanel } from '../components/UzslCoveragePanel';
import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';
import {
  INITIAL_DATASET_REGISTRY,
  compareDatasetVersions,
  exportDatasetRegistry,
  validateDatasetRegistryEntry,
} from '../services/uzslDatasetRegistry';
import { TRAINING_PRESETS, validateTrainingConfig } from '../services/uzslTrainingConfig';
import { createTrainingJob } from '../services/uzslTrainingJob';
import { INITIAL_MODEL_REGISTRY } from '../services/uzslModelRegistry';
import { evaluatePromotionEligibility } from '../services/uzslModelPromotion';
import {
  estimateTrainingResources,
  runTrainingPipeline,
} from '../services/uzslTrainingPipeline';
import {
  compareExperimentReproducibility,
  finalizeExperimentRecord,
} from '../services/uzslExperimentRegistry';
import {
  DEFAULT_SCALING_COUNTS,
  SCALABLE_ARCHITECTURE_SPECS,
  compareScalableArchitectures,
  createDefaultOpenSetConfig,
  simulateArchitectureScaling,
} from '../services/uzslScalableArchitecture';
import {
  buildScalableClassManifest,
  partitionVocabulary,
  validateScalableClassManifest,
} from '../services/uzslScalableClassManifest';
import type { UzSLTrainingJob } from '../types/uzslTrainingJob';
import type {
  UzSLExecutionMode,
  UzSLExperimentRecord,
} from '../types/uzslTrainingPipelineV5';
import type {
  UzSLScalableArchitectureFamily,
  UzSLVocabularyPartitionStrategy,
} from '../types/uzslScalableArchitectureV6';

type LabTab =
  | 'datasets'
  | 'configs'
  | 'jobs'
  | 'pipeline'
  | 'scalable_v6'
  | 'models'
  | 'evaluation'
  | 'promotion';

export function UzSLModelLabPage() {
  const [activeTab, setActiveTab] = useState<LabTab>('datasets');
  const [selectedConfigId, setSelectedConfigId] = useState(TRAINING_PRESETS[0].configId);
  const [jobs, setJobs] = useState<UzSLTrainingJob[]>([]);
  const [approverId, setApproverId] = useState('');
  const [executionMode, setExecutionMode] = useState<UzSLExecutionMode>('dry_run');
  const [experiments, setExperiments] = useState<UzSLExperimentRecord[]>([]);
  const [v6Family, setV6Family] = useState<UzSLScalableArchitectureFamily>('hybrid_hierarchical_embedding');
  const [v6PartitionStrategy, setV6PartitionStrategy] =
    useState<UzSLVocabularyPartitionStrategy>('category');

  const datasets = INITIAL_DATASET_REGISTRY;
  const models = INITIAL_MODEL_REGISTRY;

  const selectedConfig = useMemo(
    () => TRAINING_PRESETS.find((c) => c.configId === selectedConfigId) || TRAINING_PRESETS[0],
    [selectedConfigId]
  );

  const configErrors = useMemo(() => validateTrainingConfig(selectedConfig), [selectedConfig]);

  const datasetComparison = useMemo(() => {
    if (datasets.length < 2) return null;
    return compareDatasetVersions(datasets[0], datasets[1]);
  }, [datasets]);

  const promotionCheck = useMemo(
    () =>
      evaluatePromotionEligibility(models[0], datasets[0], {
        approverId,
      }),
    [models, datasets, approverId]
  );

  const resourceEstimate = useMemo(
    () => estimateTrainingResources(datasets[0], selectedConfig),
    [datasets, selectedConfig]
  );

  const pipelinePreview = useMemo(
    () =>
      runTrainingPipeline({
        experimentId: `exp-${selectedConfig.configId}-${experiments.length + 1}`,
        dataset: datasets[0],
        config: selectedConfig,
        executionMode,
        workerAvailable: false,
      }),
    [datasets, selectedConfig, executionMode, experiments.length]
  );

  const reproDiff = useMemo(() => {
    if (experiments.length < 2) return null;
    return compareExperimentReproducibility(experiments[0], experiments[1]);
  }, [experiments]);

  const handleRecordExperiment = () => {
    const finalized = finalizeExperimentRecord(pipelinePreview.experiment);
    if (finalized.ok) {
      setExperiments((prev) => [finalized.record, ...prev]);
    }
  };

  const scalableManifest = useMemo(() => buildScalableClassManifest([]), []);
  const scalableManifestErrors = useMemo(
    () => validateScalableClassManifest(scalableManifest),
    [scalableManifest]
  );
  const v6Comparison = useMemo(() => compareScalableArchitectures(), []);
  const v6Simulation = useMemo(
    () => simulateArchitectureScaling(v6Family, DEFAULT_SCALING_COUNTS, '4gb-ram-cpu-planning'),
    [v6Family]
  );
  const v6Partition = useMemo(
    () => partitionVocabulary(scalableManifest, v6PartitionStrategy),
    [scalableManifest, v6PartitionStrategy]
  );
  const v6OpenSet = useMemo(() => createDefaultOpenSetConfig(), []);

  const handleCreateDryRunJob = () => {
    const res = createTrainingJob(selectedConfig, {
      jobId: `dryrun-${selectedConfig.configId}-${jobs.length + 1}`,
      executionMode: 'dry_run',
    });
    if (res.ok) {
      setJobs((prev) => [res.job, ...prev]);
      setActiveTab('jobs');
    }
  };

  const downloadJson = (payload: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-8">
      <header className="space-y-3">
        <div className="text-xs uppercase tracking-[0.3em] text-green-400">
          SIGNAL / MODEL LAB V4–V6
        </div>
        <h1 className="text-4xl font-semibold text-white md:text-6xl">
          Model <span className="text-green-400">Lab</span>
        </h1>
        <Link className="inline-flex text-green-300 underline underline-offset-4" to="/uzsl-research">Эксперимент · попробовать другую модель UzSL в браузере →</Link>
        <p className="max-w-3xl text-sm text-white/60">
          Dataset reyestri, qayta ishlab chiqariladigan trening konfiguratsiyalari,
          eksperimental model reyestri va xavfsiz promoushn nazorati.
          Ishlab chiqarishdagi 50 klassli model o‘zgartirilmagan.
        </p>
      </header>

      <UzslCoveragePanel />
      <ResearchReportPanel />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="text-2xl font-semibold text-white">{datasets.length}</div>
          <div className="text-xs text-white/50">Dataset versiyalari</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="text-2xl font-semibold text-white">{TRAINING_PRESETS.length}</div>
          <div className="text-xs text-white/50">Trening presetlari</div>
        </div>
        <div className="rounded-2xl border border-green-500/25 bg-green-500/[0.06] p-4">
          <div className="text-2xl font-semibold text-green-300">{models.length}</div>
          <div className="text-xs text-white/55">Ro‘yxatdagi modellar</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="text-2xl font-semibold text-white">{jobs.length}</div>
          <div className="text-xs text-white/50">Dry-run / Joblar</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {[
          { id: 'datasets', label: 'Dataset reyestri' },
          { id: 'configs', label: 'Trening konfiguratsiyasi' },
          { id: 'jobs', label: `Trening joblar (${jobs.length})` },
          { id: 'pipeline', label: `Pipeline & Eksperimentlar V5 (${experiments.length})` },
          { id: 'scalable_v6', label: 'Masshtabli arxitektura V6' },
          { id: 'models', label: 'Model reyestri' },
          { id: 'evaluation', label: 'Baholash' },
          { id: 'promotion', label: 'Xavfsiz promoushn' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as LabTab)}
            className={`rounded-full border px-4 py-2 text-xs md:text-sm transition ${
              activeTab === tab.id
                ? 'border-green-400/50 bg-green-500/15 text-green-300'
                : 'border-white/10 text-white/60 hover:bg-white/10'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'datasets' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => downloadJson(exportDatasetRegistry(datasets), 'signal-dataset-registry.json')}
              className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs text-white/85 hover:bg-white/10"
            >
              Dataset reyestrini eksport qilish (JSON)
            </button>
          </div>
          {datasets.map((d) => {
            const errors = validateDatasetRegistryEntry(d);
            return (
              <div key={`${d.datasetId}-${d.datasetVersion}`} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-base font-semibold text-white">
                    {d.datasetId} ({d.datasetVersion})
                  </div>
                  <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-0.5 text-amber-300">
                    {d.status}
                  </span>
                </div>
                <div className="text-white/65">
                  Namunalar: {d.sampleCount} • Ishtirokchilar: {d.participantCount} • Shakl: {d.rawVectorSize} → {d.sequenceLength}×{d.featureDimensions}
                </div>
                <div className="text-white/45 break-all">SHA-256: {d.sha256}</div>
                <div className="text-white/55">
                  Rozilik: {d.provenance.consentVerified ? 'Tasdiqlangan' : 'Tasdiqlanmagan (haqiqiy yozuvlar yo‘q)'} • Validatsiya: {errors.length === 0 ? 'Schema yaroqli' : errors.join('; ')}
                </div>
              </div>
            );
          })}
          {!datasetComparison && (
            <div className="rounded-xl border border-white/10 p-4 text-xs text-white/45">
              Dataset versiyalarini solishtirish uchun kamida 2 ta dataset versiyasi kerak.
            </div>
          )}
        </div>
      )}

      {activeTab === 'configs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={selectedConfigId}
              onChange={(e) => setSelectedConfigId(e.target.value)}
              aria-label="Trening konfiguratsiyasi preseti"
              className="rounded-xl border border-white/15 bg-black px-4 py-2 text-sm text-white"
            >
              {TRAINING_PRESETS.map((p) => (
                <option key={p.configId} value={p.configId}>
                  {p.name}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCreateDryRunJob}
                disabled={configErrors.length > 0}
                className="rounded-xl border border-green-400/50 bg-green-500/15 px-4 py-2 text-xs text-green-300 hover:bg-green-500/25 disabled:opacity-40"
              >
                Dry-run job yaratish
              </button>
              <button
                type="button"
                onClick={() => downloadJson(selectedConfig, `signal-config-${selectedConfig.configId}.json`)}
                className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs text-white/85 hover:bg-white/10"
              >
                Konfiguratsiyani eksport qilish
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-xs space-y-2">
            <div className="text-white/85 font-medium">
              Split strategiyasi: {selectedConfig.splits.strategy} ({selectedConfig.splits.trainRatio * 100}% / {selectedConfig.splits.validationRatio * 100}% / {selectedConfig.splits.testRatio * 100}%) • Ishtirokchi sizishi: {String(selectedConfig.splits.allowParticipantLeakage)}
            </div>
            <div className="text-white/60">
              Klasslar: {selectedConfig.numClasses} • Seed: {selectedConfig.randomSeed} • Batch: {selectedConfig.batchSize} • LR: {selectedConfig.learningRate} • Profil: {selectedConfig.hardwareProfile}
            </div>
            <div className="text-green-300">
              Validatsiya: {configErrors.length === 0 ? 'Barcha tekshiruvlardan o‘tdi' : configErrors.join('; ')}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'jobs' && (
        <div className="space-y-3">
          {jobs.length === 0 ? (
            <div className="rounded-2xl border border-white/10 p-8 text-center text-xs text-white/50">
              Hali trening joblari yaratilmagan. Lokal kompyuterda og‘ir trening bajarilmaydi;
              &quot;Trening konfiguratsiyasi&quot; bo‘limidan dry-run reja jobini yaratishingiz mumkin.
            </div>
          ) : (
            jobs.map((job) => (
              <div key={job.jobId} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{job.jobId}</span>
                  <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-amber-300">
                    {job.status} • {job.executionMode} (didTrainRealWeights: {String(job.didTrainRealWeights)})
                  </span>
                </div>
                <div className="text-white/60">
                  Config: {job.configId} • Dataset: {job.datasetVersion} • Runner: {job.environment.runner}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'pipeline' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-xs">
            <div className="space-y-1">
              <div className="text-sm font-medium text-white">
                12-bosqichli qayta ishlab chiqariladigan trening pipeline (V5)
              </div>
              <div className="text-white/55">
                Holat: <strong className="text-amber-300">{pipelinePreview.overallStatus}</strong> • Haqiqiy vaznlar o‘qitilganmi: <strong>{String(pipelinePreview.didTrainRealWeights)}</strong>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={executionMode}
                onChange={(e) => setExecutionMode(e.target.value as UzSLExecutionMode)}
                aria-label="Pipeline bajarish rejimi"
                className="rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white"
              >
                <option value="dry_run">dry_run (faqat simulyatsiya)</option>
                <option value="offline_worker">offline_worker (tashqi worker)</option>
                <option value="future_remote_worker">future_remote_worker (kelajakdagi kengaytma)</option>
              </select>
              <button
                type="button"
                onClick={handleRecordExperiment}
                className="rounded-xl border border-green-400/50 bg-green-500/15 px-4 py-2 text-xs text-green-300 hover:bg-green-500/25"
              >
                Eksperimentni qayd etish (o‘zgarmas)
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-xs space-y-2">
            <div className="text-xs uppercase tracking-[0.2em] text-green-400">
              Resurs baholash (taxminiy reja)
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 text-white/80">
              <div>Taxminiy RAM: <strong>{resourceEstimate.estimatedPeakRamMb} MB</strong></div>
              <div>Taxminiy disk: <strong>{resourceEstimate.estimatedStorageMb} MB</strong></div>
              <div>CPU mosligi: <strong>{resourceEstimate.cpuCompatible ? 'Ha' : 'Yo‘q'}</strong></div>
              <div>Lokal 4 GB trening: <strong className="text-amber-300">Taqiqlangan</strong></div>
            </div>
            <div className="text-white/45">{resourceEstimate.workloadNote}</div>
          </div>

          <div className="grid gap-2 md:grid-cols-2">
            {pipelinePreview.stages.map((s, idx) => (
              <div key={s.stage} className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <div>
                  <div className="font-medium text-white">
                    {idx + 1}. {s.stage}
                  </div>
                  {s.errors.length > 0 && (
                    <div className="text-amber-300 mt-1">{s.errors.join('; ')}</div>
                  )}
                </div>
                <span className="shrink-0 rounded-full border border-white/15 px-2.5 py-0.5 text-[10px] text-white/75">
                  {s.status}{s.isSimulated ? ' (sim)' : ''}
                </span>
              </div>
            ))}
          </div>

          {experiments.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3 text-xs">
              <div className="text-sm font-medium text-white">
                Eksperimentlar reyestri ({experiments.length})
              </div>
              {experiments.map((exp) => (
                <div key={exp.experimentId} className="rounded-xl border border-white/10 p-3 space-y-1">
                  <div className="flex justify-between text-white">
                    <span className="font-semibold">{exp.experimentId}@{exp.experimentVersion}</span>
                    <span className="text-green-300">{exp.finalized ? 'O‘zgarmas (finalized)' : 'Qoralama'}</span>
                  </div>
                  <div className="text-white/50 break-all">
                    Config Hash: {exp.trainingConfigHash.slice(0, 16)}… • Vocab Hash: {exp.vocabularyManifestHash.slice(0, 16)}…
                  </div>
                </div>
              ))}
              {reproDiff && (
                <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                  <div className="font-medium text-white">
                    Qayta ishlab chiqarish taqqoslashi ({reproDiff.experimentA} vs {reproDiff.experimentB}):{' '}
                    {reproDiff.identicalInputs ? 'Bir xil kirishlar' : `${reproDiff.differences.length} ta farq`}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'scalable_v6' && (
        <div className="space-y-6 text-xs">
          <div className="rounded-2xl border border-green-500/25 bg-green-500/[0.06] p-4 text-green-200">
            <strong>Ishlab chiqarish izolyatsiyasi:</strong> Runtime routing o‘chirilgan (<code>runtimeRoutingEnabled: false</code>).
            Hozirgi 50 klassli bazaviy model o‘zgarmagan; V6 faqat eksperimental spetsifikatsiya va rejalashtirish interfeysidir.
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {SCALABLE_ARCHITECTURE_SPECS.map((spec) => (
              <div key={spec.architectureId} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{spec.name}</span>
                  <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[10px] text-amber-300">
                    Eksperimental • Haqiqiy ma’lumot kutilmoqda
                  </span>
                </div>
                <div className="text-white/65">{spec.outputRepresentation}</div>
                <div className="text-white/45">
                  Kirish: {spec.sequenceLength}×{spec.featureDimensions} ({spec.rawVectorSize} raw) • Ishlab chiqarishga ruxsat: Yo‘q
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
            <div className="text-xs uppercase tracking-[0.2em] text-green-400">
              Arxitekturalar taqqoslashi (nazariy baho)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-white/80">
                <thead className="border-b border-white/10 text-white/50">
                  <tr>
                    <th className="py-2 pr-3">Arxitektura</th>
                    <th className="py-2 pr-3">Klass diapazoni</th>
                    <th className="py-2 pr-3">1,000 klass RAM (taxmin)</th>
                    <th className="py-2 pr-3">Yangilash murakkabligi</th>
                    <th className="py-2">V5 mosligi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {v6Comparison.map((row) => (
                    <tr key={row.architectureId}>
                      <td className="py-2 pr-3 font-medium text-white">{row.name}</td>
                      <td className="py-2 pr-3">{row.supportedClassesRange}</td>
                      <td className="py-2 pr-3">~{row.estimatedMemoryAt1000ClassesMb} MB</td>
                      <td className="py-2 pr-3">{row.vocabularyUpdateComplexity}</td>
                      <td className="py-2 text-green-300">{row.v5PipelineCompatible ? 'Mos' : 'Yo‘q'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.2em] text-green-400">
                  Masshtablash simulyatori (4 GB RAM rejasi)
                </span>
                <select
                  value={v6Family}
                  onChange={(e) => setV6Family(e.target.value as UzSLScalableArchitectureFamily)}
                  aria-label="Simulyatsiya arxitekturasi"
                  className="rounded-xl border border-white/15 bg-black px-3 py-1.5 text-xs text-white"
                >
                  {SCALABLE_ARCHITECTURE_SPECS.map((s) => (
                    <option key={s.architectureId} value={s.architectureId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                {v6Simulation.scenarios.map((sc) => (
                  <div key={sc.targetClasses} className="flex items-center justify-between rounded-lg border border-white/10 px-3 py-1.5">
                    <span className="text-white/80">{sc.targetClasses} klass (nazariy)</span>
                    <span className="text-white/65">
                      ~{sc.estimatedRamMb} MB RAM • ~{sc.estimatedStorageMb} MB disk •{' '}
                      <strong className={sc.fits4GbRamPlanningProfile ? 'text-green-300' : 'text-amber-300'}>
                        {sc.fits4GbRamPlanningProfile ? '4 GB mos' : 'Katta RAM'}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.2em] text-green-400">
                  Klass manifesti va bo‘linish (Partition)
                </span>
                <select
                  value={v6PartitionStrategy}
                  onChange={(e) => setV6PartitionStrategy(e.target.value as UzSLVocabularyPartitionStrategy)}
                  aria-label="Lug‘at bo‘linish strategiyasi"
                  className="rounded-xl border border-white/15 bg-black px-3 py-1.5 text-xs text-white"
                >
                  <option value="flat">flat</option>
                  <option value="category">category</option>
                  <option value="hierarchical">hierarchical</option>
                  <option value="sharded">sharded</option>
                </select>
              </div>
              <div className="text-white/70">
                Manifest: <strong>{scalableManifest.manifestVersion}</strong> ({scalableManifest.classes.length} klass) • Moslik: {scalableManifestErrors.length === 0 ? 'Yaroqli' : scalableManifestErrors.join('; ')}
              </div>
              <div className="text-white/65">
                Bo‘linish: {v6Partition.shards.length} ta bo‘lim • To‘liqlik: {v6Partition.isComplete ? 'To‘liq' : `To‘liq emas (${v6Partition.incompleteReasons.length} sabab)`}
              </div>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 text-amber-200">
                Open-set / Noma’lum ishora holati: <code>isThresholdCalibrated: {String(v6OpenSet.isThresholdCalibrated)}</code> • <code>productionConnected: {String(v6OpenSet.productionConnected)}</code> (kalibrlash uchun haqiqiy test ma’lumotlari kutilmoqda).
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'models' && (
        <div className="space-y-3">
          {models.map((m) => (
            <div key={`${m.modelId}-${m.modelVersion}`} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-base font-semibold text-white">
                  {m.modelId} ({m.modelVersion})
                </span>
                <span className="rounded-full border border-green-400/40 bg-green-500/15 px-3 py-0.5 text-green-300">
                  {m.approvalStatus} {m.isImmutableBaseline ? '• O‘zgarmas baza' : ''}
                </span>
              </div>
              <div className="text-white/65">
                Arxitektura: {m.architecture} • Klasslar: {m.numClasses} • Moslik: {m.compatibilityStatus}
              </div>
              <div className="text-white/45 break-all">Checkpoint SHA-256: {m.checkpointSha256}</div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'evaluation' && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-xs text-white/65 space-y-2">
          <div className="text-sm font-medium text-white">
            Ishtirokchi bo‘yicha ajratilgan baholash hisoboti
          </div>
          <p>
            Lokal repozitoriyda haqiqiy video/landmark test to‘plami va held-out baholash hisoboti mavjud emas.
            Soxta aniqlik (accuracy) yoki confusion matrix ko‘rsatkichlari yaratilmaydi.
          </p>
        </div>
      )}

      {activeTab === 'promotion' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-green-500/25 bg-green-500/[0.06] p-4 text-xs text-green-200">
            Faol ishlab chiqarish modeli: <strong>uzsl-baseline-50 (baseline-50-v1)</strong>.
            Avtomatik deploy o‘chirilgan — promoushn faqat taklif qilingan manifest yaratadi.
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3 text-xs">
            <label className="block space-y-1 text-white/60">
              <span>Tasdiqlovchi ID (approverId)</span>
              <input
                type="text"
                value={approverId}
                onChange={(e) => setApproverId(e.target.value)}
                placeholder="Masalan: lead-engineer-1"
                className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-sm text-white"
              />
            </label>
            <div className="font-medium text-white">
              Promoushn holati: {promotionCheck.eligible ? 'Taklif manifesti uchun tayyor' : 'Bloklangan'}
            </div>
            {promotionCheck.blockingReasons.length > 0 && (
              <ul className="list-disc pl-5 space-y-1 text-amber-300">
                {promotionCheck.blockingReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default UzSLModelLabPage;
