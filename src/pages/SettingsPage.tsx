import { useState, useEffect } from 'react';
import { cameraService } from '../services/camera';
import type { CameraDevice } from '../services/camera';
import { signalDB } from '../store/signStore';
import { getSpeechLanguageOptions, speechService } from '../services/speech';
import { isValidBackupPayload } from '../services/backup';
import { useSignStore } from '../store/signStore';
import { showSuccess, showError, showInfo } from '../components/Toaster';
import {
  createCommunitySignPackage,
  exportCommunitySignsToJson,
  importCommunitySignsFromJson,
  mergeCommunitySigns,
  downloadCommunitySignPackage,
  createCommunitySignPackageFromFile,
  validateCommunitySignPackage,
} from '../services/communitySigns';
import type { CommunitySignPackage, BackupSign, BackupPoint } from '../services/communitySigns';
import type { Sign } from '../store/signStore';

export function SettingsPage() {
  const { signs, loadSigns } = useSignStore();
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [selectedCamera, setSelectedCamera] = useState<string>('');
  const [recognitionThreshold, setRecognitionThreshold] = useState(0.7);
  const [minSamples, setMinSamples] = useState(5);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [speechState, setSpeechState] = useState(speechService.getState());
  const [communitySignsFile, setCommunitySignsFile] = useState<File | null>(null);
  const [communitySignsPreview, setCommunitySignsPreview] = useState<CommunitySignPackage | null>(
    null
  );
  const [showCommunityImportConfirm, setShowCommunityImportConfirm] = useState(false);

  type SavedSettings = {
    recognitionThreshold: number;
    minSamples: number;
    reduceMotion: boolean;
    highContrast: boolean;
  };

  // Load devices and settings on mount
  useEffect(() => {
    void loadSigns();
    const unsubscribeSpeech = speechService.subscribe(setSpeechState);
    cameraService.getDevices().then((devs) => {
      setDevices(devs);
      const current = cameraService.getState().device?.deviceId;
      if (current) setSelectedCamera(current);
    });

    // Load settings from localStorage
    const stored = localStorage.getItem('signal-settings');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        const next = {
          recognitionThreshold: Number.isFinite(parsed.recognitionThreshold)
            ? Math.min(0.95, Math.max(0.5, parsed.recognitionThreshold))
            : 0.7,
          minSamples: Number.isFinite(parsed.minSamples)
            ? Math.min(20, Math.max(1, Math.round(parsed.minSamples)))
            : 5,
          reduceMotion: parsed.reduceMotion === true,
          highContrast: parsed.highContrast === true,
        };
        setRecognitionThreshold(next.recognitionThreshold);
        setMinSamples(next.minSamples);
        setReduceMotion(next.reduceMotion);
        setHighContrast(next.highContrast);
        document.documentElement.classList.toggle('reduce-motion', next.reduceMotion);
        document.documentElement.classList.toggle('high-contrast', next.highContrast);
      } catch {}
    }

    return unsubscribeSpeech;
  }, [loadSigns]);

  // Save settings
  const saveSettings = (overrides: Partial<SavedSettings> = {}, notify = true) => {
    const settings = {
      recognitionThreshold,
      minSamples,
      reduceMotion,
      highContrast,
      ...overrides,
    };
    localStorage.setItem('signal-settings', JSON.stringify(settings));
    document.documentElement.classList.toggle('reduce-motion', settings.reduceMotion);
    document.documentElement.classList.toggle('high-contrast', settings.highContrast);
    if (notify) showSuccess('Settings saved');
  };

  // Handle camera change
  const handleCameraChange = async (deviceId: string) => {
    setSelectedCamera(deviceId);
    const stream = await cameraService.start(deviceId);
    if (stream) showSuccess('Camera changed');
    else showError(cameraService.getState().error || 'Could not switch camera');
  };

  const testSpeech = async () => {
    try {
      await speechService.speak('Ovoz tekshiruvi muvaffaqiyatli.');
    } catch {
      showError('Ovoz ijro etilmadi. Sozlamalarda boshqa brauzer ovozini tanlang.');
    }
  };

  // Handle reset all data
  const handleResetAll = async () => {
    if (
      !window.confirm(
        'This will delete ALL signs, samples, phrases, and settings. This cannot be undone. Continue?'
      )
    )
      return;
    if (
      !window.confirm(
        'Are you absolutely sure? All your personal data will be permanently deleted.'
      )
    )
      return;

    try {
      // Clear IndexedDB
      signalDB.close();
      await signalDB.delete();
      await signalDB.open();

      // Clear localStorage
      localStorage.removeItem('signal-signs-storage');
      localStorage.removeItem('signal-quick-phrases');
      localStorage.removeItem('signal-settings');

      // Reload
      window.location.reload();
    } catch {
      showError('Failed to reset data');
    }
  };

  // Export data
  const handleExport = () => {
    const data = {
      signs,
      settings: {
        recognitionThreshold,
        minSamples,
        reduceMotion,
        highContrast,
      },
      quickPhrases: localStorage.getItem('signal-quick-phrases'),
      exportedAt: new Date().toISOString(),
      version: '1.0',
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `signal-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showSuccess('Data exported');
  };

  // Import data
  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showError('Backup is larger than 10 MB');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);
        if (!isValidBackupPayload(data)) throw new Error('Invalid backup structure');

        if (data.signs) {
          const signRows = data.signs.map(({ samples, ...sign }: any) => ({
            ...sign,
            sampleCount: samples.length,
          }));
          const samples = data.signs.flatMap((sign: any) => sign.samples);
          await signalDB.transaction('rw', signalDB.signs, signalDB.samples, async () => {
            await signalDB.signs.bulkPut(signRows);
            if (samples.length) await signalDB.samples.bulkPut(samples);
          });
          await loadSigns();
        }

        if (data.settings) {
          const imported: SavedSettings = {
            recognitionThreshold:
              typeof data.settings.recognitionThreshold === 'number' &&
              Number.isFinite(data.settings.recognitionThreshold)
                ? Math.min(0.95, Math.max(0.5, data.settings.recognitionThreshold))
                : 0.7,
            minSamples:
              typeof data.settings.minSamples === 'number' &&
              Number.isFinite(data.settings.minSamples)
                ? Math.min(20, Math.max(1, Math.round(data.settings.minSamples)))
                : 5,
            reduceMotion: data.settings.reduceMotion === true,
            highContrast: data.settings.highContrast === true,
          };
          setRecognitionThreshold(imported.recognitionThreshold);
          setMinSamples(imported.minSamples);
          setReduceMotion(imported.reduceMotion);
          setHighContrast(imported.highContrast);
          saveSettings(imported, false);
        }

        if (data.quickPhrases) {
          localStorage.setItem('signal-quick-phrases', data.quickPhrases);
        }

        showSuccess('Data imported successfully');
      } catch {
        showError('Failed to import data. Invalid file format.');
      }
    };
    reader.onerror = () => showError('Could not read this backup file');
    reader.readAsText(file);
    event.target.value = '';
  };

  // Community signs: handle file selection for preview
  const handleCommunitySignsFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showError('Fayl 10 MB dan katta');
      event.target.value = '';
      return;
    }
    setCommunitySignsFile(file);
    createCommunitySignPackageFromFile(file).then((pkg) => {
      if (pkg) {
        setCommunitySignsPreview(pkg);
        showInfo(
          `Yuklab olish tayyor: ${pkg.metadata.name} (${pkg.metadata.signCount} ishora, ${pkg.metadata.sampleCount} namuna)`
        );
      } else {
        showError("Noto'g'ri jamiyati imolari fayli formati");
      }
    });
    event.target.value = '';
  };

  // Community signs: download selected signs as package
  const handleExportCommunitySigns = () => {
    if (signs.length === 0) {
      showError('Eksport qilinadigan imo yo\'q. Avval "Imolarim" bo\'limida imo yarating.');
      return;
    }

    const packageName = prompt('Paket nomi (masalan: "Mening ASL Imolarim"):', 'Mening Imolarim');
    if (!packageName) return;

    const languageCode = prompt(
      'Imo tili kodi (asl, bsl, auslan, ins, lsf, dgs, jsl, csl, bzs, uzsl, custom):',
      'custom'
    );
    if (!languageCode) return;

    const languageNames: Record<string, string> = {
      asl: 'American Sign Language',
      bsl: 'British Sign Language',
      auslan: 'Australian Sign Language',
      ins: 'Indian Sign Language',
      lsf: 'French Sign Language',
      dgs: 'German Sign Language',
      jsl: 'Japanese Sign Language',
      csl: 'Chinese Sign Language',
      bzs: 'Brazilian Sign Language (Libras)',
      uzsl: 'Uzbek Sign Language',
      custom: 'Maxsus',
    };

    function convertLandmarks(
      landmarks: { x: number; y: number; z: number; visibility?: number }[][]
    ): BackupPoint[][] {
      return landmarks.map((frame) => frame.map((point) => [point.x, point.y, point.z]));
    }

    const backupSigns: BackupSign[] = signs.map((sign) => ({
      id: sign.id,
      label: sign.label,
      meaning: sign.meaning,
      category: sign.category,
      createdAt: sign.createdAt,
      updatedAt: sign.updatedAt,
      sampleCount: sign.sampleCount,
      samples: sign.samples.map((s) => ({
        id: s.id,
        signId: s.signId,
        timestamp: s.timestamp,
        duration: s.duration,
        landmarks: convertLandmarks(s.landmarks),
      })),
    }));

    const pkg = createCommunitySignPackage(
      {
        name: packageName,
        languageCode,
        languageName: languageNames[languageCode] || languageCode,
        description: `Foydalanuvchi yaratgan ${packageName} imolari to'plami`,
        version: '1.0.0',
        tags: ['personal', 'exported', languageCode],
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      },
      backupSigns
    );

    downloadCommunitySignPackage(pkg);
    showSuccess('Jamiyati imolari paketi yuklab olindi');
  };

  // Community signs: confirm import
  const handleConfirmCommunityImport = async () => {
    if (!communitySignsPreview) return;
    setShowCommunityImportConfirm(false);

    try {
      const mergedSigns = mergeCommunitySigns(signs as BackupSign[], communitySignsPreview, {
        overwrite: false,
        prefix: 'community_',
      });

      function convertToLandmarks(
        landmarks: BackupPoint[][]
      ): { x: number; y: number; z: number; visibility?: number }[][] {
        return landmarks.map((frame) =>
          frame.map((point) => {
            if (Array.isArray(point)) return { x: point[0], y: point[1], z: point[2] };
            return { x: point.x, y: point.y, z: point.z };
          })
        );
      }

      const signRows: Sign[] = mergedSigns.map(({ samples, ...sign }) => ({
        ...sign,
        sampleCount: samples.length,
        samples: samples.map((sample) => ({
          ...sample,
          landmarks: convertToLandmarks(sample.landmarks),
        })),
      }));
      const flatSamples = mergedSigns.flatMap((sign) =>
        sign.samples.map((sample) => ({
          ...sample,
          landmarks: convertToLandmarks(sample.landmarks),
        }))
      );

      await signalDB.transaction('rw', signalDB.signs, signalDB.samples, async () => {
        await signalDB.signs.bulkPut(signRows);
        if (flatSamples.length) await signalDB.samples.bulkPut(flatSamples);
      });
      await loadSigns();

      showSuccess(`${communitySignsPreview.metadata.signCount} ta imo qo'shildi`);
      setCommunitySignsPreview(null);
      setCommunitySignsFile(null);
    } catch {
      showError("Imolarni qo'shishda xato yuz berdi");
    }
  };

  // Community signs: cancel import
  const handleCancelCommunityImport = () => {
    setShowCommunityImportConfirm(false);
    setCommunitySignsPreview(null);
    setCommunitySignsFile(null);
    showInfo('Import bekor qilindi');
  };

  // Clear phrases
  const handleClearPhrases = () => {
    if (!window.confirm('Reset all quick phrases to defaults?')) return;
    localStorage.removeItem('signal-quick-phrases');
    showSuccess('Phrases reset to defaults');
    showInfo('Refresh the Quick Phrases page to see changes');
  };

  const totalSamples = signs.reduce((sum, s) => sum + s.sampleCount, 0);

  return (
    <div className="flex flex-col h-[calc(100vh-100px)] gap-6">
      {/* Header */}
      <header>
        <h1 className="font-display font-bold text-display-sm">SETTINGS</h1>
        <p className="text-white/65 mt-1">
          Configure cameras, recognition, speech, data, and accessibility.
        </p>
      </header>

      {/* Camera Settings */}
      <section className="card" aria-labelledby="camera-settings-heading">
        <h2
          id="camera-settings-heading"
          className="font-display font-bold text-heading-lg mb-6 flex items-center gap-3"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
            <circle cx="12" cy="12" r="4" />
          </svg>
          Camera
        </h2>

        <div className="space-y-6">
          <div>
            <label htmlFor="camera-select" className="label">
              Active Camera
            </label>
            <select
              id="camera-select"
              className="input"
              value={selectedCamera}
              onChange={(e) => handleCameraChange(e.target.value)}
            >
              {devices.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label} {device.deviceId === selectedCamera ? '(active)' : ''}
                </option>
              ))}
              {devices.length === 0 && <option value="">No cameras found</option>}
            </select>
            {devices.length === 0 && (
              <p className="text-body-sm text-pink mt-2">
                No camera devices detected. Please connect a camera and refresh.
              </p>
            )}
          </div>

          <div className="divider"></div>

          <div>
            <label className="label">Camera Permissions</label>
            <div className="space-y-3">
              <button
                className="btn btn-outline w-full"
                onClick={() => cameraService.getDevices().then(setDevices)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M23 4v6a2 2 0 0 1-2 2h-6" />
                  <path d="M1 20v-6a2 2 0 0 1 2-2h6" />
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                </svg>
                Refresh Camera List
              </button>
              <p className="text-body-sm text-white/45">
                If your camera isn't listed, check browser permissions and try refreshing.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Recognition Settings */}
      <section className="card" aria-labelledby="recognition-settings-heading">
        <h2
          id="recognition-settings-heading"
          className="font-display font-bold text-heading-lg mb-6 flex items-center gap-3"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
          </svg>
          Sign Recognition
        </h2>

        <div className="space-y-6">
          <div>
            <label htmlFor="threshold" className="label flex items-center justify-between">
              <span>Recognition Threshold</span>
              <span className="badge badge-outline">{Math.round(recognitionThreshold * 100)}%</span>
            </label>
            <input
              id="threshold"
              type="range"
              min="0.5"
              max="0.95"
              step="0.05"
              value={recognitionThreshold}
              onChange={(e) => {
                const value = parseFloat(e.target.value);
                setRecognitionThreshold(value);
                saveSettings({ recognitionThreshold: value }, false);
              }}
              className="w-full h-2 bg-graphite appearance-none rounded-none accent-green-500"
              aria-label="Recognition threshold"
            />
            <p className="text-body-sm text-white/45 mt-2">
              Higher = more strict (fewer false positives, more rejections). Lower = more lenient
              (more matches, more false positives).
            </p>
          </div>

          <div className="divider"></div>

          <div>
            <label htmlFor="min-samples" className="label flex items-center justify-between">
              <span>Minimum Samples per Sign</span>
              <span className="badge badge-outline">{minSamples}</span>
            </label>
            <input
              id="min-samples"
              type="range"
              min="1"
              max="20"
              step="1"
              value={minSamples}
              onChange={(e) => {
                const value = parseInt(e.target.value);
                setMinSamples(value);
                saveSettings({ minSamples: value }, false);
              }}
              className="w-full h-2 bg-graphite appearance-none rounded-none accent-green-500"
              aria-label="Minimum samples per sign"
            />
            <p className="text-body-sm text-white/45 mt-2">
              Signs with fewer samples than this will show a warning. Recommended: 5+ samples for
              reliable recognition.
            </p>
          </div>

          <div className="divider"></div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card p-4 border-l-4 border-lime">
              <h4 className="font-display font-bold text-heading-sm mb-2">Current Vocabulary</h4>
              <div className="grid grid-cols-2 gap-4 text-center">
                <div>
                  <div className="font-display font-bold text-display-sm text-lime">
                    {signs.length}
                  </div>
                  <div className="text-caption text-white/45">Signs</div>
                </div>
                <div>
                  <div className="font-display font-bold text-display-sm text-lime">
                    {totalSamples}
                  </div>
                  <div className="text-caption text-white/45">Total Samples</div>
                </div>
              </div>
            </div>
            <div className="card p-4 border-l-4 border-pink">
              <h4 className="font-display font-bold text-heading-sm mb-2">
                Signs Needing Training
              </h4>
              <div className="font-display font-bold text-display-sm text-pink">
                {signs.filter((s) => s.sampleCount < minSamples).length}
              </div>
              <p className="text-caption text-white/45 mt-1">Have fewer than {minSamples} samples</p>
            </div>
          </div>
        </div>
      </section>

      {/* Speech Settings */}
      <section className="card" aria-labelledby="speech-settings-heading">
        <h2
          id="speech-settings-heading"
          className="font-display font-bold text-heading-lg mb-6 flex items-center gap-3"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          Speech
        </h2>

        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card p-4">
              <h4 className="font-display font-bold text-heading-sm mb-3">Text-to-Speech</h4>
              <div className="space-y-3">
                <div>
                  <label className="label">Ovoz tili</label>
                  <select
                    className="input"
                    value={speechState.selectedVoice?.lang || ''}
                    onChange={(e) => speechService.setVoiceLanguage(e.target.value)}
                  >
                    {getSpeechLanguageOptions(speechState.voices).map((language) => (
                      <option key={language.tag} value={language.tag}>
                        {language.label}
                      </option>
                    ))}
                    {speechState.voices.length === 0 && <option value="">Ovoz mavjud emas</option>}
                  </select>
                </div>
                <div className="flex items-center gap-3">
                  <button className="btn btn-primary" onClick={() => void testSpeech()}>
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                    Test Voice
                  </button>
                  <button className="btn btn-outline" onClick={() => speechService.stop()}>
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <rect x="6" y="4" width="4" height="16" />
                      <rect x="14" y="4" width="4" height="16" />
                    </svg>
                    Stop
                  </button>
                </div>
              </div>
            </div>

            <div className="card p-4">
              <h4 className="font-display font-bold text-heading-sm mb-3">Speech-to-Text</h4>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium">
                    {speechState.supported.stt ? 'Available' : 'Not Supported'}
                  </span>
                  <span
                    className={`badge ${speechState.supported.stt ? 'badge-lime' : 'badge-pink'}`}
                  >
                    {speechState.supported.stt ? 'Supported' : 'Unavailable'}
                  </span>
                </div>
                <p className="text-body-sm text-white/45">
                  Uses browser Web Speech API.{' '}
                  {speechState.supported.stt
                    ? 'May send audio to cloud services depending on browser.'
                    : 'Not available in this browser.'}
                </p>
                <div className="flex items-center gap-3">
                  <button
                    className="btn btn-primary"
                    onClick={() => void speechService.startListening()}
                    disabled={speechState.isListening || !speechState.supported.stt}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
                      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                      <line x1="12" y1="19" x2="12" y2="22" />
                      <line x1="8" y1="22" x2="16" y2="22" />
                    </svg>
                    Start Listening
                  </button>
                  <button
                    className="btn btn-outline"
                    onClick={() => speechService.stopListening()}
                    disabled={!speechState.isListening}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <line x1="1" y1="1" x2="23" y2="23" />
                      <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
                      <path d="M17 16.95a7 7 0 0 1-14 0" />
                    </svg>
                    Stop
                  </button>
                </div>
                {speechState.transcript && (
                  <div className="input bg-graphite/10 p-3 font-mono text-body-sm max-h-32 overflow-auto">
                    {speechState.transcript}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="divider"></div>

          <div className="card p-4 bg-graphite/20 border-2 border-white/15">
            <h4 className="font-display font-bold text-heading-sm mb-2 text-pink">
              ⚠ Privacy Notice
            </h4>
            <ul className="space-y-1 text-body-sm text-white/65">
              <li>
                • Camera frames and personal gesture samples are processed/stored on this device by
                SIGNAL
              </li>
              <li>
                • Browser speech-to-text may send audio to the browser provider; SIGNAL does not
                store it
              </li>
              <li>
                • Text-to-speech may use a remote voice depending on your browser and selected voice
              </li>
              <li>• For maximum privacy, use keyboard input instead of voice</li>
              <li>• No audio is stored or transmitted by SIGNAL</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Accessibility Settings */}
      <section className="card" aria-labelledby="accessibility-settings-heading">
        <h2
          id="accessibility-settings-heading"
          className="font-display font-bold text-heading-lg mb-6 flex items-center gap-3"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 6v6l4 2" />
            <path d="M8 14s1.5 2 4 2 4-2 4-2" />
            <line x1="9" y1="9" x2="9.01" y2="9" />
            <line x1="15" y1="9" x2="15.01" y2="9" />
          </svg>
          Accessibility
        </h2>

        <div className="space-y-4">
          <label className="flex items-center justify-between cursor-pointer p-4 card">
            <div>
              <h4 className="font-display font-bold text-heading-sm">Reduce Motion</h4>
              <p className="text-body-sm text-white/45 mt-1">Disable animations and transitions</p>
            </div>
            <input
              type="checkbox"
              checked={reduceMotion}
              onChange={(e) => {
                setReduceMotion(e.target.checked);
                saveSettings({ reduceMotion: e.target.checked });
              }}
              className="w-6 h-6 accent-green-500 border-white/15 rounded-none"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer p-4 card">
            <div>
              <h4 className="font-display font-bold text-heading-sm">High Contrast</h4>
              <p className="text-body-sm text-white/45 mt-1">
                Increase contrast for better visibility
              </p>
            </div>
            <input
              type="checkbox"
              checked={highContrast}
              onChange={(e) => {
                setHighContrast(e.target.checked);
                saveSettings({ highContrast: e.target.checked });
              }}
              className="w-6 h-6 accent-green-500 border-white/15 rounded-none"
            />
          </label>
        </div>
      </section>

      {/* Data Management */}
      <section className="card" aria-labelledby="data-settings-heading">
        <h2
          id="data-settings-heading"
          className="font-display font-bold text-heading-lg mb-6 flex items-center gap-3"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <path d="M21 21l-6-6m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0z" />
          </svg>
          Data Management
        </h2>

        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card p-4 border-l-4 border-lime">
              <h4 className="font-display font-bold text-heading-sm mb-3">Export Data</h4>
              <p className="text-body-sm text-white/65 mb-4">
                Download all your signs, settings, and phrases as a JSON backup file.
              </p>
              <button className="btn btn-primary w-full" onClick={handleExport}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Export All Data
              </button>
            </div>

            <div className="card p-4 border-l-4 border-lime">
              <h4 className="font-display font-bold text-heading-sm mb-3">Import Data</h4>
              <p className="text-body-sm text-white/65 mb-4">
                Restore from a previously exported JSON backup file.
              </p>
              <label className="btn btn-outline w-full cursor-pointer">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                Import Backup
                <input
                  type="file"
                  accept=".json"
                  onChange={handleImport}
                  className="sr-only"
                  aria-label="Import backup file"
                />
              </label>
            </div>
          </div>

          <div className="divider"></div>

          {/* Community Signs Sharing */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card p-4 border-l-4 border-lime">
              <h4 className="font-display font-bold text-heading-sm mb-3 flex items-center gap-2">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M17 18a5 5 0 0 0-10 0" />
                  <path d="M12 2v7" />
                  <path d="M22 10a5 5 0 0 0-10 0" />
                  <path d="M12 14v7" />
                </svg>
                Jamiyati Imolarini Eksport Qilish
              </h4>
              <p className="text-body-sm text-white/65 mb-4">
                O'zingiz o'rgatgan imolarni jamiyati bilan baham ko'ring. JSON paket sifatida yuklab
                oling.
              </p>
              <button
                className="btn btn-primary w-full"
                onClick={handleExportCommunitySigns}
                disabled={signs.length === 0}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Imolarni Paket Qilib Yuklab Olish
              </button>
              {signs.length === 0 && (
                <p className="text-body-sm text-pink mt-2">
                  Avval "Imolarim" bo'limida imo yarating
                </p>
              )}
            </div>

            <div className="card p-4 border-l-4 border-lime">
              <h4 className="font-display font-bold text-heading-sm mb-3 flex items-center gap-2">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Jamiyati Imolarini Import Qilish
              </h4>
              <p className="text-body-sm text-white/65 mb-4">
                Boshqa foydalanuvchilar yuklagan imolar paketini yuklab, o'zingizning lug'atingizga
                qo'shing.
              </p>
              <label className="btn btn-outline w-full cursor-pointer">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                Paket Faylini Tanlash
                <input
                  type="file"
                  accept=".json"
                  onChange={handleCommunitySignsFileSelect}
                  className="sr-only"
                  aria-label="Import community signs file"
                />
              </label>
            </div>
          </div>

          {communitySignsPreview && (
            <div className="card p-4 border-2 border-lime bg-lime/10 animate-slide-up" role="alert">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <h5 className="font-display font-bold text-heading-sm text-lime mb-1">
                    Tayyor Paket: {communitySignsPreview.metadata.name}
                  </h5>
                  <p className="text-body-sm text-white/65">
                    {communitySignsPreview.metadata.signCount} ishora ·{' '}
                    {communitySignsPreview.metadata.sampleCount} namuna ·{' '}
                    {communitySignsPreview.metadata.languageName}
                  </p>
                  <p className="text-micro text-white/45 mt-1">
                    Litsenziya: {communitySignsPreview.metadata.license}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button className="btn btn-primary btn-sm" onClick={handleConfirmCommunityImport}>
                    Qo'shish
                  </button>
                  <button className="btn btn-outline btn-sm" onClick={handleCancelCommunityImport}>
                    Bekor Qilish
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="divider"></div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card p-4 border-l-4 border-pink">
              <h4 className="font-display font-bold text-heading-sm mb-3 text-pink">
                Reset Quick Phrases
              </h4>
              <p className="text-body-sm text-white/65 mb-4">
                Restore all quick phrase categories to their default values.
              </p>
              <button
                className="btn btn-outline w-full text-pink border-pink hover:bg-pink hover:text-offwhite"
                onClick={handleClearPhrases}
              >
                Reset to Defaults
              </button>
            </div>

            <div className="card p-4 border-l-4 border-pink border-4">
              <h4 className="font-display font-bold text-heading-sm mb-3 text-pink">
                ⚠ Delete All Data
              </h4>
              <p className="text-body-sm text-white/65 mb-4">
                Permanently delete ALL signs, samples, phrases, and settings. This cannot be undone.
              </p>
              <button className="btn btn-destructive w-full" onClick={handleResetAll}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
                Delete Everything
              </button>
            </div>
          </div>

          <div className="divider"></div>

          <div className="card p-4 bg-graphite/20 border-2 border-white/15">
            <h4 className="font-display font-bold text-heading-sm mb-3">Storage Information</h4>
            <dl className="grid grid-cols-2 gap-3 text-body-sm">
              <dt className="text-white/45">Signs stored</dt>
              <dd className="font-mono font-bold">{signs.length}</dd>
              <dt className="text-white/45">Training samples</dt>
              <dd className="font-mono font-bold">{totalSamples}</dd>
              <dt className="text-white/45">Storage type</dt>
              <dd className="font-mono">IndexedDB (Dexie)</dd>
              <dt className="text-white/45">Settings storage</dt>
              <dd className="font-mono">localStorage</dd>
              <dt className="text-white/45">Data location</dt>
              <dd className="font-mono">Your device only</dd>
            </dl>
          </div>
        </div>
      </section>

      {/* About */}
      <section className="card" aria-labelledby="about-heading">
        <h2
          id="about-heading"
          className="font-display font-bold text-heading-lg mb-6 flex items-center gap-3"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4" />
            <path d="M12 8h.01" />
          </svg>
          About SIGNAL
        </h2>

        <div className="space-y-4 text-body text-white/65">
          <p>
            <strong>Version:</strong> 0.1.0 (Alpha)
          </p>
          <p>
            <strong>Built with:</strong> React, TypeScript, Vite, Tailwind CSS, MediaPipe, Dexie,
            Zustand
          </p>
          <p>
            <strong>License:</strong> MIT — Free and open source
          </p>
          <p>
            <strong>Privacy:</strong> Local-first gesture processing and storage. Browser speech
            features can use provider services. No SIGNAL account or analytics.
          </p>
          <div className="pt-4 border-t-2 border-white/15">
            <p className="font-bold mb-2">Key Principles</p>
            <ul className="space-y-1 ml-4 list-disc">
              <li>Honest about recognition capabilities</li>
              <li>Personal vocabulary, not universal translation</li>
              <li>User confirms before communicating</li>
              <li>Text fallback always works</li>
              <li>Accessible by default</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
