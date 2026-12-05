import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSearchParams } from 'react-router-dom';
import { useSignStore } from '../store/signStore';
import type { Sign } from '../store/signStore';
import { cameraService } from '../services/camera';
import type { CameraDevice } from '../services/camera';
import { handTrackingService } from '../services/handTracking';
import type { Landmark } from '../services/handTracking';
import { showSuccess, showError } from '../components/Toaster';
import {
  recognizeGesture,
  evaluateVocabulary,
  validateTrainingSample,
  DEFAULT_CONFIG,
} from '../services/recognition';
import { PERSONAL_LANGUAGE_CODE, SIGN_LANGUAGES, getSignLanguage } from '../data/signLanguages';

export function MySignsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const {
    signs,
    loadSigns,
    createSign,
    updateSign,
    deleteSign,
    addSample,
    deleteSample,
    searchSigns,
  } = useSignStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingSign, setEditingSign] = useState<Sign | null>(null);
  const [selectedSign, setSelectedSign] = useState<Sign | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingProgress, setRecordingProgress] = useState(0);
  const [recordingFrames, setRecordingFrames] = useState<Landmark[][]>([]);
  const recordingFramesRef = useRef<Landmark[][]>([]);
  const recentFramesRef = useRef<Landmark[][]>([]);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [showCameraSelect, setShowCameraSelect] = useState(false);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [trainingMode, setTrainingMode] = useState<'create' | 'add-sample' | 'test'>('create');
  const [testResult, setTestResult] = useState<{
    label: string;
    confidence: 'high' | 'low' | 'unknown';
    meaning: string;
    isTarget: boolean;
  } | null>(null);
  const [evaluation, setEvaluation] = useState<ReturnType<typeof evaluateVocabulary> | null>(null);

  // Form state
  const [formData, setFormData] = useState({
    label: '',
    meaning: '',
    category: 'general',
    languageCode: SIGN_LANGUAGES.some((language) => language.code === searchParams.get('language'))
      ? searchParams.get('language')!
      : PERSONAL_LANGUAGE_CODE,
  });

  // Load signs on mount
  useEffect(() => {
    loadSigns();
  }, [loadSigns]);

  useEffect(() => {
    if (!selectedSign) return;
    const latest = signs.find((sign) => sign.id === selectedSign.id);
    if (latest && latest !== selectedSign) setSelectedSign(latest);
  }, [signs, selectedSign]);

  // Camera setup
  useEffect(() => {
    const unsubscribe = cameraService.subscribe((state) => {
      if (state.error) {
        setCameraError(state.error);
      }
      if (videoRef.current) {
        videoRef.current.srcObject = state.stream;
      }
    });

    cameraService.getDevices().then(setDevices);
    cameraService.start();

    return () => {
      unsubscribe();
      cameraService.stop();
    };
  }, []);

  // The camera preview only exists after a sign is selected. Start tracking
  // when that video mounts, otherwise the first effect runs with a null ref.
  useEffect(() => {
    const video = videoRef.current;
    if (!selectedSign || !video) {
      handTrackingService.stop();
      return;
    }

    const cameraState = cameraService.getState();
    if (cameraState.stream) video.srcObject = cameraState.stream;
    recentFramesRef.current = [];

    const unsubscribe = handTrackingService.subscribe((state) => {
      const hand = state.result?.hands[0];
      if (hand) {
        recentFramesRef.current = [
          ...recentFramesRef.current,
          hand.landmarks.map(({ x, y, z }) => ({ x, y, z })),
        ].slice(-60);
      }
      if (canvasRef.current && videoRef.current) {
        handTrackingService.drawLandmarks(canvasRef.current, videoRef.current);
      }
    });

    handTrackingService.initialize().then((ready) => {
      if (!ready) {
        setCameraError('Hand tracking could not load. Check your internet connection and refresh.');
        return;
      }
      if (videoRef.current) void handTrackingService.start(videoRef.current);
    });

    return () => {
      unsubscribe();
      handTrackingService.stop();
    };
  }, [selectedSign?.id]);

  // Recording loop
  useEffect(() => {
    if (!isRecording) return;

    const interval = setInterval(() => {
      const state = handTrackingService.getState();
      if (state.result && state.result.hands.length > 0) {
        const landmarks = state.result.hands[0].landmarks.map(({ x, y, z }) => ({ x, y, z }));
        const next = [...recordingFramesRef.current, landmarks];
        recordingFramesRef.current = next;
        setRecordingFrames(next);
        setRecordingProgress((prev) => Math.min(100, prev + 2));
      }
    }, 100);

    // Auto-stop after ~3 seconds (30 frames at 10fps)
    const timeout = setTimeout(() => {
      stopRecording();
    }, 3000);

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [isRecording]);

  const filteredSigns = searchQuery ? searchSigns(searchQuery) : signs;

  // Handlers
  const handleCreateSign = async () => {
    if (!formData.label.trim() || !formData.meaning.trim()) {
      showError('Please enter both label and meaning');
      return;
    }

    try {
      const newSign = await createSign(
        formData.label,
        formData.meaning,
        formData.category,
        formData.languageCode
      );
      setShowCreateModal(false);
      setFormData({
        label: '',
        meaning: '',
        category: 'general',
        languageCode: searchParams.get('language') || PERSONAL_LANGUAGE_CODE,
      });
      setSelectedSign(newSign);
      setTrainingMode('add-sample');
      showSuccess(`Created sign "${newSign.label}"`);
    } catch {
      showError('Failed to create sign');
    }
  };

  const handleUpdateSign = async () => {
    if (!editingSign || !formData.label.trim() || !formData.meaning.trim()) return;

    try {
      await updateSign(editingSign.id, {
        label: formData.label,
        meaning: formData.meaning,
        category: formData.category,
        languageCode: formData.languageCode,
      });
      setEditingSign(null);
      setFormData({
        label: '',
        meaning: '',
        category: 'general',
        languageCode: searchParams.get('language') || PERSONAL_LANGUAGE_CODE,
      });
      showSuccess('Sign updated');
    } catch {
      showError('Failed to update sign');
    }
  };

  const handleDeleteSign = async (sign: Sign) => {
    if (!window.confirm(`Delete "${sign.label}" and all its samples?`)) return;

    try {
      await deleteSign(sign.id);
      if (selectedSign?.id === sign.id) {
        setSelectedSign(null);
      }
      showSuccess('Sign deleted');
    } catch {
      showError('Failed to delete sign');
    }
  };

  const handleStartRecording = () => {
    if (!selectedSign) return;
    recordingFramesRef.current = [];
    setRecordingFrames([]);
    setRecordingProgress(0);
    setIsRecording(true);
  };

  const stopRecording = async () => {
    const frames = recordingFramesRef.current;
    if (!selectedSign || frames.length === 0) {
      if (selectedSign) showError('No hand was recorded. Keep your hand visible and try again.');
      setIsRecording(false);
      recordingFramesRef.current = [];
      setRecordingFrames([]);
      setRecordingProgress(0);
      return;
    }

    // Validate the training sample
    const validation = validateTrainingSample(frames);
    if (!validation.valid) {
      showError(`Recording issue: ${validation.issues.join(', ')}`);
      setIsRecording(false);
      recordingFramesRef.current = [];
      setRecordingFrames([]);
      setRecordingProgress(0);
      return;
    }

    try {
      const duration = frames.length * 0.1; // ~10fps
      await addSample(selectedSign.id, frames, duration);
      setSelectedSign((prev) => (prev ? { ...prev, sampleCount: prev.sampleCount + 1 } : null));
      showSuccess(`Recorded sample (${frames.length} frames)`);
    } catch {
      showError('Failed to save sample');
    } finally {
      setIsRecording(false);
      recordingFramesRef.current = [];
      setRecordingFrames([]);
      setRecordingProgress(0);
    }
  };

  const handleDeleteSample = async (signId: string, sampleId: string) => {
    if (!window.confirm('Delete this sample?')) return;

    try {
      await deleteSample(signId, sampleId);
      setSelectedSign((prev) => (prev ? { ...prev, sampleCount: prev.sampleCount - 1 } : null));
      showSuccess('Sample deleted');
    } catch {
      showError('Failed to delete sample');
    }
  };

  const handleEditSign = (sign: Sign) => {
    setEditingSign(sign);
    setFormData({
      label: sign.label,
      meaning: sign.meaning,
      category: sign.category,
      languageCode: sign.languageCode || PERSONAL_LANGUAGE_CODE,
    });
  };

  const handleCancelEdit = () => {
    setEditingSign(null);
    setFormData({
      label: '',
      meaning: '',
      category: 'general',
      languageCode: searchParams.get('language') || PERSONAL_LANGUAGE_CODE,
    });
  };

  const handleAddSample = (sign: Sign) => {
    setSelectedSign(sign);
    setTrainingMode('add-sample');
  };

  const handleTestSign = (sign: Sign) => {
    setSelectedSign(sign);
    setTrainingMode('test');
    setTestResult(null);
  };

  const handleRunTest = () => {
    if (!selectedSign || selectedSign.samples.length < DEFAULT_CONFIG.minSamples) {
      showError(`Record at least ${DEFAULT_CONFIG.minSamples} samples for this sign first.`);
      return;
    }

    const trainedSigns = signs.filter((sign) => sign.samples.length >= DEFAULT_CONFIG.minSamples);
    if (trainedSigns.length < 2) {
      showError(
        `Train at least two different signs with ${DEFAULT_CONFIG.minSamples}+ samples each to test false matches.`
      );
      return;
    }

    const frames = recentFramesRef.current;
    if (frames.length < 5) {
      showError('Keep your hand in view for a moment, then test again.');
      return;
    }

    const templates = trainedSigns.map((sign) => ({
      id: sign.id,
      label: sign.label,
      meaning: sign.meaning,
      samples: sign.samples.map((sample) => ({
        frames: sample.landmarks,
        duration: sample.duration,
        timestamp: sample.timestamp,
      })),
    }));

    const result = recognizeGesture(frames, templates, DEFAULT_CONFIG);
    setTestResult({
      label: result.label,
      confidence: result.confidence,
      meaning: result.meaning,
      isTarget: result.signId === selectedSign.id,
    });
  };

  const handleEvaluateVocabulary = () => {
    const templates = signs
      .filter((sign) => sign.samples.length >= 2)
      .map((sign) => ({
        id: sign.id,
        label: sign.label,
        meaning: sign.meaning,
        samples: sign.samples.map((sample) => ({
          frames: sample.landmarks,
          duration: sample.duration,
          timestamp: sample.timestamp,
        })),
      }));

    if (templates.length < 2) {
      showError(
        'For an internal check, train at least two different signs with two or more samples each.'
      );
      return;
    }

    setEvaluation(evaluateVocabulary(templates, DEFAULT_CONFIG));
  };

  const getTrackingStatus = () => {
    const state = handTrackingService.getState();
    switch (state.state) {
      case 'tracking':
        return {
          label: 'Tracking',
          className: 'status-active',
          detail: `${state.fps} FPS • ${state.result?.hands.length || 0} hand(s)`,
        };
      case 'lost':
        return {
          label: 'No hands detected',
          className: 'status-warning',
          detail: 'Position hands in view',
        };
      case 'initializing':
        return {
          label: 'Initializing...',
          className: 'status-warning',
          detail: 'Loading hand tracking model',
        };
      case 'error':
        return {
          label: 'Tracking error',
          className: 'status-error',
          detail: state.error || 'Unknown error',
        };
      default:
        return { label: 'Inactive', className: 'status-inactive', detail: 'Camera not started' };
    }
  };

  const trackingStatus = getTrackingStatus();

  return (
    <div className="flex flex-col gap-6 md:h-[calc(100vh-100px)]">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-display-sm">MY SIGNS</h1>
          <p className="text-white/65 mt-1">
            Personal sign vocabulary. Train, manage, and test your gestures.
          </p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => {
            setFormData({
              label: '',
              meaning: '',
              category: 'general',
              languageCode: searchParams.get('language') || PERSONAL_LANGUAGE_CODE,
            });
            setShowCreateModal(true);
          }}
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
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          New Sign
        </button>
      </header>

      {/* Search */}
      <div className="relative max-w-md">
        <svg
          className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          type="search"
          className="input pl-10 pr-4"
          placeholder="Search signs..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Search signs"
        />
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col md:flex-row gap-6 min-h-0">
        {/* Sign List */}
        <section
          className="w-full md:w-1/2 lg:w-1/3 flex flex-col min-w-0"
          aria-labelledby="signs-heading"
        >
          <h2 id="signs-heading" className="font-display font-bold text-heading-md mb-4">
            Your Signs ({filteredSigns.length})
          </h2>

          <div className="flex-1 overflow-y-auto space-y-2">
            {filteredSigns.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-white/45 p-8 text-center">
                <svg
                  width="64"
                  height="64"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  className="mb-4"
                  aria-hidden="true"
                >
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <p className="text-body">
                  {signs.length === 0
                    ? 'No signs yet. Create your first sign to get started.'
                    : 'No signs match your search.'}
                </p>
                {signs.length === 0 && (
                  <button className="btn btn-primary mt-4" onClick={() => setShowCreateModal(true)}>
                    Create Your First Sign
                  </button>
                )}
              </div>
            ) : (
              filteredSigns.map((sign) => (
                <article
                  key={sign.id}
                  className={`card p-4 flex flex-col gap-3 ${selectedSign?.id === sign.id ? 'border-lime shadow-sharp' : 'card-hover'}`}
                  onClick={() => {
                    if (isRecording) return;
                    setSelectedSign(sign);
                    setTrainingMode('add-sample');
                  }}
                  aria-disabled={isRecording}
                  title={
                    isRecording ? 'Stop the current recording before changing signs' : undefined
                  }
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="font-display font-bold text-heading-sm truncate">
                          {sign.label}
                        </h3>
                        <span className="badge badge-outline">{sign.category}</span>
                      </div>
                      <span className="badge badge-lime mb-1">
                        {getSignLanguage(sign.languageCode)?.abbreviation || 'Shaxsiy imo'}
                      </span>
                      <p className="text-body-sm text-white/65 truncate">{sign.meaning}</p>
                      <div className="flex items-center gap-4 mt-2 text-micro text-white/45">
                        <span>
                          {sign.sampleCount} sample{sign.sampleCount !== 1 ? 's' : ''}
                        </span>
                        <span>•</span>
                        <span>{new Date(sign.updatedAt).toLocaleDateString()}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        className="btn btn-ghost btn-sm p-1.5"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditSign(sign);
                        }}
                        aria-label={`Edit ${sign.label}`}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          aria-hidden="true"
                        >
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button
                        className="btn btn-ghost btn-sm p-1.5 text-pink hover:bg-pink/10"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSign(sign);
                        }}
                        aria-label={`Delete ${sign.label}`}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          aria-hidden="true"
                        >
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                      </button>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        {/* Detail / Training Panel */}
        <section
          className={`w-full md:w-1/2 lg:w-2/3 flex-col min-w-0 ${selectedSign ? 'flex' : 'hidden md:flex'}`}
          aria-labelledby="detail-heading"
        >
          {selectedSign ? (
            <>
              {/* Camera Preview */}
              <div className="relative camera-preview mb-4" style={{ aspectRatio: '4/3' }}>
                <video
                  ref={videoRef}
                  className="camera-video"
                  autoPlay
                  playsInline
                  muted
                  aria-hidden="true"
                />
                <canvas ref={canvasRef} className="landmark-canvas" aria-hidden="true" />
                {cameraError && (
                  <div
                    className="absolute inset-0 flex items-center justify-center bg-graphite/90 p-6 text-center"
                    role="alert"
                  >
                    <p className="text-offwhite">{cameraError}</p>
                  </div>
                )}

                {/* Recording indicator */}
                {isRecording && (
                  <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
                    <div className="flex items-center gap-3 bg-void/80 backdrop-blur-sm px-4 py-2 rounded-none border-2 border-lime">
                      <div className="w-3 h-3 bg-pink rounded-full animate-pulse-sharp"></div>
                      <span className="font-mono text-body text-lime">RECORDING</span>
                      <div className="w-32 h-2 bg-void/50 rounded-none overflow-hidden">
                        <div
                          className="h-full bg-lime transition-all duration-100"
                          style={{ width: `${recordingProgress}%` }}
                        />
                      </div>
                      <span className="font-mono text-body-sm text-offwhite/70">
                        {recordingFrames.length} frames
                      </span>
                    </div>
                    <button
                      className="btn btn-destructive btn-sm"
                      onClick={stopRecording}
                      aria-label="Stop recording"
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <rect x="9" y="9" width="6" height="6" />
                      </svg>
                      Stop
                    </button>
                  </div>
                )}

                {/* Training mode tabs */}
                <div className="absolute top-4 left-4 flex gap-1 rounded-full border border-white/10 bg-black/45 p-1 backdrop-blur-xl">
                  {[
                    { mode: 'add-sample' as const, label: 'Record', icon: '●' },
                    { mode: 'test' as const, label: 'Test', icon: '▶' },
                  ].map(({ mode, label, icon }) => (
                    <button
                      key={mode}
                      className={`glass-pill px-3 py-1.5 text-caption font-medium ${
                        trainingMode === mode
                          ? 'border-green-400/50 bg-green-500/25 text-green-100'
                          : 'text-white/60 hover:text-white'
                      }`}
                      onClick={() => {
                        setTrainingMode(mode);
                        setTestResult(null);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Tracking status */}
                <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between px-4 py-2 bg-void/80 backdrop-blur-sm">
                  <div className="flex items-center gap-2 text-caption text-offwhite/80">
                    <span className={`status-dot ${trackingStatus.className}`}></span>
                    <span>{trackingStatus.detail}</span>
                  </div>
                </div>
              </div>

              {/* Sign Detail */}
              <div className="card flex-1 flex flex-col">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h2 id="detail-heading" className="font-display font-bold text-heading-lg">
                      {selectedSign.label}
                    </h2>
                    <p className="text-white/65 mt-1">{selectedSign.meaning}</p>
                    <div className="flex items-center gap-3 mt-2 text-caption text-white/45">
                      <span className="badge badge-outline">{selectedSign.category}</span>
                      <span>
                        {selectedSign.sampleCount} sample{selectedSign.sampleCount !== 1 ? 's' : ''}
                      </span>
                      <span>•</span>
                      <span>Created {new Date(selectedSign.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      className="btn btn-primary"
                      onClick={() => navigate('/talk')}
                      disabled={selectedSign.sampleCount === 0}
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
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                      </svg>
                      Test in Talk
                    </button>
                  </div>
                </div>

                {/* Samples / Test Panel */}
                <div className="flex-1 overflow-y-auto">
                  {trainingMode === 'add-sample' ? (
                    <>
                      <h3 className="font-display font-bold text-heading-sm mb-4">
                        Training Samples
                      </h3>

                      {selectedSign.samples.length === 0 ? (
                        <div className="text-center py-12 text-white/45 border-2 border-white/15 rounded-none">
                          <svg
                            width="48"
                            height="48"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            className="mx-auto mb-3"
                            aria-hidden="true"
                          >
                            <circle cx="12" cy="12" r="10" />
                            <path d="M12 6v6l4 2" />
                          </svg>
                          <p className="text-body mb-4">No training samples yet</p>
                          <p className="text-body-sm mb-6">
                            Record 5+ samples for better recognition. Vary hand position, angle, and
                            speed.
                          </p>
                          <button
                            className="btn btn-accent"
                            onClick={handleStartRecording}
                            disabled={isRecording}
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
                              <circle cx="12" cy="12" r="10" />
                              <rect x="9" y="9" width="6" height="6" />
                            </svg>
                            Record First Sample
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {selectedSign.samples.map((sample) => (
                            <div key={sample.id} className="card p-3 relative group">
                              <div className="text-center">
                                <div className="font-mono text-heading-sm text-lime">
                                  {sample.landmarks.length} frames
                                </div>
                                <div className="text-caption text-white/45">
                                  {Math.round(sample.duration * 10) / 10}s
                                </div>
                                <div className="text-micro text-white/35 mt-1">
                                  {new Date(sample.timestamp).toLocaleString()}
                                </div>
                              </div>
                              <button
                                className="absolute top-2 right-2 btn btn-ghost btn-sm p-1 opacity-0 group-hover:opacity-100 text-pink hover:bg-pink/10 transition-opacity"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteSample(selectedSign.id, sample.id);
                                }}
                                aria-label="Delete sample"
                              >
                                <svg
                                  width="14"
                                  height="14"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.5"
                                  aria-hidden="true"
                                >
                                  <line x1="18" y1="6" x2="6" y2="18" />
                                  <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                              </button>
                            </div>
                          ))}
                          <button
                            className="btn btn-outline col-span-3"
                            onClick={handleStartRecording}
                            disabled={isRecording}
                          >
                            {isRecording ? (
                              <>
                                <span className="spinner spinner-sm"></span>
                                Recording...
                              </>
                            ) : (
                              <>
                                <svg
                                  width="18"
                                  height="18"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.5"
                                  aria-hidden="true"
                                >
                                  <circle cx="12" cy="12" r="10" />
                                  <rect x="9" y="9" width="6" height="6" />
                                </svg>
                                Record Another Sample
                              </>
                            )}
                          </button>
                        </div>
                      )}

                      {/* Guidance */}
                      <div className="mt-4 p-4 bg-graphite/20 border-2 border-white/15">
                        <h4 className="font-display font-bold text-heading-sm mb-2">
                          Training Tips
                        </h4>
                        <ul className="space-y-1 text-body-sm text-white/65">
                          <li>• Record 5+ samples per sign for reliable recognition</li>
                          <li>• Vary hand position, distance, and angle</li>
                          <li>• Perform the sign at natural speed</li>
                          <li>• Ensure good lighting and clear background</li>
                          <li>• Keep hand fully visible in camera frame</li>
                        </ul>
                      </div>
                    </>
                  ) : (
                    // Test mode
                    <>
                      <h3 className="font-display font-bold text-heading-sm mb-4">
                        Test Recognition
                      </h3>
                      <div className="card p-6 text-center">
                        <p className="text-body text-white/65 mb-6">
                          Perform the sign in front of the camera, then press Test
                        </p>
                        <button
                          className="btn btn-primary btn-lg mb-4"
                          onClick={handleRunTest}
                          disabled={selectedSign.samples.length < DEFAULT_CONFIG.minSamples}
                        >
                          <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            aria-hidden="true"
                          >
                            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                          </svg>
                          Test Now
                        </button>

                        {testResult && (
                          <div
                            className={`mt-6 p-4 rounded-none border-2 ${
                              testResult.isTarget && testResult.confidence === 'high'
                                ? 'border-lime bg-lime/10'
                                : testResult.isTarget && testResult.confidence === 'low'
                                  ? 'border-yellow-400 bg-yellow-400/10'
                                  : 'border-pink bg-pink/10'
                            }`}
                          >
                            <div className="font-display font-bold text-heading-lg mb-2">
                              {testResult.isTarget && testResult.confidence === 'high'
                                ? '✓ Target sign recognized'
                                : testResult.label && !testResult.isTarget
                                  ? '✗ Different sign matched'
                                  : testResult.confidence === 'low'
                                    ? '? Possible Match'
                                    : '✗ Not Recognized'}
                            </div>
                            <div className="font-display font-bold text-heading-md mb-2">
                              {testResult.label || '—'}
                            </div>
                            <div className="text-body-sm text-white/55">{testResult.meaning}</div>
                          </div>
                        )}

                        <div className="mt-6 border-t border-white/10 pt-5">
                          <button className="btn btn-outline" onClick={handleEvaluateVocabulary}>
                            Check Saved Samples
                          </button>
                          <p className="text-caption text-white/45 mt-2">
                            Each saved recording is checked against the other recordings.
                          </p>
                          {evaluation && (
                            <div
                              className="mt-4 p-4 rounded-2xl border border-white/10 bg-white/60 text-left"
                              aria-live="polite"
                            >
                              <div className="flex items-end justify-between gap-4">
                                <div>
                                  <div className="text-caption text-white/45">
                                    SAVED-SAMPLE CONSISTENCY
                                  </div>
                                  <strong className="font-display text-heading-lg">
                                    {evaluation.accuracyPercent}%
                                  </strong>
                                </div>
                                <span className="text-caption text-white/45">
                                  {evaluation.correctSamples}/{evaluation.testedSamples} examples ·{' '}
                                  {evaluation.classes} signs
                                </span>
                              </div>
                              <div className="mt-3 space-y-1">
                                {evaluation.perSign.map((row) => (
                                  <div
                                    key={row.signId}
                                    className="flex justify-between gap-3 text-caption"
                                  >
                                    <span>{row.label}</span>
                                    <span>
                                      {row.correct}/{row.tested} · {row.accuracyPercent}%
                                    </span>
                                  </div>
                                ))}
                              </div>
                              <p className="text-micro text-white/45 mt-3">
                                This checks consistency among saved samples. It is not real-world or
                                new-signer accuracy.
                              </p>
                            </div>
                          )}
                        </div>

                        <p className="text-caption text-white/45 mt-4">
                          Compare against at least two signs, each with {DEFAULT_CONFIG.minSamples}+
                          samples. Selected sign: {selectedSign.sampleCount}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="card flex-1 flex flex-col items-center justify-center text-center">
              <svg
                width="96"
                height="96"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="text-white/15 mb-6"
                aria-hidden="true"
              >
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <h2 className="font-display font-bold text-heading-lg mb-2">Select a Sign</h2>
              <p className="text-white/65 mb-6 max-w-sm">
                Choose a sign from the list to view details, record training samples, or test
                recognition.
              </p>
              <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Create New Sign
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Create/Edit Modal */}
      {(showCreateModal || editingSign) && (
        <div
          className="modal-overlay"
          onClick={() => {
            setShowCreateModal(false);
            setEditingSign(null);
            setFormData({
              label: '',
              meaning: '',
              category: 'general',
              languageCode: searchParams.get('language') || PERSONAL_LANGUAGE_CODE,
            });
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 id="modal-title" className="font-display font-bold text-heading-md mb-6">
              {editingSign ? 'Edit Sign' : 'Create New Sign'}
            </h3>

            <div className="space-y-4">
              <div>
                <label htmlFor="sign-label" className="label">
                  Label <span className="text-pink">*</span>
                </label>
                <input
                  id="sign-label"
                  type="text"
                  className="input"
                  value={formData.label}
                  onChange={(e) => setFormData((prev) => ({ ...prev, label: e.target.value }))}
                  placeholder="e.g., Hello, Thank you, Help"
                  maxLength={50}
                  autoFocus
                />
              </div>

              <div>
                <label htmlFor="sign-meaning" className="label">
                  Meaning <span className="text-pink">*</span>
                </label>
                <input
                  id="sign-meaning"
                  type="text"
                  className="input"
                  value={formData.meaning}
                  onChange={(e) => setFormData((prev) => ({ ...prev, meaning: e.target.value }))}
                  placeholder="What this sign communicates"
                  maxLength={100}
                />
              </div>

              <div>
                <label htmlFor="sign-language" className="label">
                  Imo tili
                </label>
                <select
                  id="sign-language"
                  className="input"
                  value={formData.languageCode}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, languageCode: e.target.value }))
                  }
                >
                  <option value={PERSONAL_LANGUAGE_CODE}>Shaxsiy imo (til belgilanmagan)</option>
                  {SIGN_LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.abbreviation} — {language.name}
                    </option>
                  ))}
                </select>
                <p className="text-micro text-white/50 mt-1">
                  Bu tanlov yozuvni shu til bilan belgilaydi; tayyor imo tarjimasini yuklamaydi.
                </p>
              </div>

              <div>
                <label htmlFor="sign-category" className="label">
                  Category
                </label>
                <select
                  id="sign-category"
                  className="input"
                  value={formData.category}
                  onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                >
                  <option value="general">General</option>
                  <option value="greeting">Greeting</option>
                  <option value="help">Help</option>
                  <option value="medical">Medical</option>
                  <option value="emergency">Emergency</option>
                  <option value="food">Food</option>
                  <option value="travel">Travel</option>
                  <option value="feelings">Feelings</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6 pt-4 border-t-2 border-white/15">
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingSign(null);
                  setFormData({
                    label: '',
                    meaning: '',
                    category: 'general',
                    languageCode: searchParams.get('language') || PERSONAL_LANGUAGE_CODE,
                  });
                }}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={editingSign ? handleUpdateSign : handleCreateSign}
                disabled={!formData.label.trim() || !formData.meaning.trim()}
              >
                {editingSign ? 'Save Changes' : 'Create Sign'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Camera Select Modal */}
      {showCameraSelect && (
        <div
          className="modal-overlay"
          onClick={() => setShowCameraSelect(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="camera-select-title"
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 id="camera-select-title" className="font-display font-bold text-heading-md mb-4">
              Select Camera
            </h3>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {devices.map((device) => (
                <button
                  key={device.deviceId}
                  className="glass-pill w-full text-left p-3 text-white/90 hover:text-white"
                  onClick={() => {
                    cameraService.start(device.deviceId);
                    setShowCameraSelect(false);
                  }}
                >
                  <span className="font-medium">{device.label}</span>
                  <span className="text-micro text-white/50 ml-2">
                    {device.deviceId.slice(0, 12)}...
                  </span>
                </button>
              ))}
              {devices.length === 0 && (
                <p className="text-white/45 text-center py-4">No cameras found</p>
              )}
            </div>
            <button
              className="btn btn-ghost w-full mt-4"
              onClick={() => setShowCameraSelect(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
