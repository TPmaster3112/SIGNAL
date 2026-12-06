import { HashRouter, Routes, Route, Link, Outlet } from 'react-router-dom';
import { Layout } from './components/Layout';
import { LandingPage } from './pages/LandingPage';
import { TalkPage } from './pages/TalkPage';
import { MySignsPage } from './pages/MySignsPage';
import { QuickPhrasesPage } from './pages/QuickPhrasesPage';
import { TrackingLabPage } from './pages/TrackingLabPage';
import { SettingsPage } from './pages/SettingsPage';
import { EmergencyPage } from './pages/EmergencyPage';
import { SignLanguagesPage } from './pages/SignLanguagesPage';
import { PracticePage } from './pages/PracticePage';
import { DictionaryPage } from './pages/DictionaryPage';
import UzSLTrainingPage from './pages/UzSLTrainingPage';
import { Toaster } from './components/Toaster';

function AppLayout() {
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
}

function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route element={<AppLayout />}>
          <Route path="/talk" element={<TalkPage />} />
          <Route path="/my-signs" element={<MySignsPage />} />
          <Route path="/quick-phrases" element={<QuickPhrasesPage />} />
          <Route path="/tracking-lab" element={<TrackingLabPage />} />
          <Route path="/emergency" element={<EmergencyPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/sign-languages" element={<SignLanguagesPage />} />
          <Route path="/practice" element={<PracticePage />} />
          <Route path="/dictionary" element={<DictionaryPage />} />
          <Route path="/learn" element={<UzSLTrainingPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      <Toaster />
    </HashRouter>
  );
}

function NotFoundPage() {
  return (
    <section className="closing-cta" aria-labelledby="not-found-title">
      <div className="eyebrow">SAHIFA TOPILMADI</div>
      <h1 id="not-found-title">
        Bu yo‘l
        <br />
        <em>mavjud emas.</em>
      </h1>
      <p>Manzil noto‘g‘ri yozilgan yoki sahifa ko‘chirilgan bo‘lishi mumkin.</p>
      <Link to="/" className="action-primary">
        Bosh sahifaga qaytish <span aria-hidden="true">↗</span>
      </Link>
    </section>
  );
}

export default App;
