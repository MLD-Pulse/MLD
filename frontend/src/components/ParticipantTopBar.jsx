import { Link } from 'react-router-dom';
import { Avatar } from './ui';

export default function ParticipantTopBar({ profileName, workspaceName, onLogout, active = 'dashboard' }) {
    return (
        <header className="top-bar">
            <div className="top-bar-inner">
                <div className="d-flex align-items-center gap-2 min-w-0">
                    <Link to="/employee-dashboard" className="brand"><img src="/logo.png" alt="" />MLD</Link>
                    {workspaceName && <span className="chip chip-neutral d-none d-sm-inline-flex text-truncate"><i className="bi bi-building" aria-hidden="true" />{workspaceName}</span>}
                </div>
                <div className="d-flex align-items-center gap-2">
                    {active === 'dashboard' ? (
                        <Link to="/agent-setup" className="btn btn-outline-primary btn-sm px-3"><i className="bi bi-download me-1" aria-hidden="true" />Agent setup</Link>
                    ) : (
                        <Link to="/employee-dashboard" className="btn btn-outline-primary btn-sm px-3"><i className="bi bi-speedometer2 me-1" aria-hidden="true" />My dashboard</Link>
                    )}
                    {profileName && <span className="d-none d-md-flex align-items-center gap-2 ms-2"><Avatar name={profileName} size={36} solid /><span className="fw-semibold" style={{ fontSize: 14 }}>{profileName}</span></span>}
                    <button type="button" className="icon-btn danger ms-1" onClick={onLogout} aria-label="Log out" title="Log out"><i className="bi bi-box-arrow-right" aria-hidden="true" /></button>
                </div>
            </div>
        </header>
    );
}

