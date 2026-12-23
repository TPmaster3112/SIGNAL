import { Link } from 'react-router-dom';
import { InteractiveDotGrid } from '../components/InteractiveDotGrid';

export function LandingPage() {
  return (
    <div className="min-h-screen relative flex flex-col bg-black">
      <InteractiveDotGrid />

      <header className="relative z-10 w-full">
        <nav className="mx-auto flex h-20 max-w-7xl items-center justify-between px-6 sm:px-8 lg:px-12">
          <Link to="/" className="flex items-center gap-3 font-semibold text-2xl text-white" aria-label="SIGNAL Home">
            <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-green-500 via-emerald-500 to-lime-500 flex items-center justify-center text-black font-bold text-xl">S</span>
            SIGNAL
          </Link>
          <div className="hidden md:flex items-center gap-2">
            <Link to="/talk" className="glass-pill px-6 py-3 text-white/90 hover:text-white transition-colors duration-300 text-sm font-medium min-w-[140px] text-center">
              Muloqot
            </Link>
          </div>
        </nav>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-16 sm:py-24">
        <div className="w-full max-w-5xl text-center">
          <h1 className="font-hero text-[min(11.5vw,3rem)] sm:text-6xl lg:text-7xl xl:text-8xl 2xl:text-9xl text-white tracking-tighter leading-[0.95]">
            GAPLAR TUGAGANDA,
            <br />
            <span className="font-medium">IMO DAVOM ETADI.</span>
          </h1>
          <p className="mt-8 text-xl sm:text-2xl lg:text-3xl text-white/60 max-w-3xl mx-auto leading-relaxed font-light tracking-wide">
            Imo, matn va ovoz orqali shaxsiy muloqot.
          </p>
          <div className="mt-16 flex flex-col sm:flex-row items-center justify-center gap-6">
            <Link
              to="/talk"
              className="btn btn-primary btn-lg relative w-full sm:w-auto px-12 py-5 text-lg overflow-hidden group"
            >
              <span className="relative z-10 flex items-center justify-center gap-3">
                Muloqotni boshlash
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              </span>
              {/* Animated shine overlay */}
              <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent -translate-x-full animate-shine" />
              {/* Border glow on hover */}
              <span className="absolute inset-0 rounded-full bg-gradient-to-r from-green-400 via-emerald-400 to-lime-400 opacity-0 group-hover:opacity-100 transition-opacity duration-300 blur-[2px]" />
            </Link>
            <a href={import.meta.env.BASE_URL + 'offline.html'} className="btn btn-outline btn-lg w-full sm:w-auto">
              Internetsiz matnli muloqot
            </a>
          </div>
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/5 py-8">
        <p className="mx-auto max-w-7xl text-center text-sm text-white/40">
          SIGNAL · Video qurilmada qoladi. UzSL nuqtalari serverga faqat roziligingiz bilan yuboriladi.
        </p>
      </footer>
    </div>
  );
}

export default LandingPage;