import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { dictionaryDraft, spellingKey } from '../services/uzslWordActions';
import { WordDialog } from '../components/WordDialog';
import { useSignStore, type Sign } from '../store/signStore';
import { PersonalSignPanel } from '../components/PersonalSignPanel';
import { showSuccess, showError } from '../components/Toaster';
import { PERSONAL_LANGUAGE_CODE, SIGN_LANGUAGES, getSignLanguage } from '../data/signLanguages';

const categories: Record<string, string> = {
  general: 'Общее', greeting: 'Приветствие', help: 'Помощь', medical: 'Медицина',
  emergency: 'Экстренные ситуации', food: 'Еда', travel: 'Поездки', feelings: 'Чувства', custom: 'Другое',
};

export function MySignsPage() {
  const [searchParams] = useSearchParams();
  const { signs, loadSigns, createSign, updateSign, deleteSign, searchSigns } = useSignStore();

  const [searchQuery, setSearchQuery] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const defaultLanguage = getSignLanguage(searchParams.get('language') ?? '')?.code ?? PERSONAL_LANGUAGE_CODE;
  const [draft] = useState(() => defaultLanguage === 'uzsl' ? dictionaryDraft(location.state?.dictionaryWord) : null);
  const [showCreateModal, setShowCreateModal] = useState(!!draft);
  const [editingSign, setEditingSign] = useState<Sign | null>(null);
  const newSignButton = useRef<HTMLButtonElement | null>(null);
  const formOpener = useRef<HTMLButtonElement | null>(null);
  const restoreFormFocus = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedSign = signs.find(item => item.id === selectedId);
  const [isRecording, setIsRecording] = useState(false);

  const emptyForm = { label: '', meaning: '', category: 'general', languageCode: defaultLanguage };
  const [formData, setFormData] = useState(draft ?? emptyForm);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const matches = showCreateModal && formData.label.trim() ? signs.filter(sign =>
    (sign.languageCode || PERSONAL_LANGUAGE_CODE) === formData.languageCode &&
    spellingKey(sign.label) === spellingKey(formData.label)) : [];

  // Consume a public dictionary link once. Reloading must not reopen a cancelled or saved draft.
  useEffect(() => {
    if (draft && location.state?.dictionaryWord) {
      navigate(location.pathname + location.search, { replace: true, state: null });
    }
  }, [draft, location, navigate]);

  const closeForm = (returnFocus = false) => {
    restoreFormFocus.current = returnFocus;
    if (!returnFocus) formOpener.current = null;
    setShowCreateModal(false);
    setEditingSign(null);
    setFormData(emptyForm);
    setSaveError('');
  };

  useEffect(() => {
    if (showCreateModal || editingSign || !restoreFormFocus.current) return;
    restoreFormFocus.current = false;
    const opener = formOpener.current;
    formOpener.current = null;
    const target = opener?.isConnected && !opener.disabled ? opener : newSignButton.current;
    if (target?.isConnected && !target.disabled) target.focus({ preventScroll: true });
  }, [showCreateModal, editingSign]);

  // Load signs on mount
  useEffect(() => {
    loadSigns();
  }, [loadSigns]);

  const filteredSigns = searchQuery ? searchSigns(searchQuery) : signs;

  // Handlers
  const handleCreateSign = async () => {
    if (!formData.label.trim() || !formData.meaning.trim()) {
      showError('Укажите название и значение жеста.');
      return;
    }

    setSaving(true);
    try {
      const newSign = await createSign(
        formData.label,
        formData.meaning,
        formData.category,
        formData.languageCode
      );
      closeForm();
      setSelectedId(newSign.id);
      showSuccess(`Жест «${newSign.label}» создан`);
    } catch {
      setSaveError('Не удалось создать жест. Проверьте свободное место и доступ к хранилищу браузера.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateSign = async () => {
    if (!editingSign || !formData.label.trim() || !formData.meaning.trim()) return;

    setSaving(true);
    try {
      await updateSign(editingSign.id, {
        label: formData.label,
        meaning: formData.meaning,
        category: formData.category,
        languageCode: formData.languageCode,
      });
      closeForm(true);
      showSuccess('Жест обновлён');
    } catch {
      setSaveError('Не удалось изменить жест. Проверьте свободное место и доступ к хранилищу браузера.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSign = async (sign: Sign) => {
    if (!window.confirm(`Удалить жест «${sign.label}» и все его примеры?`)) return;

    try {
      await deleteSign(sign.id);
      if (selectedSign?.id === sign.id) {
        setSelectedId(null);
      }
      showSuccess('Жест удалён');
    } catch {
      showError('Не удалось удалить жест');
    }
  };

  const handleEditSign = (sign: Sign) => {
    setEditingSign(sign);
    setFormData({
      label: sign.label,
      meaning: sign.meaning,
      category: sign.category,
      languageCode: sign.languageCode || PERSONAL_LANGUAGE_CODE,
    });
  };

  return (
    <div className="flex flex-col gap-6 min-w-0">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-display-sm">Мои жесты</h1>
          <p className="text-white/65 mt-1">
            Личный словарь на этом устройстве. Ваши примеры не меняют общую модель UzSL.
          </p>
          <Link to="/dictionary" className="mt-2 inline-block text-sm text-green-300 underline">Выбрать слово из словаря UzSL</Link>
        </div>
        <button
          ref={newSignButton}
          className="btn btn-primary"
          disabled={isRecording}
          onClick={event => {
            formOpener.current = event.currentTarget;
            setFormData(emptyForm);
            setShowCreateModal(true);
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Новый жест
        </button>
      </header>

      {/* Search */}
      <div className="relative max-w-md">
        <svg
          className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          type="search"
          className="input pl-10 pr-4"
          placeholder="Поиск по жестам"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Найти жест"
        />
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col md:flex-row gap-6 min-h-0">
        {/* Sign List */}
        <section
          className="w-full md:w-1/2 lg:w-1/3 flex flex-col min-w-0"
          aria-labelledby="signs-heading"
        >
          <h2 id="signs-heading" className="font-display font-bold text-heading-md mb-4">
            Личные жесты ({filteredSigns.length})
          </h2>

          <div className="max-h-64 overflow-y-auto space-y-2 md:max-h-[70vh]">
            {filteredSigns.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-white/45 p-8 text-center">
                <svg
                  width="64"
                  height="64"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  className="mb-4"
                  aria-hidden="true"
                >
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <p className="text-body">
                  {signs.length === 0
                    ? 'Добавьте первый жест.'
                    : 'Совпадений нет.'}
                </p>
                {signs.length === 0 && (
                  <button className="btn btn-primary mt-4" onClick={event => { formOpener.current = event.currentTarget; setShowCreateModal(true); }}>
                    Добавить первый жест
                  </button>
                )}
              </div>
            ) : (
              filteredSigns.map((sign) => (
                <article
                  key={sign.id}
                  className={`card p-4 flex flex-col gap-3 ${selectedSign?.id === sign.id ? 'border-lime shadow-sharp' : 'card-hover'}`}
                  onClick={() => {
                    if (isRecording) return;
                    setSelectedId(sign.id);
                  }}
                  aria-disabled={isRecording}
                  title={
                    isRecording ? 'Сначала выключите камеру' : undefined
                  }
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0 break-words">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="min-w-0 font-display font-bold text-heading-sm">
                          <button className="max-w-full truncate text-left" disabled={isRecording}
                            aria-label={'Открыть жест ' + sign.label} onClick={() => setSelectedId(sign.id)}>{sign.label}</button>
                        </h3>
                        <span className="badge badge-outline">{Object.prototype.hasOwnProperty.call(categories, sign.category) ? categories[sign.category] : sign.category}</span>
                      </div>
                      <span className="badge badge-lime mb-1">
                        {getSignLanguage(sign.languageCode)?.abbreviation || 'Личный'}
                      </span>
                      <p className="text-body-sm text-white/65 truncate">{sign.meaning}</p>
                      <div className="flex items-center gap-4 mt-2 text-micro text-white/45">
                        <span>
                          Примеров · {sign.sampleCount}
                        </span>
                        <span>•</span>
                        <span>{new Date(sign.updatedAt).toLocaleDateString()}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        className="btn btn-ghost btn-sm p-1.5"
                        disabled={isRecording}
                        onClick={(e) => {
                          e.stopPropagation();
                          formOpener.current = e.currentTarget;
                          handleEditSign(sign);
                        }}
                        aria-label={`Изменить ${sign.label}`}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          aria-hidden="true"
                        >
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button
                        className="btn btn-ghost btn-sm p-1.5 text-pink hover:bg-pink/10"
                        disabled={isRecording}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSign(sign);
                        }}
                        aria-label={`Удалить ${sign.label}`}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          aria-hidden="true"
                        >
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                      </button>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        {/* Detail / Training Panel */}
        <section
          className={`w-full md:w-1/2 lg:w-2/3 flex-col min-w-0 ${selectedSign ? 'flex' : 'hidden md:flex'}`}
          aria-labelledby="detail-heading"
        >
          {selectedSign ? (
            <PersonalSignPanel key={selectedSign.id} sign={selectedSign} active={isRecording}
              onActive={setIsRecording} openSign={setSelectedId} />
          ) : (
            <div className="card flex-1 flex flex-col items-center justify-center text-center">
              <svg
                width="96"
                height="96"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="text-white/15 mb-6"
                aria-hidden="true"
              >
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <h2 className="font-display font-bold text-heading-lg mb-2">Выберите жест</h2>
              <p className="text-white/65 mb-6 max-w-sm">
                Откройте жест из списка, чтобы записать примеры и проверить распознавание.
              </p>
              <button className="btn btn-primary" onClick={event => { formOpener.current = event.currentTarget; setShowCreateModal(true); }}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  aria-hidden="true"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Создать жест
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Create/Edit Modal */}
      {(showCreateModal || editingSign) && (
        <WordDialog titleId="modal-title" onDismiss={() => { if (!saving) closeForm(true); }}>
            <h3 id="modal-title" className="font-display font-bold text-heading-md mb-3 sm:mb-6">
              {editingSign ? 'Изменить жест' : 'Создать жест'}
            </h3>

            <fieldset className="min-w-0 space-y-2 sm:space-y-4" disabled={saving}>
              {showCreateModal && formData.languageCode === 'uzsl' && <p className="text-sm text-white/75">
                Проверьте текст. После создания жеста запишите свои примеры.
              </p>}
              <div>
                <label htmlFor="sign-label" className="label">
                  Название <span className="text-pink">*</span>
                </label>
                <input
                  id="sign-label"
                  type="text"
                  className="input"
                  value={formData.label}
                  onChange={(e) => setFormData((prev) => ({ ...prev, label: e.target.value }))}
                  placeholder="Например, Rahmat"
                  maxLength={50}
                  autoFocus
                />
              </div>

              <div>
                <label htmlFor="sign-meaning" className="label">
                  Значение <span className="text-pink">*</span>
                </label>
                <input
                  id="sign-meaning"
                  type="text"
                  className="input"
                  value={formData.meaning}
                  onChange={(e) => setFormData((prev) => ({ ...prev, meaning: e.target.value }))}
                  placeholder="Что означает жест"
                  maxLength={100}
                />
              </div>

              <div>
                <label htmlFor="sign-language" className="label">
                  Жестовый язык
                </label>
                <select
                  id="sign-language"
                  className="input"
                  value={formData.languageCode}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, languageCode: e.target.value }))
                  }
                >
                  <option value={PERSONAL_LANGUAGE_CODE}>Личный жест без указания языка</option>
                  {SIGN_LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.abbreviation} — {language.name}
                    </option>
                  ))}
                </select>
                <p className="text-micro text-white/50 mt-1">
                  Язык задаёт фильтр личных примеров.
                </p>
              </div>

              <div>
                <label htmlFor="sign-category" className="label">
                  Категория
                </label>
                <select
                  id="sign-category"
                  className="input"
                  value={formData.category}
                  onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                >
                  {Object.entries(categories).map(([code, title]) => <option value={code} key={code}>{title}</option>)}
                </select>
              </div>
              {matches.length > 0 && <div className="space-y-2 rounded-lg border border-amber-300/40 p-3 text-sm">
                <p>Такой жест уже есть. Откройте его или создайте свой вариант.</p>
                {matches.map(sign => <button key={sign.id} type="button" className="block text-left text-green-300 underline"
                  onClick={() => { closeForm(); setSelectedId(sign.id); }}>
                  Открыть сохранённый жест {sign.label} · {sign.meaning} · примеров {sign.sampleCount}
                </button>)}
              </div>}
              {saveError && <p role="alert" className="text-amber-200">{saveError}</p>}
            </fieldset>

            <div className="flex flex-wrap justify-end gap-2 mt-3 pt-2 border-t-2 border-white/15">
              <button className="btn btn-ghost" disabled={saving} onClick={() => closeForm(true)}>Отмена</button>
              <button
                className="btn btn-primary"
                onClick={editingSign ? handleUpdateSign : handleCreateSign}
                disabled={saving || !formData.label.trim() || !formData.meaning.trim()}
              >
                {editingSign ? 'Сохранить изменения' : matches.length ? 'Создать вариант' : 'Создать'}
              </button>
            </div>
        </WordDialog>
      )}

    </div>
  );
}
