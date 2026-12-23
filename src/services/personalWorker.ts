import type { Landmark } from './handTracking';
import {
  evaluateVocabulary, recognizeGesture, type RecognitionConfig, type RecognitionResult,
  type SignTemplate, type VocabularyEvaluation,
} from './recognition';

type Input = { templates: SignTemplate[]; config: RecognitionConfig };
type Compare = Input & { kind:'compare' };
type Recognize = Input & { kind:'recognize'; frames:Landmark[][] };
export type PersonalJob = Compare | Recognize;
export type PersonalReply =
  | { kind:'progress'; percent:number }
  | { kind:'compare'; report:VocabularyEvaluation }
  | { kind:'recognize'; match:RecognitionResult };

export function runPersonalJob(input:Compare, signal:AbortSignal, progress?:(percent:number)=>void): Promise<VocabularyEvaluation>;
export function runPersonalJob(input:Recognize, signal:AbortSignal): Promise<RecognitionResult>;
/** One local job per worker. No storage and no transfers to a server. */
export function runPersonalJob(input:PersonalJob, signal:AbortSignal, progress?:(percent:number)=>void) {
  return new Promise<VocabularyEvaluation|RecognitionResult>((resolve,reject) => {
    if (signal.aborted) return reject(signal.reason);
    if (typeof Worker === 'undefined') {
      // Retain the original on-device path in browsers without module workers.
      resolve(input.kind === 'compare'
        ? evaluateVocabulary(input.templates, input.config, progress)
        : recognizeGesture(input.frames, input.templates, input.config));
      return;
    }
    const worker = new Worker(new URL('./personal.worker.ts', import.meta.url), { type: 'module' });
    const dispose = () => {
      worker.terminate();
      signal.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      dispose();
      reject(signal.reason);
    };
    const fail = () => {
      dispose();
      reject(new Error('Не удалось завершить сравнение жестов на устройстве.'));
    };
    worker.onerror = event => { event.preventDefault(); fail(); };
    worker.onmessageerror = fail;
    worker.onmessage = ({data}: MessageEvent<PersonalReply>) => {
      if (data.kind === 'progress') return progress?.(data.percent);
      if (data.kind !== input.kind) return fail();
      dispose();
      resolve(data.kind === 'compare' ? data.report : data.match);
    };
    signal.addEventListener('abort', cancel, { once:true });
    try {
      worker.postMessage(input);
    } catch {
      fail();
    }
  });
}
