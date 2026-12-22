import { useCallback, useEffect, useRef, useState } from 'react';
import type { loadBrowserBaseline } from '../services/uzslBrowserModel';
import { UZSL_BASELINE_IDS, uzslInferenceService, type UzslModelState, type UzslPrediction } from '../services/uzslInference';

type Choice = { mode: 'browser'; file?: File } | { mode: 'server' };
type BrowserModel = Awaited<ReturnType<typeof loadBrowserBaseline>>;

/** An explicit choice lasts only for the current visible Talk session. No automatic fallback to upload. */
export function useUzslSession(onPrediction: (prediction: UzslPrediction) => void) {
  const [choice, select] = useState<Choice | null>(null);
  const [state, setState] = useState<UzslModelState>('disconnected');
  const [detail, setDetail] = useState('');
  const [serverClasses, setServerClasses] = useState(UZSL_BASELINE_IDS);
  const browser = useRef<BrowserModel>();
  const controller = useRef<AbortController>();
  const stop = useCallback(() => {
    controller.current?.abort();
    uzslInferenceService.disconnect();
    select(null);
  }, []);

  useEffect(() => {
    if (!choice) {
      setState('disconnected');
      setDetail('');
      onPrediction({ prediction: null, confidence: null, bufferSize: 0, handsVisible: false });
      return;
    }
    const task = new AbortController();
    controller.current = task;
    const visibility = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', stop);
    const observe = (value: UzslPrediction) => {
      if (!task.signal.aborted && !document.hidden) onPrediction(value);
    };
    const failed = (error: unknown) => {
      if (task.signal.aborted) return;
      task.abort();
      setState('error');
      setDetail(error instanceof Error ? error.message : 'Model yuklanmadi.');
    };
    let unsubscribe: (() => void) | undefined;
    if (choice.mode === 'server') {
      const removeState = uzslInferenceService.subscribe((status, message, classes) => {
        if (task.signal.aborted) return;
        setState(status);
        setServerClasses(classes);
        setDetail(message ?? '');
      });
      const removePrediction = uzslInferenceService.onPrediction(observe);
      unsubscribe = () => { removePrediction(); removeState(); uzslInferenceService.disconnect(); };
      uzslInferenceService.allowServerForSession();
    } else {
      setState('connecting');
      setDetail('Model yuklanmoqda va tekshirilmoqda…');
      void import('../services/uzslBrowserModel')
        .then(({ loadBrowserBaseline }) => loadBrowserBaseline(task.signal, observe, failed, choice.file))
        .then((model) => {
          if (task.signal.aborted) { void model.disconnect(); return; }
          browser.current = model;
          setState('ready');
          setDetail('Model qurilmada ishlayapti. Nuqtalar yuborilmaydi.');
        })
        .catch(failed);
    }
    return () => {
      task.abort();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', stop);
      unsubscribe?.();
      void browser.current?.disconnect();
      browser.current = undefined;
    };
  }, [choice, onPrediction, stop]);

  const sendFrame = useCallback((vector: number[], bothHands: boolean) => {
    if (!choice || state !== 'ready' || controller.current?.signal.aborted || document.hidden) return;
    if (choice.mode === 'browser') browser.current?.sendFrame(vector, bothHands);
    else uzslInferenceService.sendFrame(vector, bothHands);
  }, [choice, state]);

  const classIds = choice?.mode === 'server' ? serverClasses : UZSL_BASELINE_IDS;
  return { mode: choice?.mode, state, detail, classIds, select, stop, sendFrame };
}
