export interface Voice {
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

export function speechLanguageLabel(tag: string): string {
  const parts = tag.split('-');
  const languageCode = parts[0];
  const regionCode = parts.slice(1).find((part) => /^[A-Z]{2}$|^\\d{3}$/.test(part));
  try {
    const language =
      new Intl.DisplayNames(['uz'], { type: 'language' }).of(languageCode) || languageCode;
    const region = regionCode
      ? new Intl.DisplayNames(['uz'], { type: 'region' }).of(regionCode)
      : undefined;
    return region ? `${language} (${region})` : language;
  } catch {
    return tag;
  }
}

export function getSpeechLanguageOptions(voices: Voice[]): Array<{ tag: string; label: string }> {
  return [...new Set(voices.map((voice) => voice.lang).filter(Boolean))]
    .map((tag) => ({ tag, label: speechLanguageLabel(tag) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'uz'));
}

export interface SpeechState {
  voices: Voice[];
  selectedVoice: Voice | null;
  isSpeaking: boolean;
  isListening: boolean;
  transcript: string;
  error: string | null;
  supported: {
    tts: boolean;
    stt: boolean;
  };
}

class SpeechService {
  private state: SpeechState = {
    voices: [],
    selectedVoice: null,
    isSpeaking: false,
    isListening: false,
    transcript: '',
    error: null,
    supported: {
      tts: 'speechSynthesis' in window,
      stt: 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window,
    },
  };

  private listeners: Set<(state: SpeechState) => void> = new Set();
  private synthesis: SpeechSynthesis | null = null;
  private recognition: any = null;
  private utterance: SpeechSynthesisUtterance | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      this.synthesis = window.speechSynthesis;
      this.loadVoices();
      this.setupSTT();
    }
  }

  subscribe(listener: (state: SpeechState) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((listener) => listener({ ...this.state }));
  }

  private loadVoices() {
    if (!this.synthesis) return;

    const voices = this.synthesis.getVoices();
    this.state.voices = voices.map((v) => ({
      name: v.name,
      lang: v.lang,
      localService: v.localService,
      default: v.default,
    }));

    let savedLanguage = '';
    try {
      savedLanguage = localStorage.getItem('signal-tts-language') || '';
    } catch {
      /* use the browser default */
    }
    // Respect the selected language after async voice refresh; never expose provider names as the choice.
    const preferred =
      this.state.voices.find((v) => v.lang === savedLanguage) ||
      this.state.voices.find((v) => v.lang.toLowerCase().startsWith('uz')) ||
      this.state.voices.find((v) => v.localService) ||
      this.state.voices.find((v) => v.lang.startsWith('en')) ||
      this.state.voices[0];

    if (preferred) {
      this.state.selectedVoice = preferred;
    }

    this.notify();

    // Chrome loads voices asynchronously
    if (this.state.voices.length === 0) {
      this.synthesis.addEventListener('voiceschanged', () => this.loadVoices());
    }
  }

  private setupSTT() {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    this.recognition = new SpeechRecognition();
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.lang = 'uz-UZ';

    this.recognition.onresult = (event: any) => {
      let finalTranscript = '';
      let interimTranscript = '';

      for (let i = 0; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcript;
        } else {
          interimTranscript += transcript;
        }
      }

      this.state.transcript = finalTranscript + interimTranscript;
      this.notify();
    };

    this.recognition.onerror = (event: any) => {
      this.state.error = `Speech recognition error: ${event.error}`;
      this.state.isListening = false;
      this.notify();
    };

    this.recognition.onend = () => {
      this.state.isListening = false;
      this.notify();
    };
  }

  speak(text: string): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.synthesis) {
        reject(new Error('Speech synthesis not supported'));
        return;
      }

      this.stop();

      this.utterance = new SpeechSynthesisUtterance(text);
      this.utterance.voice = this.state.selectedVoice
        ? this.synthesis.getVoices().find((v) => v.name === this.state.selectedVoice!.name) || null
        : null;
      this.utterance.rate = 1;
      this.utterance.pitch = 1;
      this.utterance.volume = 1;

      this.utterance.onstart = () => {
        this.state.isSpeaking = true;
        this.notify();
      };

      this.utterance.onend = () => {
        this.state.isSpeaking = false;
        this.utterance = null;
        this.notify();
        resolve();
      };

      this.utterance.onerror = (event) => {
        this.state.isSpeaking = false;
        this.utterance = null;
        this.state.error = `Speech synthesis error: ${event.error}`;
        this.notify();
        reject(new Error(event.error));
      };

      this.synthesis.speak(this.utterance);
    });
  }

  stop() {
    if (this.synthesis) {
      this.synthesis.cancel();
    }
    if (this.utterance) {
      this.utterance = null;
    }
    this.state.isSpeaking = false;
    this.notify();
  }

  setVoice(voice: Voice) {
    this.state.selectedVoice = voice;
    try {
      localStorage.setItem('signal-tts-language', voice.lang);
    } catch {
      /* preference still works for this session */
    }
    this.notify();
  }

  setVoiceLanguage(languageTag: string) {
    const options = this.state.voices.filter((voice) => voice.lang === languageTag);
    const selected =
      options.find((voice) => voice.localService && voice.default) ||
      options.find((voice) => voice.localService) ||
      options.find((voice) => voice.default) ||
      options[0];
    if (!selected) return;
    this.state.selectedVoice = selected;
    try {
      localStorage.setItem('signal-tts-language', languageTag);
    } catch {
      /* preference still works for this session */
    }
    this.notify();
  }

  async startListening(): Promise<void> {
    if (!this.recognition) {
      this.state.error = 'Speech recognition not supported in this browser';
      this.notify();
      return;
    }

    if (this.state.isListening) return;

    this.state.transcript = '';
    this.state.error = null;

    try {
      this.recognition.start();
      this.state.isListening = true;
      this.notify();
    } catch (error) {
      this.state.error = 'Failed to start speech recognition';
      this.notify();
    }
  }

  stopListening() {
    if (this.recognition && this.state.isListening) {
      this.recognition.stop();
      this.state.isListening = false;
      this.notify();
    }
  }

  getTranscript(): string {
    return this.state.transcript;
  }

  setRecognitionLanguage(language: string) {
    if (this.recognition && typeof language === 'string' && language.trim()) {
      this.recognition.lang = language;
    }
  }

  clearTranscript() {
    this.state.transcript = '';
    this.notify();
  }

  getState(): SpeechState {
    return { ...this.state };
  }
}

export const speechService = new SpeechService();
