import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { homePathForRole } from './utils/roles';
import ProtectedRoute from './components/ProtectedRoute';
import SidebarLayout from './components/SidebarLayout';
import AdminDashboardPage from './pages/AdminDashboardPage';
import AdminInvitesPage from './pages/AdminInvitesPage';
import AdminPeoplePage from './pages/AdminPeoplePage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import LoginPage from './pages/LoginPage';
import ReportsPage from './pages/ReportsPage';
import SubmitUpdatePage from './pages/SubmitUpdatePage';
import UpdatesListPage from './pages/UpdatesListPage';

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="fullscreen-loader" role="status" aria-live="polite">
        <div className="spinner" />
        <p>Loading workspace...</p>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return user.role === 'intern' ? (
    <SubmitUpdatePage />
  ) : (
    <Navigate to={homePathForRole(user.role)} replace />
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<SidebarLayout />}>
              <Route path="/" element={<HomeRedirect />} />
              <Route path="/updates" element={<UpdatesListPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/change-password" element={<ChangePasswordPage />} />

              <Route element={<ProtectedRoute allowedRoles={['intern']} />}>
                <Route path="/submit" element={<SubmitUpdatePage />} />
                <Route path="/progress" element={<AdminDashboardPage scope="intern" />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={['mentor']} />}>
                <Route path="/mentor" element={<AdminDashboardPage scope="mentor" />} />
              </Route>

              <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
                <Route path="/admin" element={<AdminDashboardPage scope="admin" />} />
                <Route path="/admin/invites" element={<AdminInvitesPage />} />
                <Route path="/admin/people" element={<AdminPeoplePage />} />
                <Route path="/admin/change-password" element={<Navigate to="/change-password" replace />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
