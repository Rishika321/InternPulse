import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  ClipboardEdit,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  ListFilter,
  LogOut,
  Menu,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../utils/roles';

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function SidebarLayout() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const role = user?.role;
  const roleLabel = ROLE_LABELS[role] || 'Intern';

  const navItems =
    role === 'admin'
      ? [
          { to: '/admin', label: 'Admin Dashboard', icon: LayoutDashboard, end: true },
          { to: '/admin/people', label: 'Mentors & Interns', icon: Users },
          { to: '/admin/invites', label: 'Invite Users', icon: UserPlus },
          { to: '/updates', label: 'All Updates', icon: ListFilter },
          { to: '/reports', label: 'CSV Reports', icon: FileSpreadsheet },
          { to: '/change-password', label: 'Change Password', icon: KeyRound },
        ]
      : role === 'mentor'
        ? [
            { to: '/mentor', label: 'Mentor Dashboard', icon: LayoutDashboard, end: true },
            { to: '/updates', label: 'Intern Updates', icon: ListFilter },
            { to: '/reports', label: 'CSV Reports', icon: FileSpreadsheet },
            { to: '/change-password', label: 'Change Password', icon: KeyRound },
          ]
        : [
            { to: '/', label: 'Submit Update', icon: ClipboardEdit, end: true },
            { to: '/progress', label: 'My Progress', icon: LayoutDashboard },
            { to: '/updates', label: 'My Updates', icon: ListFilter },
            { to: '/reports', label: 'My CSV Reports', icon: FileSpreadsheet },
            { to: '/change-password', label: 'Change Password', icon: KeyRound },
          ];

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="dashboard-shell">
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`} aria-label="Sidebar navigation">
        <div className="sidebar-header">
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">
              <Sparkles size={18} />
            </span>
            <span className="brand-text">
              <strong>InternPulse</strong>
              <span>Company Standup Hub</span>
            </span>
          </div>
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-role-pill">
          {isAdmin ? <ShieldCheck size={14} /> : <UserCheck size={14} />}
          <span>{`${roleLabel} ${isAdmin ? 'Portal' : 'Workspace'}`}</span>
        </div>

        <nav className="sidebar-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="user-card">
            <span className="avatar">{getInitials(user?.name)}</span>
            <div className="user-meta">
              <strong>{user?.name}</strong>
              <span>
                {roleLabel} · {user?.department || 'Engineering'}
              </span>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-block" onClick={handleLogout}>
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="mobile-topbar">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
          >
            <Menu size={20} />
          </button>
          <span className="mobile-brand">InternPulse</span>
          <span className="role-chip">{roleLabel}</span>
        </header>

        <main className="main-content">
          <div className="container-wide">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
