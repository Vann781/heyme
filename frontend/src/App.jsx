import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { EventLinkPage } from './pages/EventLinkPage.jsx';
import { ResultsPage } from './pages/ResultsPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { AdminPage } from './pages/AdminPage.jsx';
import { PlatformPage } from './pages/PlatformPage.jsx';
import { HelpPage } from './pages/HelpPage.jsx';
import { PrivacyPage } from './pages/PrivacyPage.jsx';
import { Spinner } from './components/ui.jsx';

const centered = (
  <div className="flex min-h-screen items-center justify-center">
    <Spinner className="h-7 w-7" />
  </div>
);

/** Organizer-only area. Participants never sign in. */
function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return centered;
  return user ? children : <Navigate to="/login" replace />;
}

function LoginRoute() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to="/organizer" replace /> : <LoginPage />;
}

/** Platform super-admin only. */
function RequirePlatformAdmin({ children }) {
  const { user, loading } = useAuth();
  if (loading) return centered;
  if (!user) return <Navigate to="/login" replace />;
  return user.isAdmin ? children : <Navigate to="/organizer" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Public */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/e/:token" element={<EventLinkPage />} />
          <Route path="/results/:searchId" element={<ResultsPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          {/* Organizer */}
          <Route path="/login" element={<LoginRoute />} />
          <Route
            path="/platform"
            element={
              <RequirePlatformAdmin>
                <PlatformPage />
              </RequirePlatformAdmin>
            }
          />
          <Route
            path="/organizer"
            element={
              <RequireAuth>
                <AdminPage />
              </RequireAuth>
            }
          />
          <Route path="/admin" element={<Navigate to="/organizer" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
