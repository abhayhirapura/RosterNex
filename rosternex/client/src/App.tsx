import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './lib/auth';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { AppShell } from './components/layout/AppShell';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { EmployeeDashboardPage } from './pages/EmployeeDashboardPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { BrandsPage } from './pages/BrandsPage';
import { ProcessesPage } from './pages/ProcessesPage';
import { PodsPage } from './pages/PodsPage';
import { AssignmentsPage } from './pages/AssignmentsPage';
import { LeavesPage } from './pages/LeavesPage';
import { RosterPage } from './pages/roster/RosterPage';
import { ConflictCenterPage } from './pages/ConflictCenterPage';
import { SettingsPage } from './pages/SettingsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { AuditPage } from './pages/AuditPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return <>{children}</>;
}

const ROLE_ROUTES: Record<string, string[]> = {
  employee: ['/employee-dashboard', '/my-roster', '/leaves', '/notifications'],
  podLead: [
    '/', '/roster', '/conflicts', '/leaves', '/assignments', '/employees', '/brands',
    '/processes', '/pods', '/notifications', '/my-roster',
  ],
};

function RoleGuard({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <>{children}</>;
  const allowed = ROLE_ROUTES[user.role];
  if (!allowed) return <>{children}</>;
  const path = location.pathname;
  const ok =
    allowed.includes(path) ||
    allowed.some((a) => a !== '/' && path.startsWith(a)) ||
    (path === '/' && allowed.includes('/'));
  if (!ok) return <Navigate to={user.role === 'employee' ? '/my-roster' : '/roster/company'} replace />;
  return <>{children}</>;
}

export default function App() {
  const location = useLocation();
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="*"
        element={
          <RequireAuth>
            <RoleGuard>
              <AppShell>
                <ErrorBoundary key={location.pathname} page>
                  <Routes>
                    <Route path="/" element={<DashboardPage />} />
                    <Route path="/employee-dashboard" element={<EmployeeDashboardPage />} />
                    <Route path="/employees" element={<EmployeesPage />} />
                    <Route path="/brands" element={<BrandsPage />} />
                    <Route path="/processes" element={<ProcessesPage />} />
                    <Route path="/pods" element={<PodsPage />} />
                    <Route path="/assignments" element={<AssignmentsPage />} />
                    <Route path="/leaves" element={<LeavesPage />} />
                    <Route path="/roster/:view" element={<RosterPage />} />
                    <Route path="/my-roster" element={<RosterPage />} />
                    <Route path="/conflicts" element={<ConflictCenterPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="/notifications" element={<NotificationsPage />} />
                    <Route path="/audit" element={<AuditPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </ErrorBoundary>
              </AppShell>
            </RoleGuard>
          </RequireAuth>
        }
      />
    </Routes>
  );
}
