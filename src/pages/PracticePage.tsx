import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSignStore } from '../store/signStore';

type ReviewRecord = {
  dueAt: number;
  intervalDays: number;
  repetitions: number;
  lastReviewedAt: number | null;
};
type ReviewMap = Record<string, ReviewRecord>;
const STORAGE_KEY = 'signal-review-progress-v1';
const DAY = 24 * 60 * 60 * 1000;

function readProgress(): ReviewMap {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        ([, item]) =>
          !!item && typeof item === 'object' && Number.isFinite((item as ReviewRecord).dueAt)
      )
    ) as ReviewMap;
  } catch {
    return {};
  }
}

export function PracticePage() {
  const { signs, loadSigns } = useSignStore();
  const [progress, setProgress] = useState<ReviewMap>(readProgress);
  const [now, setNow] = useState(Date.now());
  const [revealed, setRevealed] = useState(false);
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const [sessionIndex, setSessionIndex] = useState(0);
  const [sessionReviewed, setSessionReviewed] = useState(0);

  useEffect(() => {
    void loadSigns();
  }, [loadSigns]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const trainedSigns = useMemo(() => signs.filter((sign) => sign.samples.length > 0), [signs]);
  const dueSigns = useMemo(
    () =>
      trainedSigns
        .filter((sign) => (progress[sign.id]?.dueAt ?? 0) <= now)
        .sort((a, b) => (progress[a.id]?.dueAt ?? 0) - (progress[b.id]?.dueAt ?? 0)),
    [trainedSigns, progress, now]
  );
  const sessionSign = signs.find((sign) => sign.id === sessionIds[sessionIndex]);
  const sessionComplete = sessionIds.length > 0 && sessionIndex >= sessionIds.length;

  const startSession = () => {
    setSessionIds(dueSigns.map((sign) => sign.id));
    setSessionIndex(0);
    setSessionReviewed(0);
    setRevealed(false);
  };

  const review = (rating: 'again' | 'good' | 'easy') => {
    if (!sessionSign) return;
    const previous = progress[sessionSign.id];
    const priorInterval = previous?.intervalDays ?? 0;
    const repetitions = (previous?.repetitions ?? 0) + 1;
    const intervalDays =
      rating === 'again'
        ? 10 / (24 * 60)
        : rating === 'easy'
          ? Math.max(3, priorInterval * 2.5)
          : priorInterval < 1
            ? 1
            : priorInterval < 6
              ? 3
              : Math.round(priorInterval * 2);
    const updated = {
      ...progress,
      [sessionSign.id]: {
        dueAt: Date.now() + intervalDays * DAY,
        intervalDays,
        repetitions: rating === 'again' ? Math.max(0, repetitions - 1) : repetitions,
        lastReviewedAt: Date.now(),
      },
    };
    setProgress(updated);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      /* session still works if storage is unavailable */
    }
    setSessionIndex((index) => index + 1);
    setSessionReviewed((count) => count + 1);
    setRevealed(false);
  };

  return (
    <div className="practice-page">
      <header className="practice-header">
        <div>
          <div className="eyebrow">
            <span className="live-dot" /> SHAXSIY LUG‘AT UCHUN MASHQ
          </div>
          <h1>
            Esda saqlang.
            <br />
            <em>O‘zingizga mos.</em>
          </h1>
          <p>
            O‘zingiz yaratgan imolarni faol eslab ko‘ring. SIGNAL bu mashqni imo tili tarjimasi yoki
            rasmiy dars deb ko‘rsatmaydi.
          </p>
        </div>
        <div className="practice-count">
          <strong>{dueSigns.length}</strong>
          <span>bugun takrorlash</span>
        </div>
      </header>

      {trainedSigns.length === 0 ? (
        <section className="practice-empty card">
          <span className="practice-empty-icon" aria-hidden="true">
            ✳
          </span>
          <h2>Avval shaxsiy imo yarating</h2>
          <p>
            Imo nomini va ma’nosini kiriting, so‘ng kamerada bir nechta namuna yozing. Keyin shu
            lug‘atni muntazam takrorlab borishingiz mumkin.
          </p>
          <Link to="/my-signs" className="btn btn-primary">
            Imolarimni sozlash <span>↗</span>
          </Link>
        </section>
      ) : sessionSign ? (
        <section className="practice-session card" aria-labelledby="practice-prompt">
          <div className="practice-session-top">
            <span>
              MASHQ {sessionIndex + 1} / {sessionIds.length}
            </span>
            <span>{sessionReviewed} bajarildi</span>
          </div>
          <div
            className="practice-meter"
            role="progressbar"
            aria-label="Mashg‘ulot jarayoni"
            aria-valuemin={0}
            aria-valuemax={sessionIds.length}
            aria-valuenow={sessionIndex}
          >
            <span style={{ width: `${Math.round((sessionIndex / sessionIds.length) * 100)}%` }} />
          </div>
          <div className="practice-prompt">
            <div className="eyebrow">MA’NONI O‘QING, IMONI ESLANG</div>
            <h2 id="practice-prompt">{sessionSign.meaning}</h2>
            {!revealed ? (
              <p>Imoni o‘zingiz ko‘rsatib ko‘ring. Tayyor bo‘lsangiz, javobni oching.</p>
            ) : (
              <div className="practice-answer">
                <span>SIZ BERGAN NOM</span>
                <strong>{sessionSign.label}</strong>
                <small>{sessionSign.sampleCount} ta shaxsiy namuna</small>
              </div>
            )}
          </div>
          {!revealed ? (
            <button className="btn btn-primary" type="button" onClick={() => setRevealed(true)}>
              Javobni ko‘rsat <span>↓</span>
            </button>
          ) : (
            <div
              className="practice-ratings flex flex-wrap gap-3"
              aria-label="Imoni qanchalik eslaganingizni belgilang"
            >
              <button
                type="button"
                className="glass-pill practice-rating again flex flex-col items-start gap-1 p-4 text-left"
                onClick={() => review('again')}
              >
                <strong>Qayta ko‘raman</strong>
                <span>10 daqiqada</span>
              </button>
              <button
                type="button"
                className="glass-pill practice-rating good flex flex-col items-start gap-1 p-4 text-left"
                onClick={() => review('good')}
              >
                <strong>Esimda</strong>
                <span>Oraliqni uzaytirish</span>
              </button>
              <button
                type="button"
                className="glass-pill practice-rating easy flex flex-col items-start gap-1 p-4 text-left"
                onClick={() => review('easy')}
              >
                <strong>Oson</strong>
                <span>Uzoqroq muddat</span>
              </button>
            </div>
          )}
        </section>
      ) : sessionComplete ? (
        <section className="practice-empty card" aria-live="polite">
          <span className="practice-empty-icon" aria-hidden="true">
            ✓
          </span>
          <h2>Mashg‘ulot tugadi</h2>
          <p>
            {sessionReviewed} ta imo ko‘rib chiqildi. Keyingi takrorlash vaqti tanlagan
            baholaringizga qarab belgilanadi.
          </p>
          <button
            className="btn btn-outline"
            type="button"
            onClick={() => {
              setSessionIds([]);
              setSessionIndex(0);
              setRevealed(false);
            }}
          >
            Yakunlash
          </button>
        </section>
      ) : (
        <section className="practice-empty card">
          <span className="practice-empty-icon" aria-hidden="true">
            ✦
          </span>
          <h2>Bugungi mashq bajarildi</h2>
          <p>
            {trainedSigns.length} ta o‘rgatilgan imo bor. Yangi namuna qo‘shsangiz yoki belgilangan
            vaqt kelsa, navbat yana to‘ladi.
          </p>
          <Link to="/my-signs" className="btn btn-outline">
            Lug‘atni boshqarish <span>↗</span>
          </Link>
        </section>
      )}

      {trainedSigns.length > 0 && !sessionSign && !sessionComplete && dueSigns.length > 0 && (
        <div className="practice-start">
          <p>Shaxsiy imolar xotirada saqlanadi. Takrorlash jadvali shu brauzerda saqlanadi.</p>
          <button type="button" className="btn btn-primary" onClick={startSession}>
            Mashqni boshlash <span>↗</span>
          </button>
        </div>
      )}
      {trainedSigns.length > 0 && (
        <footer className="practice-footnote">
          {trainedSigns.length} o‘rgatilgan imo · {signs.length - trainedSigns.length} namuna
          kiritilmagan · Bu vosita ta’limiy tarjimon emas
        </footer>
      )}
    </div>
  );
}
