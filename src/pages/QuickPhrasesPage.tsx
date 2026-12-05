import { useState } from 'react';
import { speechService } from '../services/speech';
import { showSuccess, showError } from '../components/Toaster';

// Default phrase categories
const DEFAULT_CATEGORIES = {
  greeting: {
    label: 'SALOMLASHUV',
    icon: '👋',
    color: 'lime',
    phrases: [
      { id: 'g1', text: 'Salom' },
      { id: 'g2', text: 'Xayrli tong' },
      { id: 'g3', text: 'Xayrli kech' },
      { id: 'g4', text: 'Xayr' },
      { id: 'g5', text: 'Tanishganimdan xursandman' },
      { id: 'g6', text: 'Qalaysiz?' },
    ],
  },
  help: {
    label: 'YORDAM',
    icon: '🆘',
    color: 'pink',
    phrases: [
      { id: 'h1', text: 'Iltimos, menga yordam bering' },
      { id: 'h2', text: 'Yordamga muhtojman' },
      { id: 'h3', text: 'Tushunmadim' },
      { id: 'h4', text: 'Qayta ayta olasizmi?' },
      { id: 'h5', text: 'Iltimos, sekinroq gapiring' },
      { id: 'h6', text: 'Iltimos, yozib bering' },
    ],
  },
  daily: {
    label: 'KUNDALIK',
    icon: '💬',
    color: 'void',
    phrases: [
      { id: 'd1', text: 'Ha' },
      { id: 'd2', text: 'Yo‘q' },
      { id: 'd3', text: 'Iltimos' },
      { id: 'd4', text: 'Rahmat' },
      { id: 'd5', text: 'Kechirasiz' },
      { id: 'd6', text: 'Uzr' },
      { id: 'd7', text: 'Roziman' },
      { id: 'd8', text: 'Rozi emasman' },
      { id: 'd9', text: 'Balki' },
      { id: 'd10', text: 'Bilmayman' },
    ],
  },
  medical: {
    label: 'TIBBIYOT',
    icon: '🏥',
    color: 'pink',
    phrases: [
      { id: 'm1', text: 'Menga shifokor kerak' },
      { id: 'm2', text: 'Bir joyim og‘riyapti' },
      { id: 'm3', text: 'O‘zimni yomon his qilyapman' },
      { id: 'm4', text: 'Menga dori kerak' },
      { id: 'm5', text: 'Allergiyam bor' },
      { id: 'm6', text: 'Shifoxona qayerda?' },
      { id: 'm7', text: 'Tez yordam chaqiring' },
      { id: 'm8', text: 'Nafas olishim qiyin' },
    ],
  },
  emergency: {
    label: 'FAVQULODDA',
    icon: '🚨',
    color: 'pink',
    phrases: [
      { id: 'e1', text: 'Favqulodda xizmatlarga qo‘ng‘iroq qiling' },
      { id: 'e2', text: 'Hozir yordam kerak' },
      { id: 'e3', text: 'Xavfdaman' },
      { id: 'e4', text: 'Iltimos, oilamga qo‘ng‘iroq qiling' },
      { id: 'e5', text: 'Gapira olmayman' },
      { id: 'e6', text: 'Men kar/zaif eshitaman' },
      { id: 'e7', text: 'Tibbiy yordam kerak' },
      { id: 'e8', text: 'Yong‘in!' },
    ],
  },
  food: {
    label: 'OVQAT VA ICHIMLIK',
    icon: '🍽️',
    color: 'lime',
    phrases: [
      { id: 'f1', text: 'Qornim och' },
      { id: 'f2', text: 'Chanqadim' },
      { id: 'f3', text: 'Iltimos, suv bering' },
      { id: 'f4', text: 'Ayrim taomlarni iste’mol qila olmayman' },
      { id: 'f5', text: 'Men vegetarianman' },
      { id: 'f6', text: 'Yong‘oqqa allergiyam bor' },
      { id: 'f7', text: 'Hisobni olib keling, iltimos' },
      { id: 'f8', text: 'Yana bering, iltimos' },
    ],
  },
  travel: {
    label: 'SAYOHAT',
    icon: '🚌',
    color: 'void',
    phrases: [
      { id: 't1', text: 'Hojatxona qayerda?' },
      { id: 't2', text: 'Vokzal qayerda?' },
      { id: 't3', text: 'Menga taksi kerak' },
      { id: 't4', text: 'Bu qancha turadi?' },
      { id: 't5', text: 'Adashib qoldim' },
      { id: 't6', text: 'Xaritada ko‘rsatib bera olasizmi?' },
      { id: 't7', text: 'Aeroportga olib boring, iltimos' },
      { id: 't8', text: 'Mehmonxonaga, iltimos' },
    ],
  },
  feelings: {
    label: 'HIS-TUYG‘ULAR',
    icon: '😊',
    color: 'lime',
    phrases: [
      { id: 'fe1', text: 'Xursandman' },
      { id: 'fe2', text: 'Xafaman' },
      { id: 'fe3', text: 'Charchadim' },
      { id: 'fe4', text: 'Jahlim chiqdi' },
      { id: 'fe5', text: 'Qo‘rqyapman' },
      { id: 'fe6', text: 'Tushunmay qoldim' },
      { id: 'fe7', text: 'O‘zimni yaxshi his qilyapman' },
      { id: 'fe8', text: 'O‘zimni yomon his qilyapman' },
    ],
  },
} satisfies Record<
  string,
  {
    label: string;
    icon: string;
    color: 'lime' | 'pink' | 'void';
    phrases: { id: string; text: string }[];
  }
>;

type CategoryKey = keyof typeof DEFAULT_CATEGORIES;
type Phrase = { id: string; text: string };
type Category = { label: string; icon: string; color: 'lime' | 'pink' | 'void'; phrases: Phrase[] };

const CATEGORY_ORDER: CategoryKey[] = [
  'greeting',
  'help',
  'daily',
  'medical',
  'emergency',
  'food',
  'travel',
  'feelings',
];

function getColorClasses(color: 'lime' | 'pink' | 'void') {
  switch (color) {
    case 'lime':
      return {
        border: 'border-lime',
        bg: 'bg-lime/10',
        text: 'text-lime',
        hover: 'hover:bg-lime hover:text-void',
        badge: 'badge-lime',
      };
    case 'pink':
      return {
        border: 'border-pink',
        bg: 'bg-pink/10',
        text: 'text-pink',
        hover: 'hover:bg-pink hover:text-offwhite',
        badge: 'badge-pink',
      };
    default:
      return {
        border: 'border-white/15',
        bg: 'bg-graphite/10',
        text: 'text-white/85',
        hover: 'hover:bg-void hover:text-offwhite',
        badge: 'badge-void',
      };
  }
}

export function QuickPhrasesPage() {
  const [categories, setCategories] = useState<Record<CategoryKey, Category>>(() => {
    // Load from localStorage if available
    try {
      const stored = localStorage.getItem('signal-quick-phrases');
      if (stored) {
        const parsed = JSON.parse(stored);
        // Merge with defaults to ensure all categories exist
        return CATEGORY_ORDER.reduce(
          (acc, key) => {
            acc[key] = { ...DEFAULT_CATEGORIES[key], ...parsed[key] };
            return acc;
          },
          {} as Record<CategoryKey, Category>
        );
      }
    } catch {}
    return DEFAULT_CATEGORIES;
  });
  const [activeCategory, setActiveCategory] = useState<CategoryKey>('greeting');
  const [showEditModal, setShowEditModal] = useState<{
    category: CategoryKey;
    phrase: Phrase;
  } | null>(null);
  const [editText, setEditText] = useState('');
  const [showAddModal, setShowAddModal] = useState<CategoryKey | null>(null);
  const [newPhraseText, setNewPhraseText] = useState('');

  // Save to localStorage
  const saveCategories = (newCategories: Record<CategoryKey, Category>) => {
    setCategories(newCategories);
    localStorage.setItem('signal-quick-phrases', JSON.stringify(newCategories));
  };

  const speakPhrase = async (text: string) => {
    try {
      await speechService.speak(text);
      showSuccess(`Spoken: "${text}"`);
    } catch {
      showError('Speech could not be played. Check browser voice support in Settings.');
    }
  };

  const handleAddPhrase = (category: CategoryKey) => {
    if (!newPhraseText.trim()) return;
    const newCategories = { ...categories };
    newCategories[category] = {
      ...newCategories[category],
      phrases: [
        ...newCategories[category].phrases,
        { id: `${category}-${Date.now()}`, text: newPhraseText.trim() },
      ],
    };
    saveCategories(newCategories);
    setShowAddModal(null);
    setNewPhraseText('');
    showSuccess('Phrase added');
  };

  const handleEditPhrase = () => {
    if (!showEditModal || !editText.trim()) return;
    const newCategories = { ...categories };
    const { category, phrase } = showEditModal;
    newCategories[category] = {
      ...newCategories[category],
      phrases: newCategories[category].phrases.map((p) =>
        p.id === phrase.id ? { ...p, text: editText.trim() } : p
      ),
    };
    saveCategories(newCategories);
    setShowEditModal(null);
    setEditText('');
    showSuccess('Phrase updated');
  };

  const handleDeletePhrase = (category: CategoryKey, phraseId: string) => {
    if (!window.confirm('Delete this phrase?')) return;
    const newCategories = { ...categories };
    newCategories[category] = {
      ...newCategories[category],
      phrases: newCategories[category].phrases.filter((p) => p.id !== phraseId),
    };
    saveCategories(newCategories);
    showSuccess('Phrase deleted');
  };

  const handleReorderPhrases = (category: CategoryKey, fromIndex: number, toIndex: number) => {
    const newCategories = { ...categories };
    const phrases = [...newCategories[category].phrases];
    const [removed] = phrases.splice(fromIndex, 1);
    phrases.splice(toIndex, 0, removed);
    newCategories[category] = { ...newCategories[category], phrases };
    saveCategories(newCategories);
  };

  return (
    <div className="flex flex-col gap-6 sm:h-[calc(100vh-100px)]">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-display-sm">TEZKOR IBORALAR</h1>
          <p className="text-white/65 mt-1">
            Tez muloqot uchun iboralar. Ovoz chiqarish uchun iborani bosing.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="badge badge-outline">
            Ovoz: {speechService.getState().supported.tts ? 'mavjud' : 'mavjud emas'}
          </span>
        </div>
      </header>

      {/* Category Tabs */}
      <nav
        className="flex gap-2 overflow-x-auto pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0"
        aria-label="Phrase categories"
        role="tablist"
      >
        {CATEGORY_ORDER.map((key) => {
          const cat = categories[key];
          const colorClasses = getColorClasses(cat.color);
          const isActive = activeCategory === key;
          return (
            <button
              key={key}
              role="tab"
              aria-selected={isActive}
              aria-controls={`panel-${key}`}
              id={`tab-${key}`}
              onClick={() => setActiveCategory(key)}
              className={`btn btn-sm shrink-0 px-4 py-2 ${
                isActive
                  ? `${colorClasses.border} ${colorClasses.bg} ${colorClasses.text} font-medium`
                  : 'border-white/15 text-white/60 hover:border-white/30 hover:text-white'
              }`}
            >
              <span className="text-heading-sm" aria-hidden="true">
                {cat.icon}
              </span>
              <span className="hidden sm:inline">{cat.label}</span>
              <span className={`${colorClasses.badge} ml-2`}>{cat.phrases.length}</span>
            </button>
          );
        })}
      </nav>

      {/* Phrase Grid */}
      <section
        className="flex-1 overflow-y-auto"
        aria-labelledby={`tab-${activeCategory}`}
        role="tabpanel"
        id={`panel-${activeCategory}`}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {categories[activeCategory].phrases.map((phrase) => {
            const colorClasses = getColorClasses(categories[activeCategory].color);
            return (
              <article
                key={phrase.id}
                className={`card relative group ${colorClasses.border} ${colorClasses.bg} min-h-[120px] overflow-hidden touch-manipulation ${colorClasses.hover} transition-all duration-150`}
              >
                <button
                  type="button"
                  className={`absolute inset-0 flex items-center justify-center px-6 pb-8 pt-6 font-display font-bold text-heading-md text-center text-balance ${colorClasses.text}`}
                  onClick={() => speakPhrase(phrase.text)}
                  aria-label={`Speak: ${phrase.text}`}
                >
                  {phrase.text}
                </button>
                <div className="absolute z-10 top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    className="btn btn-ghost btn-sm p-1.5"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowEditModal({ category: activeCategory, phrase });
                      setEditText(phrase.text);
                    }}
                    aria-label={`Edit "${phrase.text}"`}
                  >
                    <svg
                      width="14"
                      height="14"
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
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeletePhrase(activeCategory, phrase.id);
                    }}
                    aria-label={`Delete "${phrase.text}"`}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
                <div className="absolute z-10 bottom-2 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                  <span className="badge badge-outline text-micro">Ovoz chiqarish</span>
                </div>
              </article>
            );
          })}

          {/* Add Phrase Button */}
          <button
            className="glass-pill border-2 border-dashed border-white/20 hover:border-green-400/50 hover:bg-green-500/5 flex flex-col items-center justify-center p-6 min-h-[120px] touch-manipulation text-white/60 hover:text-white"
            onClick={() => {
              setShowAddModal(activeCategory);
              setNewPhraseText('');
            }}
            aria-label="Add new phrase"
          >
            <svg
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="text-white/40 mb-2"
              aria-hidden="true"
            >
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span className="font-display font-bold text-heading-sm text-white/60">Add Phrase</span>
          </button>
        </div>

        {categories[activeCategory].phrases.length === 0 && (
          <div className="text-center py-16 text-white/45">
            <svg
              width="64"
              height="64"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="mx-auto mb-4"
              aria-hidden="true"
            >
              <rect x="2" y="3" width="20" height="14" rx="2" />
              <path d="M8 21h8M12 17v4" />
            </svg>
            <p className="text-body-lg mb-2">No phrases in this category</p>
            <p className="text-body-sm mb-6">Add your first phrase to get started</p>
            <button
              className="btn btn-accent"
              onClick={() => {
                setShowAddModal(activeCategory);
                setNewPhraseText('');
              }}
            >
              Add Phrase
            </button>
          </div>
        )}
      </section>

      {/* Footer Actions */}
      <footer className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t-2 border-white/15">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-white/45">
          <span>Maslahat: iborani bosib ovoz chiqaring</span>
          <span className="w-px h-4 bg-white/15"></span>
          <span>Tahrirlash yoki o‘chirish uchun yuqoridagi belgilarni tanlang</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn btn-outline btn-sm"
            onClick={() => {
              const newCategories = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
              saveCategories(newCategories);
              showSuccess('Reset to defaults');
            }}
          >
            Reset to Defaults
          </button>
        </div>
      </footer>

      {/* Add Phrase Modal */}
      {showAddModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowAddModal(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-modal-title"
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 id="add-modal-title" className="font-display font-bold text-heading-md mb-6">
              Add Phrase
            </h3>
            <div className="space-y-4">
              <div>
                <label htmlFor="new-phrase" className="label">
                  Phrase Text <span className="text-pink">*</span>
                </label>
                <input
                  id="new-phrase"
                  type="text"
                  className="input"
                  value={newPhraseText}
                  onChange={(e) => setNewPhraseText(e.target.value)}
                  placeholder="Enter phrase to add"
                  maxLength={200}
                  autoFocus
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6 pt-4 border-t-2 border-white/15">
              <button className="btn btn-ghost" onClick={() => setShowAddModal(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => handleAddPhrase(showAddModal!)}
                disabled={!newPhraseText.trim()}
              >
                Add Phrase
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Phrase Modal */}
      {showEditModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowEditModal(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-modal-title"
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 id="edit-modal-title" className="font-display font-bold text-heading-md mb-6">
              Edit Phrase
            </h3>
            <div className="space-y-4">
              <div>
                <label htmlFor="edit-phrase" className="label">
                  Phrase Text <span className="text-pink">*</span>
                </label>
                <input
                  id="edit-phrase"
                  type="text"
                  className="input"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  placeholder="Enter phrase text"
                  maxLength={200}
                  autoFocus
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6 pt-4 border-t-2 border-white/15">
              <button className="btn btn-ghost" onClick={() => setShowEditModal(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleEditPhrase}
                disabled={!editText.trim()}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
