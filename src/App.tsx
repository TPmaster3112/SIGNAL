import { Suspense, lazy } from 'react';
import { HashRouter, Routes, Route, Link, Outlet } from 'react-router-dom';
import { Layout } from './components/Layout';
import { LandingPage } from './pages/LandingPage';
import { Toaster } from './components/Toaster';

const TalkPage = lazy(() => import('./pages/TalkPage').then((m) => ({ default: m.TalkPage })));
const MySignsPage = lazy(() => import('./pages/MySignsPage').then((m) => ({ default: m.MySignsPage })));
const QuickPhrasesPage = lazy(() =>
  import('./pages/QuickPhrasesPage').then((m) => ({ default: m.QuickPhrasesPage }))
);
const TrackingLabPage = lazy(() =>
  import('./pages/TrackingLabPage').then((m) => ({ default: m.TrackingLabPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const EmergencyPage = lazy(() =>
  import('./pages/EmergencyPage').then((m) => ({ default: m.EmergencyPage }))
);
const SignLanguagesPage = lazy(() =>
  import('./pages/SignLanguagesPage').then((m) => ({ default: m.SignLanguagesPage }))
);
const PracticePage = lazy(() =>
  import('./pages/PracticePage').then((m) => ({ default: m.PracticePage }))
);
const DictionaryPage = lazy(() =>
  import('./pages/DictionaryPage').then((m) => ({ default: m.DictionaryPage }))
);
const UzSLClipPage = lazy(() => import('./pages/UzSLClipPage'));
const UzSLResearchPage = lazy(() => import('./pages/UzSLResearchPage'));
const UzSLTrainingPage = lazy(() => import('./pages/UzSLTrainingPage'));
const UzSLDataCollectionPage = lazy(() => import('./pages/UzSLDataCollectionPage'));
const ExpansionDashboardPage = lazy(() => import('./pages/ExpansionDashboardPage'));
const UzSLCollectionTasksPage = lazy(() => import('./pages/UzSLCollectionTasksPage'));
const UzSLModelLabPage = lazy(() => import('./pages/UzSLModelLabPage'));

function RouteLoadingFallback() {
  return (
    <div className="py-16 text-center text-sm text-white/55" role="status" aria-live="polite">
      Sahifa yuklanmoqda...
    </div>
  );
}

function AppLayout() {
  return (
    <Layout>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Outlet />
      </Suspense>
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
          <Route path="/uzsl-clip" element={<UzSLClipPage />} />
          <Route path="/uzsl-research" element={<UzSLResearchPage />} />
          <Route path="/learn" element={<UzSLTrainingPage />} />
          <Route path="/uzsl-data" element={<UzSLDataCollectionPage />} />
          <Route path="/expansion" element={<ExpansionDashboardPage />} />
          <Route path="/collection-tasks" element={<UzSLCollectionTasksPage />} />
          <Route path="/model-lab" element={<UzSLModelLabPage />} />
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
