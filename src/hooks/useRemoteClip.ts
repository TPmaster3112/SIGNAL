import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchClipContract, packClip, submitClip, type ClipContract } from '../services/uzslRemoteClip';
import type { ClipFrame } from '../services/uzslClip';

type Session =
  | { phase: 'idle' | 'connecting'; contract?: undefined }
  | { phase: 'ready' | 'pending' | 'sending'; contract: ClipContract };

export function useRemoteClip(onClose: () => void) {
  const [session, setSession] = useState<Session>({phase:'idle'});
  const [error, setError] = useState('');
  const task = useRef<AbortController>();
  const payload = useRef<ArrayBuffer>();
  const sending = useRef(false);

  const discard = useCallback(() => {
    if (payload.current) new Uint8Array(payload.current).fill(0);
    payload.current = undefined;
  }, []);

  const end = useCallback(() => {
    task.current?.abort();
    task.current = undefined;
    sending.current = false;
    discard();
  }, [discard]);

  const close = useCallback(() => {
    end();
    setSession({phase:'idle'});
    setError('');
    onClose();
  }, [end, onClose]);

  useEffect(() => {
    const stop = () => { if (task.current) close(); };
    const hide = () => { if (document.hidden) stop(); };
    window.addEventListener('pagehide', stop);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('pagehide', stop);
      document.removeEventListener('visibilitychange', hide);
      end();
    };
  }, [close, end]);

  function fail(cause: unknown) {
    close();
    setError(cause instanceof Error ? cause.message : 'Не удалось связаться с сервером.');
  }

  async function connect() {
    if (task.current || document.hidden) return;
    const controller = new AbortController();
    task.current = controller;
    setError('');
    setSession({phase:'connecting'});
    try {
      const contract = await fetchClipContract(controller.signal);
      if (!controller.signal.aborted) setSession({phase:'ready', contract});
    } catch (cause) {
      if (!controller.signal.aborted) fail(cause);
    }
  }

  function prepare(frames: ClipFrame[]) {
    if (session.phase !== 'ready' || !task.current || document.hidden) return;
    payload.current = packClip(frames);
    setSession({phase:'pending', contract: session.contract});
  }

  function reject() {
    if (session.phase !== 'pending') return;
    discard();
    setSession({phase:'ready', contract: session.contract});
  }

  async function confirm() {
    const controller = task.current;
    if (session.phase !== 'pending' || document.hidden || sending.current || !controller || !payload.current) return;
    sending.current = true;
    const contract = session.contract;
    setSession({phase:'sending', contract});
    try {
      const indices = await submitClip(controller.signal, contract, payload.current);
      if (controller.signal.aborted || document.hidden) return;
      setSession({phase:'ready', contract});
      return indices;
    } catch (cause) {
      if (!controller.signal.aborted) fail(cause);
    } finally {
      if (controller === task.current) {
        sending.current = false;
        discard();
      }
    }
  }

  return {session, error, clearError: () => setError(''), connect, close, prepare, reject, confirm};
}
