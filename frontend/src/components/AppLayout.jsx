import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { clearSession, copyText } from '../utils/session';
import { useFeedback } from './Feedback';

const NAV = [
  { to: '/manager-dashboard', icon: 'bi-grid-1x2', label: 'Dashboard' },
  { to: '/analytics', icon: 'bi-graph-up', label: 'Analytics' },
  { to: '/reports', icon: 'bi-file-earmark-text', label: 'Reports' },
  { to: '/alerts', icon: 'bi-bell', label: 'Alerts', countKey: 'alerts' },
];

export function Sidebar({ open, onClose, alertCount = 0 }) {
  const navigate = useNavigate();
  const { toast } = useFeedback();
  const orgCode = localStorage.getItem('org_code') || '';

  const handleLogout = () => {
    clearSession();
    navigate('/');
  };

  const copyCode = async () => {
    if (await copyText(orgCode)) toast('Workspace code copied', 'success');
  };

  return (
    <>
      <div className={`sidebar-backdrop ${open ? 'open' : ''}`} onClick={onClose} aria-hidden="true" />
      <nav className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <Link to="/manager-dashboard" className="sidebar-brand" onClick={onClose}>
          <img src="/logo.png" alt="" />
          <div>
            <div className="name">MLD</div>
            <div className="sub">Meeting Leech Detector</div>
          </div>
        </Link>
        <ul className="nav flex-column gap-1">
          {NAV.map((item) => (
            <li className="nav-item" key={item.to}>
              <NavLink to={item.to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={onClose}>
                <i className={`bi ${item.icon}`} aria-hidden="true" />
                {item.label}
                {item.countKey === 'alerts' && alertCount > 0 && (
                  <span className="chip chip-low nav-count" style={{ padding: '1px 8px' }}>{alertCount}</span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
        {orgCode && (
          <div className="sidebar-code">
            <div className="text-muted" style={{ fontSize: 12, marginBottom: 6 }}>Workspace code</div>
            <div className="d-flex align-items-center justify-content-between gap-2">
              <span className="font-mono fw-bold text-truncate" style={{ fontSize: 16, letterSpacing: 1, color: 'var(--primary-strong)' }}>{orgCode}</span>
              <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={copyCode} aria-label="Copy workspace code">
                <i className="bi bi-copy" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
        <button type="button" className="nav-link sidebar-logout" style={orgCode ? undefined : { marginTop: 'auto' }} onClick={handleLogout}>
          <i className="bi bi-box-arrow-left" aria-hidden="true" />Log out
        </button>
      </nav>
    </>
  );
}

export default function AppLayout({ children, alertCount }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => { setOpen(false); }, [location.pathname]);

  return (
    <div className="app-shell">
      <div className="mobile-topbar">
        <button type="button" className="icon-btn" onClick={() => setOpen(true)} aria-label="Open menu">
          <i className="bi bi-list" style={{ fontSize: 20 }} aria-hidden="true" />
        </button>
        <Link to="/manager-dashboard" className="d-flex align-items-center gap-2 text-decoration-none" style={{ color: 'var(--ink)' }}>
          <img src="/logo.png" alt="" width="28" height="28" className="rounded-2" />
          <b>MLD</b>
        </Link>
        <span style={{ width: 36 }} />
      </div>
      <Sidebar open={open} onClose={() => setOpen(false)} alertCount={alertCount} />
      <main className="main-content">
        <div className="main-inner">{children}</div>
      </main>
    </div>
  );
}
