import layout from '../data/uzslClipLayout.json';
import { modelClasses, UZSL_SERVER } from './uzslInference';
import { clipWindow, type ClipFrame } from './uzslClip';

export type ClipContract = { modelKey: string; labels: readonly string[] };
const STRIDE = 4 + 8 * layout.xOffsets.length;
const incompatible = 'Ответ сервера не соответствует формату проверки. Свяжитесь с оператором сервиса.';

export function clipContract(value: unknown): ClipContract {
  const info = value as Record<string, unknown>;
  if (info?.format !== layout.format || info.layoutSha256 !== layout.layoutSha256 ||
      typeof info.modelKey !== 'string' || !/^[a-f0-9]{64}$/.test(info.modelKey)) throw new Error(incompatible);
  try {
    return { modelKey: info.modelKey, labels: modelClasses(info) };
  } catch {
    throw new Error(incompatible);
  }
}

export function packClip(frames: readonly ClipFrame[]): ArrayBuffer {
  if (frames.length > 30 || frames.some(f => f.timestampMs > 3000)) throw new Error('Запишите один жест по таймеру.');
  clipWindow(frames); // Same source checks and sampled face reference as the local path.
  const data = new ArrayBuffer(frames.length * STRIDE);
  const view = new DataView(data);
  let visible = 0;
  frames.forEach(({ timestampMs, landmarks }, i) => {
    let start = i * STRIDE;
    view.setUint32(start, timestampMs, true);
    let hand = false;
    // The server can never specify what points to upload. Only this pinned layout is used.
    for (const x of layout.xOffsets) {
      const px = Math.fround(landmarks[x]), py = Math.fround(landmarks[x + 1]);
      if (x >= 1536 && (px !== 0 || py !== 0)) hand = true;
      view.setFloat32(start + 4, px, true);
      view.setFloat32(start + 8, py, true);
      start += 8;
    }
    if (hand) visible++;
  });
  if (visible < 8 || visible * 4 < frames.length * 3) throw new Error('Держите руки в кадре на протяжении жеста.');
  return data;
}

export function clipRanks(value: unknown, contract: ClipContract): number[] {
  const result = value as Record<string, unknown>;
  const ids = result?.indices;
  if (result?.modelKey !== contract.modelKey || !Array.isArray(ids) || ids.length !== 3 ||
      new Set(ids).size !== 3 || !ids.every(i => Number.isSafeInteger(i) && i >= 0 && i < contract.labels.length)) {
    throw new Error(incompatible);
  }
  return ids;
}

async function request(signal: AbortSignal, upload?: { data: ArrayBuffer; modelKey: string }): Promise<unknown> {
  if (!UZSL_SERVER || signal.aborted) throw new Error('Нет подключения к серверу.');
  const task = new AbortController();
  const abort = () => task.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, upload ? 25000 : 60000);
  try {
    const response = await fetch(UZSL_SERVER.url + '/api/clip', {
      signal: task.signal, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      method: upload ? 'POST' : 'GET',
      headers: upload ? { 'Content-Type': 'application/octet-stream', 'X-Signal-Model': upload.modelKey } : undefined,
      body: upload?.data,
    });
    if (response.status === 409) throw new Error('Модель на сервере изменилась. Заново проверьте список жестов.');
    if (response.status === 422) throw new Error('Не удалось проверить кадры. Покажите жест ещё раз.');
    if (!response.ok) throw new Error('Сервер сейчас недоступен. Попробуйте локальную проверку.');
    return await response.json();
  } catch (error) {
    if (task.signal.aborted) throw new Error('Сервер не ответил вовремя.');
    if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('Не удалось получить ответ сервера.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export async function fetchClipContract(signal: AbortSignal) {
  return clipContract(await request(signal));
}

/** Only called by the per-recording confirmation button. No retries or automatic fallback. */
export async function submitClip(signal: AbortSignal, contract: ClipContract, data: ArrayBuffer) {
  if (data.byteLength < STRIDE * 8 || data.byteLength > STRIDE * 30 || data.byteLength % STRIDE) {
    throw new Error('Недопустимая длина записи.');
  }
  return clipRanks(await request(signal, { data, modelKey: contract.modelKey }), contract);
}
