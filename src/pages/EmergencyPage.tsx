import { useState } from 'react';
import { speechService } from '../services/speech';
import { showSuccess } from '../components/Toaster';

const EMERGENCY_CARDS = [
  {
    id: 'medical',
    icon: '🏥',
    title: 'I NEED MEDICAL HELP',
    subtitle: 'Please call a doctor or ambulance',
    color: 'pink' as const,
    priority: 1,
  },
  {
    id: 'emergency',
    icon: '🚨',
    title: 'CALL EMERGENCY SERVICES',
    subtitle: 'Dial 911 (US) / 112 (EU) / Local emergency number',
    color: 'pink' as const,
    priority: 1,
  },
  {
    id: 'cannot-speak',
    icon: '🔇',
    title: 'I CANNOT SPEAK',
    subtitle: 'I am deaf / non-speaking. Please communicate via text or writing.',
    color: 'void' as const,
    priority: 2,
  },
  {
    id: 'contact-family',
    icon: '👨‍👩‍👧‍👦',
    title: 'PLEASE CONTACT MY FAMILY',
    subtitle: 'My emergency contact information is in my wallet/phone',
    color: 'void' as const,
    priority: 2,
  },
  {
    id: 'assistance',
    icon: '🆘',
    title: 'I NEED ASSISTANCE',
    subtitle: 'Please help me. I cannot communicate verbally.',
    color: 'lime' as const,
    priority: 3,
  },
  {
    id: 'lost',
    icon: '📍',
    title: 'I AM LOST',
    subtitle: 'Please help me find my way or contact someone who can help.',
    color: 'void' as const,
    priority: 3,
  },
  {
    id: 'allergic',
    icon: '⚠️',
    title: 'I HAVE A SEVERE ALLERGY',
    subtitle: 'I need an EpiPen / antihistamine. Check my medical ID.',
    color: 'pink' as const,
    priority: 1,
  },
  {
    id: 'pain',
    icon: '😣',
    title: 'I AM IN SEVERE PAIN',
    subtitle: 'Please get medical help immediately.',
    color: 'pink' as const,
    priority: 1,
  },
];

type EmergencyCard = (typeof EMERGENCY_CARDS)[0];

function getColorClasses(color: 'lime' | 'pink' | 'void') {
  switch (color) {
    case 'lime':
      return {
        bg: 'bg-lime',
        text: 'text-void',
        cardText: 'text-lime',
        cardMuted: 'text-lime/70',
        border: 'border-lime',
        icon: 'text-void',
      };
    case 'pink':
      return {
        bg: 'bg-pink',
        text: 'text-offwhite',
        cardText: 'text-pink',
        cardMuted: 'text-pink/75',
        border: 'border-pink',
        icon: 'text-offwhite',
      };
    default:
      return {
        bg: 'bg-void',
        text: 'text-offwhite',
        cardText: 'text-white/85',
        cardMuted: 'text-white/55',
        border: 'border-white/15',
        icon: 'text-offwhite',
      };
  }
}

function EmergencyCardComponent({
  card,
  isExpanded,
  onToggle,
  onSpeak,
}: {
  card: EmergencyCard;
  isExpanded: boolean;
  onToggle: () => void;
  onSpeak: () => void;
}) {
  const colors = getColorClasses(card.color);

  if (isExpanded) {
    return (
      <div
        className="fixed inset-0 z-modal flex items-center justify-center p-4 animate-fade-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`expanded-${card.id}`}
      >
        <div
          className={`w-full max-w-4xl ${colors.bg} ${colors.border} border-4 p-8 md:p-16 text-center`}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="absolute top-4 right-4 btn btn-ghost p-2"
            onClick={onToggle}
            aria-label="Close"
            style={{ color: colors.text }}
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>

          <div className="flex flex-col items-center justify-center min-h-[60vh]">
            <span className="text-8xl md:text-9xl mb-6" aria-hidden="true">
              {card.icon}
            </span>
            <h2
              id={`expanded-${card.id}`}
              className={`font-display font-black text-display-xl md:text-display-lg mb-6 text-balance ${colors.text}`}
            >
              {card.title}
            </h2>
            <p className={`text-body-lg md:text-heading-md mb-10 max-w-2xl ${colors.text}/90`}>
              {card.subtitle}
            </p>

            <button
              className={`btn btn-xl px-10 py-5 border-2 font-black ${
                colors.bg === 'bg-lime'
                  ? 'border-black/25 bg-black/10 text-void'
                  : 'border-white/30 bg-white/15 text-offwhite'
              }`}
              onClick={onSpeak}
              disabled={speechService.getState().isSpeaking}
            >
              {speechService.getState().isSpeaking ? (
                <>
                  <span className="spinner spinner-sm" style={{ borderColor: colors.text }}></span>
                  Speaking...
                </>
              ) : (
                <>
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    aria-hidden="true"
                  >
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                  SPEAK THIS MESSAGE
                </>
              )}
            </button>

            <p className={`mt-6 text-caption ${colors.text}/60`}>Tap outside or press × to close</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <article
      className={`card relative overflow-hidden ${colors.border} transition-all duration-200 hover:shadow-sharp-lg`}
      onClick={onToggle}
    >
      <div className="absolute top-0 right-0 w-16 h-16 opacity-5" aria-hidden="true">
        <span className="text-6xl">{card.icon}</span>
      </div>

      <div className="relative flex flex-col items-center justify-center p-6 min-h-[160px] text-center">
        <span className="text-4xl md:text-5xl mb-3" aria-hidden="true">
          {card.icon}
        </span>
        <h3
          className={`font-display font-bold text-heading-lg md:text-display-sm mb-2 text-balance ${colors.cardText}`}
        >
          {card.title}
        </h3>
        <p className={`text-body-sm md:text-body mb-4 ${colors.cardMuted} max-w-xs`}>
          {card.subtitle}
        </p>

        <div className="flex items-center justify-center gap-2">
          <span
            className={`badge ${colors.bg === 'bg-lime' ? 'badge-lime' : colors.bg === 'bg-pink' ? 'badge-pink' : 'badge-void'}`}
          >
            Tap to expand
          </span>
          <button
            className={`btn btn-ghost btn-sm p-2 ${colors.cardText} hover:bg-current/10`}
            onClick={(e) => {
              e.stopPropagation();
              onSpeak();
            }}
            disabled={speechService.getState().isSpeaking}
            aria-label={`Speak: ${card.title}`}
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
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Priority indicator */}
      <div
        className="absolute bottom-0 left-0 right-0 h-1"
        style={{
          backgroundColor:
            card.priority === 1 ? '#FF4DCE' : card.priority === 2 ? '#111111' : '#C7FF00',
        }}
        aria-hidden="true"
      />
    </article>
  );
}

export function EmergencyPage() {
  const [expandedCard, setExpandedCard] = useState<string | null>(null);
  const [customMessage, setCustomMessage] = useState('');
  const [showCustom, setShowCustom] = useState(false);

  const speakMessage = async (text: string) => {
    await speechService.speak(text);
    showSuccess('Message spoken');
  };

  const speakCustom = async () => {
    if (customMessage.trim()) {
      await speechService.speak(customMessage);
      showSuccess('Custom message spoken');
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-100px)] gap-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b-2 border-white/15 pb-4">
        <div>
          <h1 className="font-display font-bold text-display-sm">EMERGENCY</h1>
          <p className="text-white/65 mt-1">
            Large, clear messages for urgent communication. Tap to expand and speak.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`badge ${speechService.getState().supported.tts ? 'badge-lime' : 'badge-pink'}`}
          >
            Speech: {speechService.getState().supported.tts ? 'Ready' : 'Unavailable'}
          </span>
        </div>
      </header>

      {/* Custom Message Input */}
      <section className="card" aria-labelledby="custom-heading">
        <div className="flex items-center justify-between mb-4">
          <h2 id="custom-heading" className="font-display font-bold text-heading-md">
            Custom Message
          </h2>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setShowCustom(!showCustom)}
            aria-expanded={showCustom}
            aria-controls="custom-message-input"
          >
            {showCustom ? 'Hide' : 'Show'} Custom Input
          </button>
        </div>

        {showCustom && (
          <div id="custom-message-input" className="space-y-4 animate-slide-up">
            <textarea
              className="textarea"
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              placeholder="Type your emergency message here..."
              rows={3}
              aria-label="Custom emergency message"
            />
            <div className="flex gap-3">
              <button
                className="btn btn-accent btn-lg flex-1"
                onClick={speakCustom}
                disabled={!customMessage.trim() || speechService.getState().isSpeaking}
              >
                {speechService.getState().isSpeaking ? (
                  <>
                    <span className="spinner spinner-sm"></span>
                    Speaking...
                  </>
                ) : (
                  <>
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                    Speak Message
                  </>
                )}
              </button>
              <button
                className="btn btn-outline"
                onClick={() => {
                  setCustomMessage('');
                  setShowCustom(false);
                }}
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Emergency Cards */}
      <section aria-labelledby="cards-heading">
        <h2 id="cards-heading" className="sr-only">
          Emergency Communication Cards
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {EMERGENCY_CARDS.map((card) => (
            <EmergencyCardComponent
              key={card.id}
              card={card}
              isExpanded={expandedCard === card.id}
              onToggle={() => setExpandedCard(expandedCard === card.id ? null : card.id)}
              onSpeak={() => speakMessage(`${card.title}. ${card.subtitle}`)}
            />
          ))}
        </div>
      </section>

      {/* Quick Access Bar */}
      <section className="card border-pink" aria-labelledby="quick-heading">
        <h3 id="quick-heading" className="font-display font-bold text-heading-md mb-4 text-pink">
          Highest Priority
        </h3>
        <div className="flex flex-wrap gap-3">
          {EMERGENCY_CARDS.filter((c) => c.priority === 1).map((card) => {
            return (
              <button
                key={card.id}
                className={`btn btn-lg flex-1 min-w-[200px] touch-manipulation ${
                  card.color === 'lime'
                    ? 'border-lime/40 bg-lime/15 text-lime'
                    : card.color === 'pink'
                      ? 'border-pink/40 bg-pink/15 text-pink'
                      : 'border-white/20 bg-white/5 text-white'
                }`}
                onClick={() => speakMessage(`${card.title}. ${card.subtitle}`)}
                aria-label={`Speak: ${card.title}`}
              >
                <span className="text-heading-sm" aria-hidden="true">
                  {card.icon}
                </span>
                <span className="hidden sm:inline">{card.title}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Instructions */}
      <section className="card" aria-labelledby="instructions-heading">
        <h3 id="instructions-heading" className="font-display font-bold text-heading-md mb-4">
          How to Use
        </h3>
        <ol className="space-y-3 text-body text-white/75">
          <li className="flex gap-3">
            <span className="badge badge-lime flex-shrink-0">1</span>
            <span>Tap any card to expand it full-screen for maximum visibility</span>
          </li>
          <li className="flex gap-3">
            <span className="badge badge-lime flex-shrink-0">2</span>
            <span>Press "Speak" to have the message read aloud (requires speech support)</span>
          </li>
          <li className="flex gap-3">
            <span className="badge badge-lime flex-shrink-0">3</span>
            <span>Show the expanded card to someone nearby for immediate communication</span>
          </li>
          <li className="flex gap-3">
            <span className="badge badge-lime flex-shrink-0">4</span>
            <span>Use "Custom Message" for situations not covered by preset cards</span>
          </li>
        </ol>
        <div className="mt-6 p-4 bg-graphite/20 border-2 border-white/15">
          <p className="font-bold text-body mb-2">Important Notes</p>
          <ul className="space-y-1 text-body-sm text-white/65">
            <li>• This works offline - no internet required for text display</li>
            <li>• Speech synthesis uses browser built-in voices (may vary by device)</li>
            <li>• For true emergencies, always call local emergency services directly</li>
            <li>• Keep your phone charged and accessible</li>
            <li>• Consider carrying a physical emergency card as backup</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
