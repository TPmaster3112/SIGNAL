export type UzslModelState = 'disconnected' | 'connecting' | 'ready' | 'error';

export interface UzslPrediction {
  prediction: string | null;
  confidence: number | null;
  bufferSize: number;
  handsVisible?: boolean;
  error?: string;
}

// Match the recorder's 30 FPS cadence. Frames are dropped when either this
// interval or the browser's bounded WebSocket send buffer is reached.
const FRAME_INTERVAL_MS = 1000 / 30;
const MAX_BUFFERED_BYTES = 64 * 1024;

export function inferenceEndpoint(configured?: string) {
  try {
    const url = new URL(configured?.trim() || 'http://127.0.0.1:8000');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.username || url.password || url.search || url.hash) return null;
    return { url: url.href.replace(/\/+$/, ''), local };
  } catch {
    return null;
  }
}

export const UZSL_SERVER = inferenceEndpoint(import.meta.env.VITE_UZSL_API_URL);

function validResponse(value: UzslPrediction) {
  const { prediction, confidence, handsVisible, bufferSize } = value;
  return Number.isInteger(bufferSize) && bufferSize >= 0 && bufferSize <= 32 &&
    (handsVisible === undefined || typeof handsVisible === 'boolean') &&
    ((prediction === null && confidence === null) ||
      (typeof prediction === 'string' && /^[a-z0-9_']{1,128}$/.test(prediction) &&
       typeof confidence === 'number' && Number.isFinite(confidence) && confidence >= 0 && confidence <= 1));
}

class UzslInferenceService {
  private socket: WebSocket | null = null;
  private state: UzslModelState = 'disconnected';
  private listeners = new Set<(state: UzslModelState, detail?: string) => void>();
  private predictionListeners = new Set<(prediction: UzslPrediction) => void>();
  private lastFrameSentAt = 0;
  private detail = '';
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private healthCheckTimer: ReturnType<typeof setInterval> | null = null;
  private baseUrl = '';
  private remoteAllowed = false;

  subscribe(listener: (state: UzslModelState, detail?: string) => void) {
    this.listeners.add(listener);
    listener(this.state, this.detail);
    return () => this.listeners.delete(listener);
  }

  onPrediction(listener: (prediction: UzslPrediction) => void) {
    this.predictionListeners.add(listener);
    return () => this.predictionListeners.delete(listener);
  }

  private setState(state: UzslModelState, detail = '') {
    this.state = state;
    this.detail = detail;
    this.listeners.forEach((listener) => listener(state, detail));
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearHealthCheckTimer() {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
  }

  private scheduleReconnect() {
    this.clearReconnectTimer();
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempt), 30000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnectAttempt++;
      this.connect();
    }, delay);
  }

  private async checkHealth() {
    try {
      const response = await fetch(`${this.baseUrl}/api/health`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      return data.ready === true;
    } catch {
      return false;
    }
  }

  private startHealthCheck() {
    this.clearHealthCheckTimer();
    this.healthCheckTimer = setInterval(async () => {
      if (this.state === 'ready') {
        const checkedSocket = this.socket;
        const healthy = await this.checkHealth();
        // Ignore a delayed health response if this socket was disconnected or
        // replaced while the request was in flight (for example after a language switch).
        if (this.socket !== checkedSocket || this.state !== 'ready') return;
        if (!healthy) {
          const detail = 'Model serveri javob bermayapti. Qayta ulanmoqda…';
          this.closeTransport();
          this.setState('error', detail);
          this.scheduleReconnect();
        }
      }
    }, 10000);
  }

  // Caller must obtain explicit user permission for this session before enabling a remote endpoint.
  allowServerForSession() {
    this.remoteAllowed = true;
    this.connect();
  }

  connect() {
    if (!UZSL_SERVER) {
      this.setState('error', 'Server manzili yaroqsiz. HTTPS kerak.');
      return;
    }
    if (!UZSL_SERVER.local && !this.remoteAllowed) return;
    if (
      this.socket?.readyState === WebSocket.OPEN ||
      this.socket?.readyState === WebSocket.CONNECTING
    )
      return;
    if (this.socket) {
      this.closeTransport();
    } else {
      // A scheduled retry has already cleared its timer and incremented the
      // attempt count; preserve that count so exponential backoff can advance.
      const wasManuallyScheduled = this.reconnectTimer !== null;
      this.clearReconnectTimer();
      this.clearHealthCheckTimer();
      this.lastFrameSentAt = 0;
      if (wasManuallyScheduled) this.reconnectAttempt = 0;
    }
    this.baseUrl = UZSL_SERVER.url;
    this.setState('connecting', `${this.baseUrl} ga ulanmoqda…`);
    const wsUrl = this.baseUrl.replace(/^http/, 'ws') + '/ws/infer';
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      this.setState('error', 'Brauzer serverga ulanishga ruxsat bermadi.');
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.reconnectAttempt = 0;
      this.setState('ready', 'UzSL serveri tayyor');
      this.startHealthCheck();
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      try {
        const message = JSON.parse(event.data) as UzslPrediction;
        if (typeof message?.error === 'string' && message.error) {
          this.setState('error', message.error);
          socket.close(4011, 'Inference server error');
          return;
        }
        if (!validResponse(message)) throw new Error('Invalid model response');
        this.predictionListeners.forEach((listener) => listener(message));
      } catch {
        this.setState('error', 'Serverdan o‘qib bo‘lmaydigan javob keldi');
        socket.close(4002, 'Invalid server response');
      }
    };
    socket.onerror = () => {
      if (this.socket !== socket) return;
      this.setState(
        'error',
        UZSL_SERVER?.local
          ? `Mahalliy modelni ishga tushiring va ${this.baseUrl}/api/health manzilini tekshiring.`
          : `Serverga ulanib bo‘lmadi (${this.baseUrl}). Qayta urinib ko‘ramiz.`
      );
      socket.close();
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.clearHealthCheckTimer();
      const failed = this.state === 'error';
      this.setState(
        failed ? 'error' : 'disconnected',
        failed ? this.detail : 'UzSL modeli uzildi. Qayta ulanish rejalashtirildi…'
      );
      this.scheduleReconnect();
    };
  }

  sendFrame(vector: number[], bothHands: boolean) {
    const now = performance.now();
    if (
      (!UZSL_SERVER?.local && !this.remoteAllowed) ||
      this.socket?.readyState !== WebSocket.OPEN ||
      this.socket.bufferedAmount > MAX_BUFFERED_BYTES ||
      now - this.lastFrameSentAt < FRAME_INTERVAL_MS ||
      vector.length !== 1662 || !vector.every(v => Number.isFinite(v) && Math.abs(v) <= 3.4e38)
    )
      return;
    try {
      this.socket.send(JSON.stringify({ landmarks: vector, hasBothHands: bothHands }));
      this.lastFrameSentAt = now;
    } catch {
      this.setState('error', 'Kadrni model serveriga yuborib bo‘lmadi. Qayta ulanmoqda…');
      this.socket.close();
    }
  }

  disconnect() {
    this.remoteAllowed = false;
    this.closeTransport();
  }

  private closeTransport() {
    this.clearReconnectTimer();
    this.clearHealthCheckTimer();
    this.lastFrameSentAt = 0;
    this.reconnectAttempt = 0;
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.close();
      this.socket = null;
    }
    this.setState('disconnected');
  }
}

export const uzslInferenceService = new UzslInferenceService();

export const UZSL_LABELS: Record<string, string> = {
  assalomu_alaykum: 'Assalomu alaykum',
  bahor: 'Bahor',
  birga: 'Birga',
  "bo'sh": 'Bo‘sh',
  bosh_kiyim: 'Bosh kiyim',
  boshlanishi: 'Boshlanishi',
  bozor: 'Bozor',
  eshik: 'Eshik',
  futbol: 'Futbol',
  iltimos: 'Iltimos',
  internet: 'Internet',
  javob: 'Javob',
  jismoniy_tarbiya: 'Jismoniy tarbiya',
  karam: 'Karam',
  kartoshka: 'Kartoshka',
  kichik: 'Kichik',
  kitob: 'Kitob',
  "ko'prik": 'Ko‘prik',
  likopcha: 'Likopcha',
  maktab: 'Maktab',
  mehmonxona: 'Mehmonxona',
  mehribon: 'Mehribon',
  metro: 'Metro',
  musiqa: 'Musiqa',
  "o'simlik_yog'i": 'O‘simlik yog‘i',
  "o'ynash": 'O‘ynash',
  ochish: 'Ochish',
  ot: 'Ot',
  ovqat_tayyorlash: 'Ovqat tayyorlash',
  oxiri: 'Oxiri',
  poezd: 'Poezd',
  pomidor: 'Pomidor',
  qidirish: 'Qidirish',
  qish: 'Qish',
  "qo'ziqorin": 'Qo‘ziqorin',
  qor: 'Qor',
  "qorong'i": 'Qorong‘i',
  quyon: 'Quyon',
  restoran: 'Restoran',
  "sariyog'": 'Sariyog‘',
  shokolad: 'Shokolad',
  sovun: 'Sovun',
  stakan: 'Stakan',
  televizor: 'Televizor',
  tosh: 'Tosh',
  toza: 'Toza',
  turish: 'Turish',
  "yomg'ir": 'Yomg‘ir',
  yopish: 'Yopish',
  yordam_berish: 'Yordam berish',
};
