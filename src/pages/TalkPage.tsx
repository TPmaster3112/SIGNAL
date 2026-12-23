import { useMemo, useEffect, useRef, useState, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { cameraService } from '../services/camera';
import type { CameraDevice } from '../services/camera';
import { handTrackingService } from '../services/handTracking';
import type { HandTrackingResult } from '../services/handTracking';
import type { Landmark } from '../services/handTracking';
import { getSpeechLanguageOptions, speechService } from '../services/speech';
import { useSignStore } from '../store/signStore';
import { runPersonalJob } from '../services/personalWorker';
import { buildSignTemplates, personalFrame, personalConfig } from '../services/recognition';
import { showSuccess, showError, showInfo } from '../components/Toaster';
import {
  PERSONAL_LANGUAGE_CODE, SIGN_LANGUAGES, PERSONAL_UZSL_MODE, personalLanguageForMode, personalSignsForMode,
} from '../data/signLanguages';
import { uzslDisplayName, type UzslPrediction } from '../services/uzslInference';
import { useUzslSession } from '../hooks/useUzslSession';
import { UzslSessionControls } from '../components/UzslSessionControls';
import {
  uzslGestureHistory,
  type UzslRecognitionMode,
  type RecognizedUzslGesture,
} from '../services/uzslGestureHistory';
import type { LoadedModel } from '../types/pretrainedModels';
import {
  modelRegistry,
  getModelsForLanguage,
  type PretrainedModelConfig,
} from '../services/modelRegistry';

export function TalkPage() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [showCameraSelect, setShowCameraSelect] = useState(false);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [composedText, setComposedText] = useState('');
  const [recognitionResult, setRecognitionResult] = useState<{
    text: string;
    confidence: 'high' | 'low' | 'unknown';
    signId: string | null;
    meaning: string;
    confidenceScore?: number;
    singleTemplate?: boolean;
  } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastSpoken, setLastSpoken] = useState<string>('');
  const [recordingFrames, setRecordingFrames] = useState<Landmark[][]>([]);
  const [isRecordingGesture, setIsRecordingGesture] = useState(false);
  const [gestureBuffer, setGestureBuffer] = useState<Landmark[][]>([]);
  const lastPersonalFrame = useRef({ time: -Infinity, side: '' });
  const pendingPersonal = useRef<AbortController | null>(null);
  const [personalCamera, setPersonalCamera] = useState(false);
  const [recognitionConfig] = useState(personalConfig);
  const [trackingSnapshot, setTrackingSnapshot] = useState<HandTrackingResult | null>(null);
  const [speechSnapshot, setSpeechSnapshot] = useState(speechService.getState());
  const location = useLocation();
  const [activeLanguageCode, setActiveLanguageCode] = useState<string>(() =>
    location.state?.personal !== true ? 'uzsl' : location.state?.languageCode === 'uzsl' ? PERSONAL_UZSL_MODE : 'all');
  const [mirrorPreview, setMirrorPreview] = useState(() => {
    try {
      return localStorage.getItem('signal-camera-mirror') === 'true';
    } catch {
      return false;
    }
  });
  const [cameraActive, setCameraActive] = useState(false);
  const [recognizedGestures, setRecognizedGestures] = useState<RecognizedUzslGesture[]>(() =>
    uzslGestureHistory.getHistory()
  );
  const [uzslGestureReady, setUzslGestureReady] = useState(() => uzslGestureHistory.isReady());
  const [uzslRecognitionMode, setUzslRecognitionMode] = useState<UzslRecognitionMode>(() => {
    try {
      return localStorage.getItem('signal-uzsl-recognition-mode') === 'continuous-manual'
        ? 'continuous-manual'
        : 'isolated';
    } catch {
      return 'isolated';
    }
  });
  const [uzslCandidate, setUzslCandidate] = useState<{ prediction: string; confidence: number } | null>(null);
  const [uzslAwaitingRelease, setUzslAwaitingRelease] = useState(() => uzslGestureHistory.requiresReleaseAfterClear());

  const loadedModelRef = useRef<LoadedModel>();
  const [pretrainedModelId, setPretrainedModelId] = useState<string | null>(() => {
    if (location.state?.personal === true) return null;
    try {
      const saved = localStorage.getItem('signal-pretrained-model');
      return getModelsForLanguage(activeLanguageCode).some(model => model.enabled && model.id === saved) ? saved : null;
    } catch {
      return null;
    }
  });
  const [pretrainedModelState, setPretrainedModelState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [pretrainedModelError, setPretrainedModelError] = useState<string | null>(null);
  const [availablePretrainedModels, setAvailablePretrainedModels] = useState<
    PretrainedModelConfig[]
  >([]);

  const { signs, loadSigns } = useSignStore();
  const recognizedSentence = uzslGestureHistory.getSentence(uzslDisplayName);

  useEffect(() => {
    void loadSigns();
  }, [loadSigns]);

  const observeUzsl = useCallback((result: UzslPrediction) => {
    const update = uzslGestureHistory.observe(result);
    setUzslGestureReady(update.ready);
    setUzslCandidate(update.candidate);
    setUzslAwaitingRelease(update.awaitingRelease);
    if (update.accepted) setRecognizedGestures(uzslGestureHistory.getHistory());
  }, []);
  const session = useUzslSession(observeUzsl);
  const { state: uzslModelState, sendFrame, stop: stopUzsl } = session;
  const endCapture = useCallback(() => {
    setShowCameraSelect(false);
    setPersonalCamera(false);
    stopUzsl();
  }, [stopUzsl]);
  const cameraRequested = activeLanguageCode !== 'uzsl' ? personalCamera : session.mode === 'server' ||
    (session.mode === 'browser' && uzslModelState === 'ready');

  useEffect(() => {
    if (uzslModelState !== 'ready') setUzslCandidate(uzslGestureHistory.resetPending());
  }, [uzslModelState]);

  useEffect(() => {
    uzslGestureHistory.setMode(uzslRecognitionMode);
    setUzslGestureReady(uzslGestureHistory.isReady());
    setUzslCandidate(uzslGestureHistory.getCandidate());
    setUzslAwaitingRelease(uzslGestureHistory.requiresReleaseAfterClear());
  }, [uzslRecognitionMode]);

  useEffect(() => {
    if (activeLanguageCode !== 'uzsl' || !trackingSnapshot?.signVector || !cameraActive) return;
    sendFrame(trackingSnapshot.signVector, trackingSnapshot.hands.length >= 2);
  }, [activeLanguageCode, cameraActive, trackingSnapshot, sendFrame]);

  useEffect(() => {
    if (!cameraRequested) return;
    let active = true;
    const ended = () => {
      if (!active) return;
      endCapture();
      showError('Kamera uzildi. Qaytadan yoqing.');
    };
    const unsubscribe = cameraService.subscribe((state) => {
      setCameraActive(state.isActive);
      setCameraError(state.error);
      if (videoRef.current) videoRef.current.srcObject = state.stream;
      state.stream?.getVideoTracks()[0]?.addEventListener('ended', ended, { once: true });
    });
    void cameraService.start().then(() => cameraService.getDevices()).then((cameras) => {
      if (active) setDevices(cameras.filter(device => device.deviceId));
    });
    return () => {
      active = false;
      unsubscribe();
      cameraService.stop();
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraActive(false);
      setCameraError(null);
      setShowCameraSelect(false);
      setTrackingSnapshot(null);
    };
  }, [cameraRequested, endCapture]);

  useEffect(() => {
    if (!cameraRequested || !cameraActive || !videoRef.current) return;
    let active = true;
    const unsubscribe = handTrackingService.subscribe((state) => {
      if (!active) return;
      if (state.state === 'error') {
        endCapture();
        showError('Qo‘llarni kuzatish to‘xtadi. Ulanishni tekshirib, qayta yoqing.');
        return;
      }
      setTrackingSnapshot(state.result);
      if (canvasRef.current && videoRef.current) {
        handTrackingService.drawLandmarks(canvasRef.current, videoRef.current);
      }
    });
    void handTrackingService.start(videoRef.current).then(ready => {
      if (active && !ready) endCapture();
    });
    return () => {
      active = false;
      unsubscribe();
      handTrackingService.stop();
      setTrackingSnapshot(null);
    };
  }, [cameraRequested, cameraActive, endCapture]);

  // Speech service
  useEffect(() => {
    const unsubscribe = speechService.subscribe(setSpeechSnapshot);
    return unsubscribe;
  }, []);

  // Update available pretrained models when language changes
  useEffect(() => {
    const models = activeLanguageCode === PERSONAL_UZSL_MODE ? [] : getModelsForLanguage(activeLanguageCode);
    setAvailablePretrainedModels(models);
    if (pretrainedModelId && !models.some((m) => m.id === pretrainedModelId)) {
      setPretrainedModelId(null);
      try {
        localStorage.removeItem('signal-pretrained-model');
      } catch {}
    }
  }, [activeLanguageCode, pretrainedModelId]);

  // Load/unload pretrained model
  useEffect(() => {
    let mounted = true;
    let currentModel: LoadedModel | undefined;

    const loadModel = async () => {
      if (!pretrainedModelId) {
        setPretrainedModelState('idle');
        setPretrainedModelError(null);
        return;
      }

      const modelConfig = modelRegistry.getModel(pretrainedModelId);
      if (!modelConfig || !modelConfig.enabled) {
        setPretrainedModelError('Model topilmadi yoki faol emas');
        setPretrainedModelState('error');
        return;
      }

      if (!modelConfig.modelUrl) {
        setPretrainedModelError('Model URL kiritilmagan. Sozlamalardan model yuklang.');
        setPretrainedModelState('error');
        return;
      }

      setPretrainedModelState('loading');
      setPretrainedModelError(null);

      try {
        const { modelLoaderService } = await import('../services/modelLoader');
        if (!mounted) return;
        const loaded = await modelLoaderService.loadModel(modelConfig);
        if (!mounted) {
          await loaded.dispose();
          return;
        }
        currentModel = loaded;
        loadedModelRef.current = loaded;
        setPretrainedModelState('ready');
      } catch (error) {
        if (!mounted) return;
        setPretrainedModelError(error instanceof Error ? error.message : 'Model yuklanmadi');
        setPretrainedModelState('error');
      }
    };

    loadModel();

    return () => {
      mounted = false;
      if (currentModel) {
        loadedModelRef.current = undefined;
        void currentModel.dispose();
      }
    };
  }, [pretrainedModelId]);

  // Pretrained model prediction loop
  useEffect(() => {
    if (pretrainedModelState !== 'ready' || !pretrainedModelId || !trackingSnapshot) return;

    const modelConfig = modelRegistry.getModel(pretrainedModelId);
    if (!modelConfig) return;

    const loadedModel = loadedModelRef.current;
    if (!loadedModel || loadedModel.config.id !== pretrainedModelId) return;

    let frameId: number;
    let lastPredictionTime = 0;
    const predictionInterval = 500;

    const predictLoop = async () => {
      if (pretrainedModelState !== 'ready' || !trackingSnapshot) return;

      const now = Date.now();
      if (now - lastPredictionTime < predictionInterval) {
        frameId = requestAnimationFrame(predictLoop);
        return;
      }

      const hasBothHands = trackingSnapshot.hands.length >= 2;
      if (modelConfig.requiresBothHands && !hasBothHands) {
        frameId = requestAnimationFrame(predictLoop);
        return;
      }

      let input: any;
      if (modelConfig.input.type === 'landmarks') {
        const landmarks = trackingSnapshot.signVector;
        if (!landmarks) {
          frameId = requestAnimationFrame(predictLoop);
          return;
        }
        input = landmarks;
      } else {
        frameId = requestAnimationFrame(predictLoop);
        return;
      }

      try {
        const prediction = await loadedModel.predict(input);
        lastPredictionTime = now;

        if (
          prediction.label &&
          prediction.label !== 'unknown' &&
          prediction.confidence >= (modelConfig.output.confidenceThreshold || 0.5)
        ) {
          setRecognitionResult({
            text: prediction.label,
            confidence: prediction.confidence >= 0.75 ? 'high' : 'low',
            signId: null,
            meaning: prediction.label,
            confidenceScore: prediction.confidence,
          });
        }
      } catch (error) {
        console.error('Pretrained model prediction error:', error);
      }

      frameId = requestAnimationFrame(predictLoop);
    };

    frameId = requestAnimationFrame(predictLoop);

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [pretrainedModelState, pretrainedModelId, trackingSnapshot]);

  // Build templates from signs
  const activeSigns = useMemo(() => personalSignsForMode(signs, activeLanguageCode), [signs, activeLanguageCode]);
  const templates = useMemo(() => buildSignTemplates(activeSigns), [activeSigns]);
  const trainedTemplateCount = templates.filter(
    (template) => template.samples.length >= recognitionConfig.minSamples
  ).length;

  useEffect(() => {
    if (!personalCamera) return;
    const stop = () => setPersonalCamera(false);
    const hide = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', stop);
    };
  }, [personalCamera]);

  useEffect(() => {
    setGestureBuffer([]);
    setIsProcessing(false);
    setRecognitionResult(null);
    lastPersonalFrame.current = { time: -Infinity, side: '' };
    return () => {
      pendingPersonal.current?.abort();
      pendingPersonal.current = null;
    };
  }, [activeLanguageCode, pretrainedModelId, personalCamera, cameraActive, templates]);

  const performRecognition = useCallback(
    (frames: Landmark[][]) => {
      if (frames.length < 5 || !personalCamera || !cameraActive || pretrainedModelId ||
          activeLanguageCode === 'uzsl' || pendingPersonal.current !== null) return;
      if (templates.length === 0) {
        setRecognitionResult({
          text: '',
          confidence: 'unknown',
          signId: null,
          meaning: 'Bu tilda o‘rgatilgan imo yo‘q. Avval “Imolarim”da yozib o‘rgating.',
        });
        return;
      }

      setIsProcessing(true);

      const task = new AbortController();
      pendingPersonal.current = task;
      void runPersonalJob({ kind: 'recognize', frames, templates, config: recognitionConfig }, task.signal).then(result => {
        if (task.signal.aborted || document.hidden) return;
        const meaning = result.meaning.startsWith('Need ')
          ? `Tanish uchun har bir imoga kamida ${recognitionConfig.minSamples} ta namuna kerak.`
          : result.meaning === "I don't recognize this sign"
            ? 'Bu imo tanlangan lug‘atda topilmadi.'
            : result.meaning === 'No valid training samples found'
              ? 'Yaroqli yozuv topilmadi. Namunalarni qayta yozib ko‘ring.'
              : result.meaning;
        setRecognitionResult({
          text: result.label,
          confidence: result.confidence,
          signId: result.signId,
          singleTemplate: !!result.signId && result.allScores.length === 1,
          meaning,
        });
      }).catch(() => {
        if (!task.signal.aborted) showError('Imoni tekshirish tugallanmadi. Qayta urinib ko‘ring.');
      }).finally(() => {
        if (pendingPersonal.current === task) {
          pendingPersonal.current = null;
          setIsProcessing(false);
        }
      });
    },
    [templates, recognitionConfig, personalCamera, cameraActive, pretrainedModelId, activeLanguageCode]
  );

  // Personal recordings use at most 10 fresh samples per second. Do not mix
  // hand counts, switch wrists in flight, or override a candidate awaiting confirmation.
  useEffect(() => {
    if (!personalCamera || !cameraActive || activeLanguageCode === 'uzsl' || pretrainedModelId ||
        !trackingSnapshot || document.hidden || isProcessing || recognitionResult || !trainedTemplateCount) return;
    const { timestamp, hands } = trackingSnapshot;
    const last = lastPersonalFrame.current;
    if (timestamp - last.time < 100) return;
    const frame = personalFrame(hands);
    const side = frame ? (frame.length === 42 ? 'both' : hands[0].handedness) : '';
    lastPersonalFrame.current = { time: timestamp, side };
    if (!frame) {
      if (gestureBuffer.length >= 8) performRecognition(gestureBuffer);
      if (gestureBuffer.length) setGestureBuffer([]);
      return;
    }
    const next = side === last.side && timestamp - last.time < 500 ? [...gestureBuffer, frame] : [frame];
    setGestureBuffer(next);
    if (next.length === 30) performRecognition(next);
  }, [trackingSnapshot]);

  // Handle camera device change
  const handleDeviceChange = (deviceId: string) => {
    if (!cameraRequested || document.hidden) return;
    cameraService.setPreferredDevice(deviceId);
    // Never mix cameras in one recognition window or continue sending
    // a new device's coordinates under an earlier server session.
    endCapture();
    showInfo('Kamera tanlandi. Boshlash uchun kamerani qayta yoqing.');
  };

  // Confirm recognition
  const confirmRecognition = () => {
    if (recognitionResult && recognitionResult.confidence !== 'unknown') {
      const phrase = recognitionResult.meaning.trim() || recognitionResult.text.trim();
      if (!phrase) return;
      setComposedText((prev) => (prev ? `${prev} ${phrase}` : phrase));
      setRecognitionResult(null);
      setGestureBuffer([]);
    }
  };

  const recognizeCurrentGesture = () => {
    if (
      templates.length === 0 ||
      !templates.some((template) => template.samples.length >= recognitionConfig.minSamples)
    ) {
      showInfo(`Avval Imolarim bo‘limida shu til uchun imo yarating va kamida ${recognitionConfig.minSamples} ta namuna yozing.`);
      return;
    }
    if (gestureBuffer.length < 5) {
      showInfo('Qo‘lingizni kamera oldida ko‘rsating, keyin qayta bosing.');
      return;
    }
    performRecognition(gestureBuffer);
  };

  const copyMessage = async () => {
    const text = composedText.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showSuccess('Matn nusxalandi');
    } catch {
      showError('Nusxa olish bloklandi. Matnni belgilang va Ctrl+C bosing.');
    }
  };

  const undoRecognizedGesture = () => {
    setRecognizedGestures(uzslGestureHistory.undoLast());
  };

  const clearRecognizedSentence = () => {
    setRecognizedGestures(uzslGestureHistory.clear());
    setUzslCandidate(uzslGestureHistory.getCandidate());
    setUzslAwaitingRelease(uzslGestureHistory.requiresReleaseAfterClear());
    setUzslGestureReady(uzslGestureHistory.isReady());
  };

  const acceptUzslCandidate = () => {
    const accepted = uzslGestureHistory.acceptCandidate();
    if (!accepted) return;
    setRecognizedGestures(uzslGestureHistory.getHistory());
    setUzslCandidate(uzslGestureHistory.getCandidate());
  };

  const removeRecognizedGesture = (id: number) => {
    setRecognizedGestures(uzslGestureHistory.remove(id));
  };

  const copyRecognizedSentence = async () => {
    if (!recognizedSentence) return;
    try {
      await navigator.clipboard.writeText(recognizedSentence);
      showSuccess('Tanish jumla nusxalandi');
    } catch {
      showError('Nusxa olish bloklandi. Jumla matnini belgilang va Ctrl+C bosing.');
    }
  };

  // Reject recognition
  const rejectRecognition = () => {
    setRecognitionResult(null);
    setGestureBuffer([]);
  };

  // Speak composed text
  const speakText = async () => {
    if (composedText.trim()) {
      try {
        await speechService.speak(composedText);
        setLastSpoken(composedText);
      } catch {
        showError('Speech could not be played. Try another browser voice.');
      }
    }
  };

  const addTranscript = () => {
    const transcript = speechSnapshot.transcript.trim();
    if (!transcript) return;
    setComposedText((previous) => (previous ? `${previous} ${transcript}` : transcript));
    speechService.clearTranscript();
  };

  // Stop speech
  const stopSpeech = () => {
    speechService.stop();
  };

  // Clear composed text
  const clearText = () => {
    setComposedText('');
  };

  // Handle keyboard input
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      speakText();
    }
  };

  const getTrackingStatus = () => {
    const state = handTrackingService.getState();
    switch (state.state) {
      case 'tracking':
        return {
          label: 'Kuzatyapti',
          className: 'status-active',
          detail: `${state.fps} FPS · ${state.result?.hands.length || 0} ta qo‘l`,
        };
      case 'lost':
        return {
          label: 'Qo‘l aniqlanmadi',
          className: 'status-warning',
          detail: 'Qo‘lingizni to‘liq ko‘rsating, kamerani to‘smang va 40–80 sm masofa saqlang.',
        };
      case 'initializing':
        return {
          label: 'Yuklanmoqda…',
          className: 'status-warning',
          detail: 'Qo‘lni kuzatish modeli ishga tushmoqda',
        };
      case 'error':
        return {
          label: 'Kuzatuv xatosi',
          className: 'status-error',
          detail: state.error || 'Noma’lum xato',
        };
      default:
        return {
          label: 'Faol emas',
          className: 'status-inactive',
          detail: 'Kamera hali ishga tushmagan',
        };
    }
  };

  const trackingStatus = getTrackingStatus();

  return (
    <div className="talk-page flex flex-col gap-5">
      {/* Camera & Tracking Section */}
      <section className="flex flex-col gap-4" aria-labelledby="camera-heading">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 id="camera-heading" className="font-display font-bold text-heading-lg">
              MULOQOT
            </h2>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-caption text-offwhite/80">
              <label className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                <span>Imo tili</span>
                <select
                  className="input w-auto max-w-full px-3 py-2 text-body-sm"
                  value={activeLanguageCode}
                  onChange={(event) => {
                    const next = event.target.value;
                    session.stop();
                    setPersonalCamera(false);
                    setActiveLanguageCode(next);
                    try {
                      localStorage.setItem('signal-active-sign-language', next);
                    } catch {
                      /* selection still works for this session */
                    }
                    setRecognitionResult(null);
                    setGestureBuffer([]);
                    setPretrainedModelId(null);
                  }}
                  aria-label="Imo tilini tanlang"
                >
                  <option value={PERSONAL_UZSL_MODE}>UzSL · shaxsiy imolar</option>
                  <option value="all">O‘rgatilgan barcha imolar</option>
                  <option value={PERSONAL_LANGUAGE_CODE}>Shaxsiy / til belgilanmagan</option>
                  {SIGN_LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.abbreviation} — {language.name}
                      {language.code === 'uzsl' ? ` · ${session.classIds.length} ta tanish ishora` : ''}
                    </option>
                  ))}
                </select>
                {activeLanguageCode !== 'uzsl' && <span className="text-micro">{activeSigns.length} ta saqlangan</span>}
              </label>
              {activeLanguageCode === 'uzsl' && <Link to="/uzsl-clip" className="text-sm text-green-300 underline underline-offset-4">
                Imolar orqali ibora tuzish →
              </Link>}
              <a href={import.meta.env.BASE_URL + 'offline.html'} className="text-sm text-green-300 underline underline-offset-4">
                Internetsiz matnli muloqot →
              </a>
              {availablePretrainedModels.length > 0 && (
                <label className="flex flex-wrap items-center gap-2 min-w-0 max-w-full sm:ml-4 sm:border-l sm:border-white/15 sm:pl-4">
                  <span>Tayyor model</span>
                  <select
                    className="input w-auto max-w-full px-3 py-2 text-body-sm"
                    value={pretrainedModelId || ''}
                    onChange={(event) => {
                      const next = event.target.value || null;
                      setPretrainedModelId(next);
                      try {
                        if (next) localStorage.setItem('signal-pretrained-model', next);
                        else localStorage.removeItem('signal-pretrained-model');
                      } catch {}
                      setRecognitionResult(null);
                      setGestureBuffer([]);
                    }}
                    aria-label="Tayyor modelni tanlang"
                  >
                    <option value="">— Shaxsiy imolar / tanlamay —</option>
                    {availablePretrainedModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.name}{' '}
                        {model.framework === 'websocket'
                          ? '(Server)'
                          : model.framework === 'tensorflowjs'
                            ? '(TF.js)'
                            : '(ONNX)'}
                        {model.enabled ? '' : ' (o‘chirilgan)'}
                      </option>
                    ))}
                  </select>
                  {pretrainedModelState === 'loading' && (
                    <span className="spinner spinner-sm"></span>
                  )}
                  {pretrainedModelState === 'ready' && (
                    <span className="badge badge-lime">Tayyor</span>
                  )}
                  {pretrainedModelState === 'error' && (
                    <span className="badge badge-pink">Xato</span>
                  )}
                </label>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="glass-pill flex items-center gap-2 px-3 py-1.5 text-caption text-white/80 cursor-pointer select-none">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-green-500 cursor-pointer"
                checked={mirrorPreview}
                onChange={(event) => {
                  setMirrorPreview(event.target.checked);
                  try {
                    localStorage.setItem('signal-camera-mirror', String(event.target.checked));
                  } catch {
                    /* session preference */
                  }
                }}
              />
              Oyna rejimi
            </label>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setShowCameraSelect(true)}
              aria-label="Kamerani tanlash"
              disabled={!cameraRequested || devices.length <= 1}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="12" r="4" />
              </svg>
              <span className="hidden sm:inline">Kamera</span>
            </button>
            <div className="glass-pill flex items-center gap-2 px-3 py-1.5 text-caption font-medium text-white/85">
              <span className={`status-dot ${trackingStatus.className}`} aria-hidden="true"></span>
              <span className="text-caption font-medium text-white/85">{trackingStatus.label}</span>
            </div>
          </div>
        </div>

        {activeLanguageCode === 'uzsl' ? <UzslSessionControls session={session} /> :
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm text-white/75">{pretrainedModelId ? 'Tanlangan model' :
              <>
                {activeLanguageCode === PERSONAL_UZSL_MODE
                  ? 'Faqat shu qurilmadagi UzSL imolari · ' + trainedTemplateCount + ' ta tayyor.'
                  : 'Shaxsiy lug‘at.'} Imoni bir yoki ikki qo‘l bilan ko‘rsating. Tugatgach qo‘llarni kadrdan chiqaring.
              </>}</p>
            <button className="btn btn-accent" onClick={() => setPersonalCamera(value => !value)}>
              {personalCamera ? 'Kamerani o‘chirish' : 'Kamerani yoqish'}
            </button>
          </div>}
        {/* Camera Preview */}
        <div className="relative camera-preview talk-camera-preview flex-shrink-0" hidden={!cameraRequested}
          style={cameraRequested ? undefined : { display: 'none' }}>
          <video
            ref={videoRef}
            className="camera-video"
            style={mirrorPreview ? { transform: 'scaleX(-1)' } : undefined}
            autoPlay
            playsInline
            muted
            aria-hidden="true"
          />
          <canvas
            ref={canvasRef}
            className="landmark-canvas"
            style={mirrorPreview ? { transform: 'scaleX(-1)' } : undefined}
            aria-hidden="true"
          />
          {cameraError && (
            <div
              className="absolute inset-0 flex items-center justify-center bg-graphite/90 p-6 text-center"
              role="alert"
            >
              <div className="max-w-md">
                <svg
                  width="48"
                  height="48"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#FF4DCE"
                  strokeWidth="2"
                  className="mx-auto mb-4"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <h3 className="font-display font-bold text-heading-md text-offwhite mb-2">
                  Camera unavailable
                </h3>
                <p className="text-offwhite/70 mb-4">{cameraError}</p>
                <div className="flex flex-col sm:flex-row gap-3 justify-center">
                  <button className="btn btn-accent" onClick={() => { if (cameraRequested && !document.hidden) void cameraService.start(); }}>
                    Retry
                  </button>
                  <button className="btn btn-outline" onClick={() => setShowCameraSelect(true)}>
                    Select Camera
                  </button>
                </div>
              </div>
            </div>
          )}

          {!cameraError && !cameraActive && (
            <div
              className="absolute inset-0 flex items-center justify-center bg-graphite p-6 text-center"
              aria-live="polite"
            >
              <div className="max-w-md">
                <div
                  className="w-16 h-16 mx-auto mb-4 border-2 border-lime border-t-transparent rounded-full animate-spin"
                  aria-hidden="true"
                ></div>
                <h3 className="font-display font-bold text-heading-md text-offwhite mb-2">
                  Starting camera...
                </h3>
                <p className="text-offwhite/70">Please allow camera access when prompted</p>
              </div>
            </div>
          )}

          {/* Recording indicator */}
          {isProcessing && (
            <div className="absolute top-4 left-4 bg-void/80 backdrop-blur-sm px-4 py-2 border-2 border-lime flex items-center gap-2">
              <span className="spinner spinner-sm"></span>
              <span className="font-mono text-body-sm text-lime">Recognizing...</span>
            </div>
          )}

          {/* Tracking status overlay - fixed at bottom of camera preview */}
          <div
            className="absolute bottom-0 left-0 right-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3 bg-void/90 backdrop-blur-sm border-t border-white/15"
            aria-live="polite"
          >
            <div className="flex items-center gap-3 text-caption text-offwhite/80">
              <span className={`status-dot ${trackingStatus.className}`}></span>
              <span>{trackingStatus.detail}</span>
            </div>
            <div className="flex items-center gap-4 text-micro text-offwhite/60 font-mono">
              {trackingStatus.label === 'Kuzatyapti' && (
                <>
                  <span>FPS: {handTrackingService.getState().fps}</span>
                  {personalCamera && !pretrainedModelId && <>
                    <span>Kadrlar · {gestureBuffer.length}</span>
                    <span>Tayyor · {trainedTemplateCount}</span>
                  </>}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Action Buttons - Prominent and clear */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 bg-void/5 rounded-none border border-white/10">
          {activeLanguageCode === 'uzsl' ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`badge ${uzslModelState === 'ready' ? 'badge-lime' : uzslModelState === 'error' ? 'badge-pink' : 'badge-yellow'}`}
                  role="status"
                  aria-live="polite"
                >
                  {uzslModelState === 'ready'
                    ? 'UzSL modeli ulandi'
                    : uzslModelState === 'connecting'
                      ? 'UzSL modeli ulanmoqda…'
                      : uzslModelState === 'error'
                        ? 'UzSL modeli ishlamayapti'
                        : 'Usulni tanlang'}
                </span>
              </div>
              <p className="text-caption text-white/65 flex-1 min-w-[200px]">
                {uzslRecognitionMode === 'isolated' ? (
                  <><strong>Alohida ishoralar:</strong> Bitta ishorani bajaring va keyingi so‘z uchun ikkala qo‘lni kameradan tushirib, tayyor holatni kuting.</>
                ) : (
                  <><strong>Ketma-ket:</strong> Ishoralarni ko‘rsating; yangi so‘z chegarasini barqaror nomzod paydo bo‘lganda tugma bilan belgilang. Qo‘llarni tushirish shart emas. Avtomatik chegaralash hali tekshirilmagan.</>
                )}
              </p>
            </>
          ) : pretrainedModelId && pretrainedModelState === 'ready' ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="badge badge-lime" role="status" aria-live="polite">
                  {modelRegistry.getModel(pretrainedModelId)?.name || 'Model'} tayyor
                </span>
              </div>
              <p className="text-caption text-white/65 flex-1 min-w-[200px]">
                <strong>Qanday ishlatish:</strong> Qo‘lingizni kameraga ko‘rsating → ishorani
                bajaring. Model avtomatik tanib, natijani chiqarib beradi.
              </p>
            </>
          ) : pretrainedModelId && pretrainedModelState === 'loading' ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="badge badge-yellow" role="status" aria-live="polite">
                  <span className="spinner spinner-sm"></span> Model yuklanmoqda…
                </span>
              </div>
              <p className="text-caption text-white/65 flex-1 min-w-[200px]">
                Model brauzerda yuklanmoqda. Iltimos kuting…
              </p>
            </>
          ) : pretrainedModelId && pretrainedModelState === 'error' ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="badge badge-pink" role="status" aria-live="polite">
                  Xato: {pretrainedModelError}
                </span>
              </div>
              <p className="text-caption text-white/65 flex-1 min-w-[200px]">
                Model yuklanmadi. URL to‘g‘riligini tekshiring yoki boshqa model tanlang.
              </p>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-accent btn-lg flex-1 sm:flex-none"
                onClick={recognizeCurrentGesture}
                disabled={isProcessing || gestureBuffer.length < 5 || trainedTemplateCount === 0}
                aria-disabled={
                  isProcessing || gestureBuffer.length < 5 || trainedTemplateCount === 0
                }
              >
                {isProcessing ? (
                  <>
                    <span className="spinner spinner-sm"></span>
                    Imo tekshirilmoqda…
                  </>
                ) : gestureBuffer.length < 5 ? (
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
                      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                    </svg>
                    Qo‘lingizni ko‘rsating va bosing
                  </>
                ) : trainedTemplateCount === 0 ? (
                  'Avval Imolarim bo‘limida imo yarating'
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
                      <path d="M20 6 9 17 4 12" />
                    </svg>
                    Imoni aniqlash va matnga qo‘shish
                  </>
                )}
              </button>
              <p className="text-caption text-white/65 flex-1 min-w-[200px]">
                {trainedTemplateCount === 0
                  ? 'Hech qanday o‘rgatilgan imo yo‘q. "Imolarim" bo‘limiga o‘ting va kamida 5 marta har bir imoni yozib o‘rgating.'
                  : gestureBuffer.length < 5
                    ? 'Qo‘lingizni kameraning oldiga ko‘rsating, keyin tugmani bosing.'
                    : `Tayyor! ${trainedTemplateCount} ta imo tanishga qobil. Qo‘l ishorasi qilib, tugmani bosing.`}
              </p>
            </>
          )}
        </div>
        {activeLanguageCode === 'uzsl' && (
          <div className="card p-4">
            <p className="text-caption text-white/70">
              Model alohida ishoralar uchun mo‘ljallangan. Uzluksiz gapni to‘liq tarjima qilmaydi.
              Ikkala qo‘lni kadrda ko‘rsating. Lug‘atga kirmagan ishora ham tanish so‘zga o‘xshab ko‘rinishi mumkin.
            </p>
            <details className="mt-3">
              <summary className="cursor-pointer font-medium">
                Taniladigan {session.classIds.length} ishorani ko‘rish
              </summary>
              <div className="flex flex-wrap gap-2 mt-3" aria-label="UzSL model lug‘ati">
                {session.classIds.map((id) => (
                  <span className="badge max-w-full break-all" key={id}>
                    {uzslDisplayName(id)}
                  </span>
                ))}
              </div>
            </details>
          </div>
        )}
        {pretrainedModelId &&
          pretrainedModelState === 'ready' &&
          (() => {
            const modelConfig = modelRegistry.getModel(pretrainedModelId);
            if (!modelConfig) return null;
            return (
              <div className="card p-4" role="status" key={pretrainedModelId}>
                <strong>
                  {modelConfig.name} · {modelConfig.output.classes.length} ta ishora
                </strong>
                <p className="text-caption text-white/60 mt-1">{modelConfig.description}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="badge">
                    {modelConfig.framework === 'tensorflowjs'
                      ? 'TensorFlow.js'
                      : modelConfig.framework === 'onnx'
                        ? 'ONNX Runtime Web'
                        : 'WebSocket'}
                  </span>
                  <span className="badge badge-outline">{modelConfig.languageName}</span>
                  {modelConfig.license && (
                    <span className="badge badge-outline">{modelConfig.license}</span>
                  )}
                </div>
                {modelConfig.sourceUrl && (
                  <p className="text-micro text-white/55 mt-2">
                    Manba:{' '}
                    <a
                      href={modelConfig.sourceUrl}
                      target="_blank"
                      rel="noopener"
                      className="underline"
                    >
                      {modelConfig.sourceUrl}
                    </a>
                  </p>
                )}
                <details className="mt-3">
                  <summary className="cursor-pointer font-medium">
                    Taniladigan ishoralar ({modelConfig.output.classes.length})
                  </summary>
                  <div className="flex flex-wrap gap-2 mt-3" aria-label="Model lug‘ati">
                    {modelConfig.output.classes.map((label) => (
                      <span className="badge" key={label}>
                        {label}
                      </span>
                    ))}
                  </div>
                </details>
              </div>
            );
          })()}
        {activeLanguageCode !== 'uzsl' && trainedTemplateCount === 0 && !pretrainedModelId && (
          <div className="card p-4" role="status">
            <strong>Hozircha bu tilda taniladigan imo yo‘q.</strong>
            <p className="text-caption text-white/60 mt-1">
              Har bir imoni Imolarim bo‘limida kamida {recognitionConfig.minSamples} marta yozib
              o‘rgating. Tashqi lug‘at videolari avtomatik ravishda kameraga ulanmaydi.
            </p>
            <button
              type="button"
              className="btn btn-outline btn-sm mt-3"
              onClick={() =>
                navigate(
                  activeLanguageCode === 'all' || activeLanguageCode === PERSONAL_LANGUAGE_CODE
                    ? '/my-signs'
                    : `/my-signs?language=${encodeURIComponent(personalLanguageForMode(activeLanguageCode))}`
                )
              }
            >
              Imolarni o‘rgatish ↗
            </button>
          </div>
        )}

        {/* Camera Select Modal */}
        {cameraRequested && showCameraSelect && (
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
              <p className="mb-3 text-sm text-white/75">Kamerani almashtirish joriy seansni to‘xtatadi.</p>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                <button className="btn btn-outline w-full" onClick={() => handleDeviceChange('')}>Standart kamera</button>
                {devices.map((device) => (
                  <button
                    key={device.deviceId}
                    className="glass-pill w-full text-left p-3 text-white/90 hover:text-white"
                    onClick={() => handleDeviceChange(device.deviceId)}
                  >
                    <span className="font-medium">{device.label}</span>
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
      </section>

      {/* Recognition Result - Inline with camera section for better UX */}
      {activeLanguageCode !== 'uzsl' && recognitionResult && (
        <section
          className={`card border-l-4 ${recognitionResult.confidence === 'unknown' ? 'border-pink' : recognitionResult.confidence === 'low' || recognitionResult.singleTemplate ? 'border-yellow-400' : 'border-lime'} animate-slide-up`}
          aria-labelledby="recognition-heading"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <h3 id="recognition-heading" className="font-display font-bold text-heading-sm mb-2">
                {recognitionResult.singleTemplate
                  ? 'Solishtirish uchun faqat bitta imo bor. Natijani tekshiring.'
                  : recognitionResult.confidence === 'high'
                  ? '✓ Imo aniq tanildi'
                  : recognitionResult.confidence === 'low'
                    ? '⚠ Noaniq moslik'
                    : '✗ Imo tanilmadi'}
              </h3>
              <p className="font-display font-bold text-heading-lg text-white/85 select-all">
                {recognitionResult.text ||
                  (recognitionResult.confidence === 'unknown'
                    ? 'Bu imo tanlangan lug‘atda yo‘q'
                    : 'Natija noaniq')}
              </p>
              <p className="text-caption text-white/45 mt-1">
                {recognitionResult.confidenceScore !== undefined
                  ? `Model ishonchi: ${Math.round(recognitionResult.confidenceScore * 100)}% · Ma’no: ${recognitionResult.meaning}`
                  : recognitionResult.meaning
                    ? `Ma’no: ${recognitionResult.meaning}`
                    : recognitionResult.confidence === 'high'
                      ? 'Yuqori ishonch bilan tanildi'
                      : recognitionResult.confidence === 'low'
                        ? 'Past ishonch — tekshirib qayta urinib ko‘ring'
                        : recognitionResult.meaning}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              {recognitionResult.confidence !== 'unknown' && (
                <button
                  className="btn btn-accent btn-sm"
                  onClick={confirmRecognition}
                  aria-label="Confirm and add to message"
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
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  Matnga qo‘shish
                </button>
              )}
              <button
                className="btn btn-outline btn-sm"
                onClick={rejectRecognition}
                aria-label="Natijani rad etish"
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
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
                Rad etish
              </button>
            </div>
          </div>
        </section>
      )}

      {activeLanguageCode === 'uzsl' && (
        <section className="card p-4 sm:p-5" aria-labelledby="uzsl-sentence-heading">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="uzsl-sentence-heading" className="font-display font-bold text-heading-md">
                  Tanish jumla
                </h2>
                <span className="badge badge-outline">{recognizedGestures.length} ta ishora</span>
                <label className="min-w-0 max-w-full text-caption text-white/70">
                  <span className="sr-only">UzSL tanish rejimi</span>
                  <select
                    className="input w-auto max-w-full px-3 py-2 text-caption"
                    value={uzslRecognitionMode}
                    onChange={(event) => {
                      const mode = event.target.value as UzslRecognitionMode;
                      setUzslRecognitionMode(mode);
                      try { localStorage.setItem('signal-uzsl-recognition-mode', mode); } catch {}
                    }}
                    aria-label="UzSL tanish rejimi"
                  >
                    <option value="isolated">Alohida ishoralar</option>
                    <option value="continuous-manual">Ketma-ket · chegarani men belgilayman</option>
                  </select>
                </label>
                {uzslRecognitionMode === 'isolated' && (
                  <span className={`badge ${uzslGestureReady ? 'badge-lime' : 'badge-yellow'}`}>
                    {uzslGestureReady ? 'Keyingi ishoraga tayyor' : 'Ishorani yakunlang'}
                  </span>
                )}
              </div>
              <p
                className="mt-3 min-h-14 break-words rounded-xl border border-white/10 bg-white/[0.03] p-3 font-display text-heading-sm text-white/90 sm:text-heading-md"
                aria-live="polite"
                aria-atomic="true"
              >
                {recognizedSentence || 'Tanish so‘zlar ketma-ketligi shu yerda ko‘rinadi.'}
              </p>
              <p className="mt-2 text-caption text-white/50">
                {uzslRecognitionMode === 'isolated'
                  ? 'Alohida rejim har bir ishora uchun qo‘llar ko‘rinmay qolganini kutadi.'
                  : 'Model nomzodni ko‘rsatadi; “So‘zni qo‘shish”ni bosib, ishoralar orasidagi chegarani o‘zingiz belgilang. Avtomatik chegaralash hali tekshirilmagan.'}
              </p>
              {uzslRecognitionMode === 'continuous-manual' && (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <p className="text-caption text-white/65" aria-live="polite">
                    {uzslAwaitingRelease
                      ? 'Yangi jumla uchun qo‘llarni qisqa tushirib, yangi ketma-ketlikni boshlang.'
                      : uzslCandidate
                      ? `Nomzod: ${uzslDisplayName(uzslCandidate.prediction)} · ${Math.round(uzslCandidate.confidence * 100)}%`
                      : 'Barqaror nomzod kutilmoqda…'}
                  </p>
                  <button
                    type="button"
                    className="btn btn-accent btn-sm"
                    onClick={acceptUzslCandidate}
                    disabled={!uzslCandidate}
                  >
                    So‘zni qo‘shish · yangi chegara
                  </button>
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={undoRecognizedGesture}
                disabled={recognizedGestures.length === 0}
                aria-label="Oxirgi tanilgan ishorani bekor qilish"
              >
                Undo
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={clearRecognizedSentence}
                disabled={recognizedGestures.length === 0 && !uzslCandidate}
              >
                Yangi jumla
              </button>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                onClick={copyRecognizedSentence}
                disabled={!recognizedSentence}
              >
                Jumlani nusxalash
              </button>
            </div>
          </div>

          <h3 className="mt-5 text-caption font-semibold uppercase tracking-wide text-white/55">
            Oxirgi tanilgan ishoralar
          </h3>
          {recognizedGestures.length === 0 ? (
            <p className="mt-2 text-caption text-white/45">Hali tanilgan ishora yo‘q.</p>
          ) : (
            <ol className="mt-2 max-h-64 space-y-2 overflow-y-auto" aria-label="Tanish tarixi">
              {[...recognizedGestures].reverse().map((gesture, index) => (
                <li
                  key={gesture.id}
                  className={`flex min-w-0 items-center gap-3 rounded-xl border p-3 ${index === 0 ? 'animate-slide-up border-lime/40 bg-lime/10' : 'border-white/10 bg-white/[0.02]'}`}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 font-mono text-micro text-white/70">
                    {gesture.ordinal}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-white/90">
                    {uzslDisplayName(gesture.prediction)}
                  </span>
                  <span className="shrink-0 text-right font-mono text-micro text-white/50">
                    <span className="block">
                      {new Date(gesture.recognizedAt).toLocaleTimeString('uz-UZ', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                    <span className="block">{Math.round(gesture.confidence * 100)}%</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm shrink-0"
                    onClick={() => removeRecognizedGesture(gesture.id)}
                    aria-label={`${uzslDisplayName(gesture.prediction)} so‘zini o‘chirish`}
                  >
                    O‘chirish
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {/* Communication Area */}
      <section className="card" aria-labelledby="message-heading">
        <div className="flex items-center justify-between mb-4">
          <h2 id="message-heading" className="font-display font-bold text-heading-md">
            Xabar matni
          </h2>
          <div className="flex items-center gap-2">
            {lastSpoken && <span className="badge badge-lime">O‘qib berildi</span>}
            {composedText.trim() && <span className="badge badge-lime">Nusxa olishga tayyor</span>}
            {trainedTemplateCount === 0 && activeLanguageCode !== 'uzsl' && (
              <span className="badge badge-pink">Bu tilda saqlangan imo yo‘q</span>
            )}
          </div>
        </div>

        <div className="relative">
          <textarea
            className="textarea"
            value={composedText}
            onChange={(e) => setComposedText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              trainedTemplateCount === 0 && activeLanguageCode !== 'uzsl'
                ? 'Avval "Imolarim" bo‘limida imo yarating, yoki shu yerga to‘g‘ri yozing.'
                : 'Xabar yozing yoki yuqorida tanilgan imoni "Matnga qo‘shish" tugmasi bilan qo‘shing.'
            }
            rows={4}
            aria-label="Message to communicate"
          />
          {composedText.trim() && (
            <button
              type="button"
              className="absolute top-3 right-3 btn btn-ghost btn-sm"
              onClick={copyMessage}
              aria-label="Matnni nusxalash"
              title="Matnni nusxalash (Ctrl+C)"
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
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              Nusxalash
            </button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={speechSnapshot.isListening ? 'btn btn-pink' : 'btn btn-outline'}
            disabled={!speechSnapshot.supported.stt}
            aria-pressed={speechSnapshot.isListening}
            onClick={() =>
              speechSnapshot.isListening
                ? speechService.stopListening()
                : void speechService.startListening()
            }
          >
            {speechSnapshot.isListening ? 'Tinglashni to‘xtatish' : 'Ovozdan matnga'}
          </button>
          {speechSnapshot.transcript && (
            <button type="button" className="btn btn-accent" onClick={addTranscript}>
              Matnga qo‘shish
            </button>
          )}
          <span className="text-caption text-white/55" aria-live="polite">
            {speechSnapshot.isListening
              ? speechSnapshot.transcript || 'Tinglanyapti…'
              : !speechSnapshot.supported.stt
                ? 'Bu brauzer ovozdan matnga funksiyasini qo‘llamaydi'
                : ''}
          </span>
        </div>
        <p className="text-micro text-white/45 mt-2">
          Brauzer ovoz tanishi audioni brauzer provayderiga yuborishi mumkin.
        </p>

        <div className="flex flex-wrap items-center justify-between gap-4 mt-4 pt-4 border-t-2 border-white/15">
          <div className="flex items-center gap-2">
            <label className="text-caption text-white/65">Ovoz tili:</label>
            <select
              className="input w-auto px-3 py-2 text-body-sm"
              value={speechSnapshot.selectedVoice?.lang || ''}
              onChange={(e) => speechService.setVoiceLanguage(e.target.value)}
              aria-label="Ovoz tilini tanlang"
            >
              {getSpeechLanguageOptions(speechSnapshot.voices).map((language) => (
                <option key={language.tag} value={language.tag}>
                  {language.label}
                </option>
              ))}
              {speechSnapshot.voices.length === 0 && <option value="">Ovoz mavjud emas</option>}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => void copyMessage()}
              disabled={!composedText.trim()}
              aria-label="Matnni nusxalash"
            >
              Nusxalash
            </button>
            <button
              className="btn btn-primary"
              onClick={speakText}
              disabled={!composedText.trim() || speechSnapshot.isSpeaking}
              aria-label={speechSnapshot.isSpeaking ? 'Gapiryapti' : 'Xabarni ovoz chiqarib o‘qish'}
            >
              {speechSnapshot.isSpeaking ? (
                <>
                  <span className="spinner spinner-sm"></span>
                  Gapiryapti…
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
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                  O‘qib berish
                </>
              )}
            </button>

            {speechSnapshot.isSpeaking && (
              <button
                className="btn btn-outline btn-sm"
                onClick={stopSpeech}
                aria-label="Ovoz chiqarishni to‘xtatish"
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
                  <rect x="6" y="4" width="4" height="16" />
                  <rect x="14" y="4" width="4" height="16" />
                </svg>
                To‘xtatish
              </button>
            )}

            <button
              className="btn btn-ghost"
              onClick={clearText}
              disabled={!composedText.trim()}
              aria-label="Xabarni tozalash"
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
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
              Tozalash
            </button>
          </div>
        </div>
      </section>

      {/* Quick Actions */}
      <section aria-label="Quick actions">
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/quick-phrases')}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              aria-hidden="true"
            >
              <rect x="2" y="3" width="20" height="14" rx="2" />
              <path d="M8 21h8M12 17v4" />
            </svg>
            Quick Phrases
          </button>
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/emergency')}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              aria-hidden="true"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            Emergency
          </button>
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/my-signs')}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              aria-hidden="true"
            >
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            My Signs
          </button>
          <button className="btn btn-outline btn-sm" onClick={() => navigate('/tracking-lab')}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              aria-hidden="true"
            >
              <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
            </svg>
            Tracking Lab
          </button>
        </div>
      </section>
    </div>
  );
}
