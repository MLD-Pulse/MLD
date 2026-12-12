import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../api';
import AppLayout from '../components/AppLayout';
import { useFeedback } from '../components/Feedback';
import { Avatar, EmptyState, Modal, PageHeader, ScoreCell, StatCard, TierBadge } from '../components/ui';
import { getScore, getDuration, getTier, formatDuration, isAiAlert } from '../utils/score';
import { clearSession, copyText } from '../utils/session';

export default function ManagerDashboard() {
    const [data, setData] = useState([]);
    const [alerts, setAlerts] = useState([]);
    const [session, setSession] = useState({ active: false, code: '' });
    const [loading, setLoading] = useState(true);
    const [managerName, setManagerName] = useState(localStorage.getItem('username') || 'Manager');
    const [orgCode, setOrgCode] = useState(localStorage.getItem('org_code') || '');
    const [employees, setEmployees] = useState([]);
    const [selectedEmployees, setSelectedEmployees] = useState(new Set());
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [showManageModal, setShowManageModal] = useState(false);
    const [profileOpen, setProfileOpen] = useState(false);
    const [tierFilter, setTierFilter] = useState('all');
    const [sending, setSending] = useState(false);
    const [busy, setBusy] = useState(false);
    const profileRef = useRef(null);
    const navigate = useNavigate();
    const { toast, confirm } = useFeedback();

    const handleLogout = () => {
        clearSession();
        navigate('/');
    };

    const fetchEmployees = async () => {
        try {
            const res = await api.get('/employees');
            if (Array.isArray(res)) setEmployees(res);
            else if (res && res.employees) setEmployees(res.employees);
        } catch (err) {
            console.error('Failed to fetch employees', err);
        }
    };

    const removeEmployee = async (emp) => {
        const ok = await confirm({
            title: 'Remove participant?',
            message: `${emp.name || 'This participant'} will be removed from the workspace.`,
            confirmLabel: 'Remove',
            danger: true,
        });
        if (!ok) return;
        try {
            const res = await api.post('/employees/remove', { id: emp.id.toString() });
            if (res && res.success) {
                setEmployees(prev => prev.filter(e => e.id !== emp.id));
                toast('Participant removed', 'success');
            } else {
                toast(res?.message || 'Failed to remove participant.', 'error');
            }
        } catch {
            toast('Error communicating with server.', 'error');
        }
    };

    const fetchData = async () => {
        try {
            const sessionRes = await api.get('/active-session');
            if (sessionRes && sessionRes.active) setSession({ active: true, code: sessionRes.sessionCode || '' });
            else setSession({ active: false, code: '' });

            const engRes = await api.get('/engagement');
            if (engRes && engRes.success === false && engRes.status === 401) {
                handleLogout();
                return;
            }
            if (Array.isArray(engRes)) setData([...engRes].reverse());

            const alertsRes = await api.get('/alerts');
            if (Array.isArray(alertsRes)) setAlerts(alertsRes);

            fetchEmployees();
        } catch (err) {
            if (err.name !== 'AbortError' && err.message !== 'Failed to fetch') console.error('Dashboard error:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const token = localStorage.getItem('uuid_token');
        const role = localStorage.getItem('user_role');
        if (!token || (role !== 'MANAGER' && role !== 'ADMIN')) {
            navigate('/');
            return undefined;
        }
        api.get('/profile').then(res => {
            if (res) {
                if (res.name) { setManagerName(res.name); localStorage.setItem('username', res.name); }
                if (res.orgCode) { setOrgCode(res.orgCode); localStorage.setItem('org_code', res.orgCode); }
            }
        }).catch(() => { });

        fetchData();
        const interval = setInterval(fetchData, 5000);
        return () => clearInterval(interval);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [navigate]);

    useEffect(() => {
        if (!profileOpen) return undefined;
        const onDown = (e) => { if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setProfileOpen(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
    }, [profileOpen]);

    const handleStartSession = async () => {
        setBusy(true);
        try {
            const response = await api.post('/start');
            if (response.success) {
                setSession({ active: true, code: response.sessionCode });
                toast(`Session ${response.sessionCode} started`, 'success');
                fetchData();
            } else {
                toast('Failed to start session: ' + (response.message || 'Unknown error'), 'error');
            }
        } catch {
            toast('Error starting backend session.', 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleStopSession = async () => {
        const ok = await confirm({
            title: 'End this session?',
            message: 'Monitoring stops for every participant and their reports are saved.',
            confirmLabel: 'End session',
            danger: true,
        });
        if (!ok) return;
        setBusy(true);
        try {
            await api.post('/stop');
            setSession({ active: false, code: '' });
            toast('Session ended', 'success');
            fetchData();
        } catch {
            toast('Error communicating with backend server.', 'error');
        } finally {
            setBusy(false);
        }
    };

    const sendInvites = async () => {
        if (selectedEmployees.size === 0) {
            toast('Select at least one participant.', 'error');
            return;
        }
        setSending(true);
        try {
            const res = await api.post('/send-invites', { sessionCode: session.code, userIds: Array.from(selectedEmployees) });
            if (res.success) {
                toast(`Invites sent to ${selectedEmployees.size} participant${selectedEmployees.size === 1 ? '' : 's'}`, 'success');
                setShowInviteModal(false);
                setSelectedEmployees(new Set());
            } else {
                toast('Failed to send invites.', 'error');
            }
        } catch {
            toast('Error sending invites.', 'error');
        } finally {
            setSending(false);
        }
    };

    const copyCode = async (code, label) => {
        if (await copyText(code)) toast(`${label} copied`, 'success');
    };

    // ---- Derived data ---------------------------------------------------
    const liveJoinedList = (() => {
        const seen = new Set();
        return data.filter(emp => {
            if (emp.isLive !== true) return false;
            const key = (emp.name || '').trim().toLowerCase();
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    })();

    const historicalGroups = Object.values(!session.active ? data.reduce((acc, emp) => {
        const name = emp.name || 'Participant';
        if (!acc[name]) acc[name] = { name, count: 0, totalScore: 0, totalDuration: 0, sessionCode: emp.sessionCode };
        acc[name].count += 1;
        acc[name].totalScore += getScore(emp);
        acc[name].totalDuration += getDuration(emp);
        return acc;
    }, {}) : {});

    const participants = (session.active
        ? liveJoinedList.map(p => ({ name: p.name, score: getScore(p), duration: getDuration(p), window: p.activeWindow || p.window || '', sessionsCount: 0 }))
        : historicalGroups.map(g => ({ name: g.name, score: Math.round(g.totalScore / g.count), duration: g.totalDuration, window: '', sessionsCount: g.count }))
    ).sort((a, b) => b.score - a.score);

    const total = participants.length;
    const counts = {
        engaged: participants.filter(p => getTier(p.score).key === 'engaged').length,
        focused: participants.filter(p => getTier(p.score).key === 'focused').length,
        low: participants.filter(p => getTier(p.score).key === 'low').length,
    };
    const pct = (n) => (total > 0 ? Math.round((n / total) * 100) : 0);
    const avgScore = total > 0 ? Math.round(participants.reduce((a, p) => a + p.score, 0) / total) : 0;
    const avgTier = getTier(avgScore);
    const avgMinutes = total > 0 ? Math.round(participants.reduce((a, p) => a + (session.active ? p.duration : p.duration / Math.max(1, p.sessionsCount)), 0) / total / 60) : 0;
    const aiAlerts = alerts.filter(isAiAlert).length;
    const visible = tierFilter === 'all' ? participants : participants.filter(p => getTier(p.score).key === tierFilter);

    return (
        <AppLayout alertCount={alerts.length}>
            <PageHeader
                title="Overview"
                subtitle={session.active ? 'A session is live. Scores refresh every 5 seconds.' : 'No session running. Start one when your meeting begins.'}
            >
                {session.active ? (
                    <>
                        <button type="button" className="chip chip-engaged chip-live border-0" style={{ padding: '9px 14px', fontSize: 13, cursor: 'pointer' }} onClick={() => copyCode(session.code, 'Session code')} title="Copy session code">
                            <span className="chip-dot" />Live · <span className="font-mono">{session.code}</span>
                            <i className="bi bi-copy" aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-outline-primary" onClick={() => { fetchEmployees(); setShowInviteModal(true); }}>
                            <i className="bi bi-person-plus me-1" aria-hidden="true" />Invite
                        </button>
                        <button type="button" className="btn btn-danger" onClick={handleStopSession} disabled={busy}>
                            <i className="bi bi-stop-circle me-1" aria-hidden="true" />End session
                        </button>
                    </>
                ) : (
                    <button type="button" className="btn btn-primary px-3" onClick={handleStartSession} disabled={busy}>
                        {busy ? <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" /> : <i className="bi bi-play-circle-fill me-2" aria-hidden="true" />}
                        Start session
                    </button>
                )}
                <div className="dropdown-wrap" ref={profileRef}>
                    <button type="button" className="border-0 bg-transparent p-0 rounded-circle" onClick={() => setProfileOpen(o => !o)} aria-haspopup="menu" aria-expanded={profileOpen} aria-label={`Account menu for ${managerName}`}>
                        <Avatar name={managerName} size={40} solid />
                    </button>
                    {profileOpen && (
                        <div className="dropdown-panel" role="menu">
                            <div className="head">
                                <div className="d-flex justify-content-center mb-2"><Avatar name={managerName} size={48} solid /></div>
                                <div className="fw-bold">{managerName}</div>
                                <span className="chip chip-primary mt-1">Host</span>
                                {orgCode && <div className="text-muted mt-2" style={{ fontSize: 12 }}>Workspace <span className="font-mono fw-semibold">{orgCode}</span></div>}
                            </div>
                            <div className="py-1">
                                <button type="button" role="menuitem" className="item" onClick={() => { setProfileOpen(false); fetchEmployees(); setShowManageModal(true); }}>
                                    <i className="bi bi-people text-primary" aria-hidden="true" />Manage participants
                                </button>
                                <Link to="/reports" role="menuitem" className="item"><i className="bi bi-file-earmark-text text-primary" aria-hidden="true" />Engagement reports</Link>
                                <button type="button" role="menuitem" className="item danger" onClick={handleLogout}><i className="bi bi-box-arrow-right" aria-hidden="true" />Log out</button>
                            </div>
                        </div>
                    )}
                </div>
            </PageHeader>

            <section className="stat-grid" aria-label="Key numbers">
                <StatCard label={session.active ? 'Participants live' : 'Participants tracked'} icon="bi-people" value={loading ? '–' : total}
                    meta={session.active ? `${employees.length} in workspace` : `${data.length} records in history`} />
                <StatCard label="Avg engagement" icon="bi-activity" value={`${avgScore}%`} valueClass={total ? `text-${avgTier.key}` : ''}>
                    <div className="score-bar mt-2" style={{ width: '100%' }}><span className={`fill-${avgTier.key}`} style={{ width: `${avgScore}%` }} /></div>
                </StatCard>
                <StatCard label="Open alerts" icon="bi-bell" value={alerts.length} valueClass={alerts.length ? 'text-low' : 'text-engaged'}
                    meta={alerts.length ? `${alerts.length - aiAlerts} low engagement · ${aiAlerts} AI assist` : 'All clear'} />
                <StatCard label={session.active ? 'Avg time in session' : 'Avg session length'} icon="bi-clock" value={`${avgMinutes}m`}
                    meta={orgCode ? <>Workspace <button type="button" className="btn btn-link p-0 align-baseline font-mono fw-semibold text-decoration-none" style={{ fontSize: 13 }} onClick={() => copyCode(orgCode, 'Workspace code')}>{orgCode}</button></> : null} />
            </section>

            <div className="row g-4">
                <div className="col-xl-8">
                    <section className="mld-card h-100">
                        <div className="mld-card-header">
                            <div>
                                <h2>{session.active ? 'Live focus distribution' : 'Team focus distribution'}</h2>
                                <p className="hint">{session.active ? `Participants in ${session.code}` : 'Average score per participant across past sessions'}</p>
                            </div>
                            {total > 0 && (
                                <div className="d-flex flex-wrap gap-2" role="group" aria-label="Filter by tier">
                                    {[['all', 'All', total], ['engaged', 'Engaged', counts.engaged], ['focused', 'Focused', counts.focused], ['low', 'Low', counts.low]].map(([key, label, n]) => (
                                        <button key={key} type="button" className={`filter-chip ${tierFilter === key ? 'active' : ''}`} aria-pressed={tierFilter === key} onClick={() => setTierFilter(key)}>
                                            {label} <span className="count">{n}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {loading ? (
                            <div className="mld-card-body d-flex flex-column gap-3">
                                {[0, 1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 36 }} />)}
                            </div>
                        ) : total === 0 ? (
                            session.active ? (
                                <EmptyState icon="bi-hourglass-split" title={`Waiting for participants to join ${session.code}`}>
                                    Share the session code or send invites. People appear here as soon as they join.
                                </EmptyState>
                            ) : (
                                <EmptyState icon="bi-pie-chart" title="No engagement data yet">Start a session to begin monitoring participant engagement.</EmptyState>
                            )
                        ) : (
                            <>
                                <div className="mld-card-body pb-2">
                                    <div className="dist-bar" role="img" aria-label={`Engaged ${pct(counts.engaged)}%, focused ${pct(counts.focused)}%, low ${pct(counts.low)}%`}>
                                        {counts.engaged > 0 && <span className="fill-engaged" style={{ width: `${pct(counts.engaged)}%` }} />}
                                        {counts.focused > 0 && <span className="fill-focused" style={{ width: `${pct(counts.focused)}%` }} />}
                                        {counts.low > 0 && <span className="fill-low" style={{ width: `${pct(counts.low)}%` }} />}
                                    </div>
                                    <div className="d-flex flex-wrap gap-4 mt-2" style={{ fontSize: 13, color: 'var(--text-body)' }}>
                                        <span><b className="text-engaged">{pct(counts.engaged)}%</b> Engaged (76–100)</span>
                                        <span><b className="text-focused">{pct(counts.focused)}%</b> Focused (50–75)</span>
                                        <span><b className="text-low">{pct(counts.low)}%</b> Low focus (under 50)</span>
                                    </div>
                                </div>
                                <div className="table-scroll">
                                    <table className="mld-table">
                                        <thead>
                                            <tr>
                                                <th scope="col">Participant</th>
                                                <th scope="col">Score</th>
                                                <th scope="col">Status</th>
                                                <th scope="col">{session.active ? 'Time' : 'Total time'}</th>
                                                <th scope="col">{session.active ? 'Current window' : 'Sessions'}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {visible.length === 0 ? (
                                                <tr><td colSpan="5" className="text-center text-muted py-4">Nobody in this tier right now.</td></tr>
                                            ) : visible.map((p) => (
                                                <tr key={p.name}>
                                                    <td><div className="d-flex align-items-center gap-2 fw-medium"><Avatar name={p.name} />{p.name || 'Participant'}</div></td>
                                                    <td><ScoreCell score={p.score} /></td>
                                                    <td><TierBadge score={p.score} /></td>
                                                    <td className="text-nowrap">{formatDuration(p.duration)}</td>
                                                    <td className="text-muted text-truncate" style={{ maxWidth: 220 }}>{session.active ? (p.window || '—') : p.sessionsCount}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}
                    </section>
                </div>

                <div className="col-xl-4">
                    <aside className="mld-card h-100 d-flex flex-column">
                        <div className="mld-card-header">
                            <h2>Recent alerts</h2>
                            <span className={`chip ${alerts.length ? 'chip-low' : 'chip-engaged'}`}>{alerts.length}</span>
                        </div>
                        <div className="mld-card-body flex-grow-1 d-flex flex-column gap-2">
                            {alerts.length === 0 ? (
                                <EmptyState icon="bi-shield-check" title="All clear">No low engagement or AI assistance alerts.</EmptyState>
                            ) : alerts.slice(0, 5).map((alert, i) => {
                                const ai = isAiAlert(alert);
                                return (
                                    <div key={`${alert.name}-${alert.time}-${i}`} className={`alert-row ${ai ? 'ai' : ''}`}>
                                        <div className={`alert-icon ${ai ? 'ai' : 'low'}`}><i className={`bi ${ai ? 'bi-robot' : 'bi-exclamation-triangle'}`} aria-hidden="true" /></div>
                                        <div className="min-w-0 flex-grow-1">
                                            <div className="d-flex justify-content-between gap-2">
                                                <b style={{ fontSize: 14 }}>{alert.name || 'Participant'}</b>
                                                {alert.time && <span className="text-muted text-nowrap" style={{ fontSize: 12 }}>{alert.time}</span>}
                                            </div>
                                            <div className="text-muted" style={{ fontSize: 13 }}>{alert.message || alert.reason || 'Low engagement score'}</div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="mld-card-footer text-center">
                            <Link to="/alerts" className="fw-semibold text-decoration-none" style={{ fontSize: 14 }}>View all alerts <i className="bi bi-arrow-right" aria-hidden="true" /></Link>
                        </div>
                    </aside>
                </div>
            </div>

            {/* Manage participants */}
            <Modal open={showManageModal} onClose={() => setShowManageModal(false)} size="lg" icon="bi-people" title="Workspace participants" flush
                footer={<button type="button" className="btn btn-light" onClick={() => setShowManageModal(false)}>Close</button>}>
                {employees.length === 0 ? (
                    <EmptyState icon="bi-person-plus" title="No participants yet">
                        Share your workspace code{orgCode ? ` (${orgCode})` : ''} so people can join.
                    </EmptyState>
                ) : (
                    <div className="table-scroll">
                        <table className="mld-table">
                            <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">ID</th><th scope="col" className="text-end">Action</th></tr></thead>
                            <tbody>
                                {employees.map(emp => (
                                    <tr key={emp.id}>
                                        <td><div className="d-flex align-items-center gap-2 fw-medium"><Avatar name={emp.name} />{emp.name}</div></td>
                                        <td className="text-muted">{emp.email}</td>
                                        <td className="text-muted font-mono" style={{ fontSize: 13 }}>#{emp.id}</td>
                                        <td className="text-end">
                                            <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => removeEmployee(emp)}>
                                                <i className="bi bi-person-x me-1" aria-hidden="true" />Remove
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Modal>

            {/* Invite to session */}
            <Modal open={showInviteModal} onClose={() => setShowInviteModal(false)} icon="bi-envelope" title="Invite to this session"
                footer={(
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setShowInviteModal(false)}>Cancel</button>
                        <button type="button" className="btn btn-primary" onClick={sendInvites} disabled={sending || selectedEmployees.size === 0}>
                            {sending && <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />}
                            Send {selectedEmployees.size > 0 ? selectedEmployees.size : ''} invite{selectedEmployees.size === 1 ? '' : 's'}
                        </button>
                    </>
                )}>
                <div className="d-flex justify-content-between align-items-center mb-3">
                    <span className="text-muted" style={{ fontSize: 14 }}>Invited people see a Join button on their dashboard.</span>
                    <div className="form-check mb-0">
                        <input className="form-check-input" type="checkbox" id="selectAll"
                            checked={selectedEmployees.size === employees.length && employees.length > 0}
                            onChange={(e) => setSelectedEmployees(e.target.checked ? new Set(employees.map(emp => emp.id)) : new Set())} />
                        <label className="form-check-label" htmlFor="selectAll" style={{ fontSize: 14 }}>Select all</label>
                    </div>
                </div>
                <div className="border rounded-3" style={{ maxHeight: 300, overflowY: 'auto' }}>
                    {employees.length === 0 ? (
                        <div className="text-center text-muted p-4" style={{ fontSize: 14 }}>No participants in this workspace yet.</div>
                    ) : employees.map(emp => (
                        <label key={emp.id} className="d-flex align-items-center gap-3 px-3 py-2 border-bottom" style={{ cursor: 'pointer' }}>
                            <input className="form-check-input m-0 flex-shrink-0" type="checkbox" checked={selectedEmployees.has(emp.id)}
                                onChange={(e) => {
                                    const next = new Set(selectedEmployees);
                                    if (e.target.checked) next.add(emp.id); else next.delete(emp.id);
                                    setSelectedEmployees(next);
                                }} />
                            <Avatar name={emp.name} />
                            <div className="min-w-0">
                                <div className="fw-semibold" style={{ fontSize: 14 }}>{emp.name}</div>
                                <div className="text-muted text-truncate" style={{ fontSize: 12 }}>{emp.email}</div>
                            </div>
                        </label>
                    ))}
                </div>
            </Modal>
        </AppLayout>
    );
}
