import { ReactNode, useState, useEffect } from 'react';
import { Link, useLocation, NavLink, Outlet } from 'react-router-dom';
import { InteractiveDotGrid } from './InteractiveDotGrid';

const navigation = [
  { path: '/talk', label: 'Muloqot' },
  { path: '/dictionary', label: 'UzSL Lug‘at' },
  { path: '/expansion', label: 'Kengaytirish' },
  { path: '/model-lab', label: 'Model Lab' },
  { path: '/learn', label: 'UzSL O‘rganish' },
  { path: '/uzsl-data', label: 'UzSL ma’lumot yig‘ish' },
  { path: '/settings', label: 'Sozlamalar' },
];

export function Layout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className="min-h-screen relative flex flex-col bg-black">
      <InteractiveDotGrid />

      <header className={`relative z-10 w-full transition-all duration-300 ${
        scrolled ? 'bg-black/80 backdrop-blur-md border-b border-white/5' : 'bg-transparent'
      }`}>
        <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2 font-semibold text-xl text-white" aria-label="SIGNAL Home">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-green-500 via-emerald-500 to-lime-500 flex items-center justify-center text-black font-bold">S</span>
            SIGNAL
          </Link>
          <div className="hidden md:flex items-center gap-1">
            {navigation.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  `glass-pill px-4 py-2 text-sm font-medium ${
                    isActive
                      ? 'border-green-400/50 bg-green-500/20 text-green-200 shadow-[0_0_22px_rgba(34,197,94,0.22)]'
                      : 'text-white/70 hover:text-white'
                  }`
                }
                aria-current={location.pathname === item.path ? 'page' : undefined}
              >
                {item.label}
              </NavLink>
            ))}
          </div>
          <button
            className="md:hidden btn btn-ghost btn-sm"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-menu"
            aria-label={mobileMenuOpen ? 'Menyuni yopish' : 'Menyuni ochish'}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              aria-hidden="true"
            >
              {mobileMenuOpen ? (
                <path d="M6 6l12 12M6 18L18 6" />
              ) : (
                <path d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </nav>

        {mobileMenuOpen && (
          <nav
            id="mobile-menu"
            className="md:hidden py-4 border-t border-white/5 animate-slide-up bg-black/80 backdrop-blur-md"
            aria-label="Mobil menyu"
          >
            <div className="flex flex-col gap-1 px-4">
              {navigation.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) =>
                    `glass-pill px-4 py-3 text-base font-medium ${
                      isActive
                        ? 'border-green-400/50 bg-green-500/20 text-green-200'
                        : 'text-white/70 hover:text-white'
                    }`
                  }
                  onClick={() => setMobileMenuOpen(false)}
                  aria-current={location.pathname === item.path ? 'page' : undefined}
                >
                  {item.label}
                </NavLink>
              ))}
            </div>
          </nav>
        )}
      </header>

      <main className="relative z-10 flex-1">
        <div className="container-swiss py-8 md:py-12 px-4 sm:px-6 lg:px-8">
          {children}
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/5 py-6">
        <p className="mx-auto max-w-7xl text-center text-sm text-white/40">
          SIGNAL · Video qurilmada qoladi. UzSL nuqtalari serverga faqat roziligingiz bilan yuboriladi.
        </p>
      </footer>
    </div>
  );
}

export default Layout;
