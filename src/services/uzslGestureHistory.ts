export interface UzslPredictionMessage {
  prediction: string | null;
  confidence: number | null;
  handsVisible?: boolean;
}

export interface RecognizedUzslGesture {
  id: number;
  ordinal: number;
  prediction: string;
  confidence: number;
  recognizedAt: number;
}

export interface UzslGestureUpdate {
  accepted: RecognizedUzslGesture | null;
  ready: boolean;
  candidate: { prediction: string; confidence: number } | null;
  awaitingRelease: boolean;
}

export type UzslRecognitionMode = 'isolated' | 'continuous-manual';

/** One accepted word per hand-visible gesture; hand release rearms recognition. */
export class UzslGestureHistory {
  private recentPredictions: Array<{ prediction: string; confidence: number }> = [];
  private entries: RecognizedUzslGesture[] = [];
  private armed = true;
  private nextId = 1;
  private mode: UzslRecognitionMode = 'isolated';
  private handsVisible = false;
  private awaitingRelease = false;

  constructor(private readonly now: () => number = Date.now) {}

  observe(message: UzslPredictionMessage): UzslGestureUpdate {
    if (message.handsVisible === false) {
      this.handsVisible = false;
      this.awaitingRelease = false;
      this.recentPredictions = [];
      this.armed = true;
      return { accepted: null, ready: this.isReady(), candidate: null, awaitingRelease: false };
    }

    if (message.handsVisible === true) this.handsVisible = true;

    if (!message.prediction) {
      return { accepted: null, ready: this.isReady(), candidate: this.getCandidate(), awaitingRelease: this.awaitingRelease };
    }

    if (this.awaitingRelease) {
      return { accepted: null, ready: this.isReady(), candidate: null, awaitingRelease: true };
    }

    this.recentPredictions.push({
      prediction: message.prediction,
      confidence: message.confidence ?? 0,
    });
    this.recentPredictions = this.recentPredictions.slice(-3);

    const confirmed = [...this.recentPredictions].reverse().find(
      (item) =>
        this.recentPredictions.filter(
          (candidate) => candidate.prediction === item.prediction
        ).length >= 2
    );
    if (!confirmed || this.mode === 'continuous-manual' || !this.armed) {
      return { accepted: null, ready: this.isReady(), candidate: this.getCandidate(), awaitingRelease: this.awaitingRelease };
    }

    const accepted = this.append(confirmed);
    this.armed = false;
    return { accepted, ready: this.isReady(), candidate: this.getCandidate(), awaitingRelease: this.awaitingRelease };
  }

  private append(candidate: { prediction: string; confidence: number }) {
    const accepted: RecognizedUzslGesture = {
      id: this.nextId++,
      ordinal: this.entries.length + 1,
      prediction: candidate.prediction,
      confidence: candidate.confidence,
      recognizedAt: this.now(),
    };
    this.entries = [...this.entries, accepted];
    return accepted;
  }

  setMode(mode: UzslRecognitionMode) {
    this.mode = mode;
    this.recentPredictions = [];
    this.armed = mode === 'continuous-manual' || !this.handsVisible;
  }

  getMode() {
    return this.mode;
  }

  isReady() {
    return this.mode === 'continuous-manual' || this.armed;
  }

  getCandidate() {
    if (this.mode !== 'continuous-manual' || this.awaitingRelease) return null;
    const confirmed = [...this.recentPredictions].reverse().find(
      (item) => this.recentPredictions.filter((candidate) => candidate.prediction === item.prediction).length >= 2
    );
    return confirmed ? { ...confirmed } : null;
  }

  acceptCandidate() {
    const candidate = this.getCandidate();
    if (!candidate) return null;
    const accepted = this.append(candidate);
    // Require fresh model results before another boundary can be confirmed.
    this.recentPredictions = [];
    return accepted;
  }

  resetPending() {
    this.recentPredictions = [];
    return this.getCandidate();
  }

  requiresReleaseAfterClear() {
    return this.awaitingRelease;
  }

  getHistory() {
    return [...this.entries];
  }

  undoLast() {
    this.entries = this.entries.slice(0, -1);
    this.entries = this.entries.map((entry, index) => ({ ...entry, ordinal: index + 1 }));
    return this.getHistory();
  }

  remove(id: number) {
    this.entries = this.entries.filter((entry) => entry.id !== id)
      .map((entry, index) => ({ ...entry, ordinal: index + 1 }));
    return this.getHistory();
  }

  clear() {
    this.entries = [];
    this.recentPredictions = [];
    this.awaitingRelease = this.handsVisible;
    // Clearing during a visible gesture must discard its pending model result.
    if (this.handsVisible && this.mode === 'isolated') this.armed = false;
    if (!this.handsVisible && this.mode === 'isolated') this.armed = true;
    return this.getHistory();
  }

  getSentence(labelFor: (prediction: string) => string) {
    return this.entries.map((item) => labelFor(item.prediction)).join(' ');
  }
}

export const uzslGestureHistory = new UzslGestureHistory();
