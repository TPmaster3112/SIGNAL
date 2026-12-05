import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SIGN_LANGUAGES } from '../data/signLanguages';

export function SignLanguagesPage() {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return term
      ? SIGN_LANGUAGES.filter((language) =>
          `${language.name} ${language.abbreviation} ${language.region}`
            .toLocaleLowerCase()
            .includes(term)
        )
      : SIGN_LANGUAGES;
  }, [query]);

  const useLanguage = (code: string) => {
    try {
      localStorage.setItem('signal-active-sign-language', code);
    } catch {
      /* navigation still works */
    }
    navigate('/talk');
  };

  return (
    <div className="language-page">
      <header className="language-hero">
        <div>
          <div className="eyebrow">
            <span className="live-dot" /> TIL · MADANIYAT · HAMJAMIYAT
          </div>
          <h1>
            Imo tillari
            <br />
            <em>bir xil emas.</em>
          </h1>
          <p>
            {SIGN_LANGUAGES.length} ta imo tili uchun o‘quv manbasini toping, tilni tanlang va
            SIGNAL’dagi shaxsiy lug‘atingizga ulang.
          </p>
        </div>
        <div className="language-orbit" aria-hidden="true">
          <span>ASL</span>
          <span>BSL</span>
          <span>JSL</span>
          <span>🤟</span>
          <i />
        </div>
      </header>

      <label className="language-search">
        <span aria-hidden="true">⌕</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Til, qisqartma yoki hududni qidiring…"
          aria-label="Imo tilini qidiring"
        />
        <kbd>
          {filtered.length} / {SIGN_LANGUAGES.length} TIL
        </kbd>
      </label>

      <div className="language-grid">
        {filtered.map((language, index) => (
          <article
            className="language-card"
            key={language.code}
            style={{ animationDelay: `${index * 45}ms` }}
          >
            <div className="language-card-top">
              <span className="language-initials">{language.initials}</span>
              <span className="language-region">{language.region}</span>
            </div>
            <div className="language-local">{language.abbreviation}</div>
            <h2>{language.name}</h2>
            <p>{language.resourceType}. Bu resurs shu tilga oid tashqi o‘quv materialini ochadi.</p>
            <div className="language-links">
              <a
                className="glass-pill inline-flex items-center gap-2 px-4 py-2 text-sm text-white/85 hover:text-white"
                href={language.resourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {language.resourceName} <span aria-hidden="true">↗</span>
              </a>
              <Link
                className="glass-pill inline-flex items-center gap-2 px-4 py-2 text-sm text-white/85 hover:text-white"
                to={`/my-signs?language=${encodeURIComponent(language.code)}`}
              >
                Shu til uchun imo qo‘shish <span aria-hidden="true">＋</span>
              </Link>
              <button
                className="glass-pill inline-flex items-center gap-2 px-4 py-2 text-sm text-white/85 hover:text-white"
                type="button"
                onClick={() => useLanguage(language.code)}
              >
                Muloqotda shu tilni tanlash <span aria-hidden="true">→</span>
              </button>
            </div>
          </article>
        ))}
      </div>
      {filtered.length === 0 && (
        <p className="empty-state">Mos til topilmadi. Boshqa nom yoki qisqartmani sinab ko‘ring.</p>
      )}

      <aside className="language-note">
        <span aria-hidden="true">✳</span>
        <p>
          <strong>Tarjima haqida ochiq ma’lumot:</strong> tilni tanlash SIGNAL’ning tanish tizimida
          shu tilga tegishli, o‘zingiz yozib olgan imolarni ajratadi. Bu tayyor tarjimon yoki rasmiy
          dars emas. Tashqi manbalarning videolari va lug‘atlari ularning o‘z saytida qoladi; SIGNAL
          ularga egalik qilmaydi.
        </p>
      </aside>
    </div>
  );
}
