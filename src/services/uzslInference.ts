export type UzslModelState = 'disconnected' | 'connecting' | 'ready' | 'error';

export interface UzslPrediction {
  prediction: string | null;
  confidence: number | null;
  bufferSize: number;
  error?: string;
}

function configuredBaseUrl() {
  const configured = import.meta.env.VITE_UZSL_API_URL?.trim();
  return (configured || 'http://127.0.0.1:8000').replace(/\/$/, '');
}

class UzslInferenceService {
  private socket: WebSocket | null = null;
  private state: UzslModelState = 'disconnected';
  private listeners = new Set<(state: UzslModelState, detail?: string) => void>();
  private predictionListeners = new Set<(prediction: UzslPrediction) => void>();
  private waitingForReply = false;
  private cooldownFrames = 0;
  private absentFrames = 0;
  private detail = '';
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private healthCheckTimer: ReturnType<typeof setInterval> | null = null;
  private baseUrl = '';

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
        const healthy = await this.checkHealth();
        if (!healthy) {
          this.setState('error', 'Model serveri javob bermayapti. Qayta ulanmoqda…');
          this.disconnect();
          this.scheduleReconnect();
        }
      }
    }, 10000);
  }

  connect() {
    if (
      this.socket?.readyState === WebSocket.OPEN ||
      this.socket?.readyState === WebSocket.CONNECTING
    )
      return;
    this.disconnect();
    this.baseUrl = configuredBaseUrl();
    this.setState('connecting', `${this.baseUrl} ga ulanmoqda…`);
    const wsUrl = this.baseUrl.replace(/^http/, 'ws') + '/ws/infer';
    const socket = new WebSocket(wsUrl);
    this.socket = socket;
    socket.onopen = () => {
      this.reconnectAttempt = 0;
      this.setState('ready', 'Mahalliy UzSL modeli ulandi va tayyor');
      this.startHealthCheck();
    };
    socket.onmessage = (event) => {
      this.waitingForReply = false;
      try {
        const message = JSON.parse(event.data) as UzslPrediction;
        if (message.prediction) {
          this.cooldownFrames = 1;
          this.absentFrames = 0;
        }
        this.predictionListeners.forEach((listener) => listener(message));
      } catch {
        this.setState('error', 'Mahalliy modeldan o‘qib bo‘lmaydigan javob keldi');
      }
    };
    socket.onerror = () => {
      this.setState(
        'error',
        `Model serveriga ulanib bo‘lmadi (${this.baseUrl}). START_UZSL_MODEL.bat ni ishga tushiring va brauzerda http://127.0.0.1:8000/api/health ishlaganini tekshiring.`
      );
    };
    socket.onclose = () => {
      this.waitingForReply = false;
      this.clearHealthCheckTimer();
      if (this.state !== 'error') {
        this.setState('disconnected', 'UzSL modeli uzildi. Qayta ulanish rejalashtirildi…');
        this.scheduleReconnect();
      }
    };
  }

  sendFrame(vector: number[], bothHands: boolean) {
    if (
      this.socket?.readyState !== WebSocket.OPEN ||
      this.waitingForReply ||
      vector.length !== 1662
    )
      return;
    if (this.cooldownFrames > 0) {
      this.absentFrames = bothHands ? 0 : this.absentFrames + 1;
      if (this.absentFrames >= 6) this.cooldownFrames = 0;
    }
    this.waitingForReply = true;
    this.socket.send(
      JSON.stringify({ landmarks: vector, hasBothHands: bothHands && this.cooldownFrames === 0 })
    );
  }

  disconnect() {
    this.clearReconnectTimer();
    this.clearHealthCheckTimer();
    this.waitingForReply = false;
    this.cooldownFrames = 0;
    this.absentFrames = 0;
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
