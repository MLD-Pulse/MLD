import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../api';
import TimelineModal from '../components/TimelineModal';
import { useFeedback } from '../components/Feedback';
import { EmptyState, SkeletonRows, TierBadge } from '../components/ui';
import ParticipantTopBar from '../components/ParticipantTopBar';
import { getScore, getTier, formatClock, formatDuration, formatDateTime, getDuration, recordTime, statusLabel } from '../utils/score';
import { clearSession } from '../utils/session';

const RING_R = 82;
const RING_C = 2 * Math.PI * RING_R;
const TIER_STROKE = { engaged: '#12a36b', focused: '#e5a50a', low: '#c42b1c' };

export default function EmployeeDashboard() {
    const [session, setSession] = useState({ active: false, code: '' });
    const [joinCode, setJoinCode] = useState('');
    const [error, setError] = useState('');
    const [joining, setJoining] = useState(false);
    const [loading, setLoading] = useState(true);
    const [profileName, setProfileName] = useState(localStorage.getItem('username') || '');
    const [workspaceName, setWorkspaceName] = useState(localStorage.getItem('org_name') || '');
    const [history, setHistory] = useState([]);
    const [timelineFor, setTimelineFor] = useState(null);
    const [invites, setInvites] = useState([]);
    const [live, setLive] = useState({ attentionScore: 0, webcam: false, duration: 0, idleSeconds: 0, activeWindow: '', hasData: false });
    const loadingRef = useRef(true);
    const navigate = useNavigate();
    const { confirm, toast } = useFeedback();

    const handleLogout = () => {
        clearSession();
        navigate('/');
    };

    const fetchStatus = async () => {
        try {
            const token = localStorage.getItem('uuid_token') || '';
            const sessionRes = await api.get('/active-session?uuid=' + encodeURIComponent(token));
            const isActive = Boolean(sessionRes && sessionRes.active);
            setSession(isActive ? { active: true, code: sessionRes.sessionCode } : { active: false, code: '' });

            const engData = await api.get('/engagement');
            const username = (localStorage.getItem('username') || '').trim().toLowerCase();

            if (isActive && Array.isArray(engData) && engData.length > 0) {
                const liveEmp = engData.find(emp => emp.isLive && emp.name && emp.name.trim().toLowerCase() === username)
                    || engData.find(emp => emp.isLive);
                if (liveEmp) {
                    const rawScore = liveEmp.score !== undefined ? Number(liveEmp.score) : 0;
                    setLive({
                        attentionScore: rawScore > 1 ? rawScore / 100 : rawScore,
                        webcam: liveEmp.webcamActive !== undefined ? Boolean(liveEmp.webcamActive) : Boolean(liveEmp.webcam),
                        duration: liveEmp.durationSeconds !== undefined ? Number(liveEmp.durationSeconds) : (liveEmp.duration !== undefined ? Number(liveEmp.duration) : 0),
                        idleSeconds: liveEmp.idleSeconds !== undefined ? Number(liveEmp.idleSeconds) : 0,
                        activeWindow: liveEmp.activeWindow || liveEmp.window || '',
                        hasData: true,
                    });
                }
            }

            const invitesRes = await api.get('/invites');
            if (invitesRes && invitesRes.success && Array.isArray(invitesRes.invites)) setInvites(invitesRes.invites);

            if (Array.isArray(engData)) {
                setHistory(engData.filter(emp => !username || (emp.name || '').trim().toLowerCase() === username));
            }
        } catch (err) {
            if (err.name !== 'AbortError' && err.message !== 'Failed to fetch') console.error('Dashboard error:', err);
        } finally {
            if (loadingRef.current) { loadingRef.current = false; setLoading(false); }
        }
    };

    useEffect(() => {
        if (!localStorage.getItem('uuid_token')) { navigate('/'); return undefined; }
        api.get('/profile').then(res => {
            if (res) {
                if (res.name) { setProfileName(res.name); localStorage.setItem('username', res.name); }
                if (res.orgName) { setWorkspaceName(res.orgName); localStorage.setItem('org_name', res.orgName); }
                if (res.orgCode) localStorage.setItem('org_code', res.orgCode);
            }
        }).catch(() => { });
        fetchStatus();
        const interval = setInterval(fetchStatus, 5000);
        return () => clearInterval(interval);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [navigate]);

    // Background browser activity ticks while a session is active
    useEffect(() => {
        if (!session.active || !session.code) return undefined;
        const token = localStorage.getItem('uuid_token') || '';
        if (!token) return undefined;
        const sendWebTelemetry = async () => {
            try {
                const winTitle = document.hidden ? 'Browser - Background Tab' : 'MLD Participant - Web Workspace';
                await api.post('/track', { uuid: token, sessionCode: session.code, window: winTitle, webcam: false, idle: 0 });
            } catch { /* silent */ }
        };
        sendWebTelemetry();
        const trackerInterval = setInterval(sendWebTelemetry, 8000);
        return () => clearInterval(trackerInterval);
    }, [session.active, session.code]);

    const joinSession = async (codeToJoin) => {
        const code = (codeToJoin || '').trim().toUpperCase();
        if (!code) return;
        setError('');
        setJoining(true);
        try {
            const uuid = localStorage.getItem('uuid_token') || '';
            const response = await api.post('/join', { sessionCode: code, uuid });
            if (response.success) {
                setSession({ active: true, code });
                setJoinCode('');
                toast(`Joined ${code}. Opening the desktop agent…`, 'success');
                if (uuid) window.location.href = `mld-agent://link?token=${uuid}`;
                setInvites(prev => prev.filter(c => c !== codeToJoin));
                fetchStatus();
            } else {
                setError(response.message || 'Failed to join session.');
            }
        } catch {
            setError('Network error connecting to session.');
        } finally {
            setJoining(false);
        }
    };

    const handleLeave = async () => {
        const ok = await confirm({ title: 'Leave this session?', message: 'Your engagement stops being measured and your report is saved.', confirmLabel: 'Leave session', danger: true });
        if (!ok) return;
        const uuid = localStorage.getItem('uuid_token') || '';
        try { await api.post('/leave-session', { uuid }); } catch { /* ignore */ }
        setSession({ active: false, code: '' });
        setLive(l => ({ ...l, hasData: false }));
    };

    const overallScore = Math.round((live.attentionScore || 0) * 100);
    const tier = getTier(overallScore);
    const avgHistory = history.length ? Math.round(history.reduce((a, r) => a + getScore(r), 0) / history.length) : 0;
    const firstName = (profileName || '').split(' ')[0];

    return (
        <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
            <ParticipantTopBar profileName={profileName} workspaceName={workspaceName} onLogout={handleLogout} />

            <main className="page-narrow d-flex flex-column gap-4">
                <div>
                    <h1 className="m-0" style={{ fontSize: '1.625rem', fontWeight: 700 }}>{firstName ? `Hi ${firstName}` : 'Your dashboard'}</h1>
                    <p className="text-muted mb-0 mt-1" style={{ fontSize: 14 }}>Your engagement is measured only while you are in a session.</p>
                </div>

                {loading ? (
                    <section className="mld-card mld-card-body"><div className="skeleton" style={{ height: 160 }} /></section>
                ) : !session.active ? (
                    <section className="mld-card">
                        <div className="mld-card-body d-flex flex-wrap align-items-center justify-content-between gap-3">
                            <div className="d-flex align-items-center gap-3">
                                <div className="alert-icon" style={{ background: 'var(--primary-soft)', color: 'var(--primary-strong)', width: 48, height: 48, fontSize: 20 }}><i className="bi bi-camera-video" aria-hidden="true" /></div>
                                <div>
                                    <h2 className="m-0" style={{ fontSize: '1.0625rem', fontWeight: 700 }}>Join a session</h2>
                                    <p className="text-muted m-0" style={{ fontSize: 14 }}>Enter the code your host shared, or accept an invite below.</p>
                                </div>
                            </div>
                            <form className="d-flex gap-2 flex-wrap" onSubmit={(e) => { e.preventDefault(); joinSession(joinCode); }}>
                                <label htmlFor="joinCode" className="visually-hidden">Session code</label>
                                <input id="joinCode" type="text" className="form-control text-uppercase font-mono fw-semibold" placeholder="e.g. MLD123" style={{ width: 180, letterSpacing: 1 }}
                                    value={joinCode} onChange={e => setJoinCode(e.target.value)} required />
                                <button type="submit" className="btn btn-primary px-3" disabled={joining}>
                                    {joining ? <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" /> : <i className="bi bi-box-arrow-in-right me-1" aria-hidden="true" />}Join session
                                </button>
                            </form>
                        </div>
                        {error && <div className="alert alert-danger mx-4 mb-3 py-2" style={{ fontSize: 14 }}>{error}</div>}
                        {invites.length > 0 && (
                            <div className="mld-card-footer d-flex flex-column gap-2">
                                <span className="fw-semibold" style={{ fontSize: 13 }}><i className="bi bi-envelope-open me-1 text-primary" aria-hidden="true" />Pending invitations</span>
                                {invites.map((code) => (
                                    <div key={code} className="alert-row align-items-center" style={{ background: 'var(--primary-soft)' }}>
                                        <span style={{ fontSize: 14 }}>You're invited to <b className="font-mono">{code}</b></span>
                                        <button type="button" className="btn btn-sm btn-primary ms-auto" onClick={() => joinSession(code)} disabled={joining}>Join now</button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                ) : (
                    <section className="mld-card">
                        <div className="mld-card-header">
                            <div className="d-flex flex-wrap align-items-center gap-2">
                                <span className="chip chip-engaged chip-live" style={{ padding: '7px 12px', fontSize: 13 }}><span className="chip-dot" />In session</span>
                                <b className="font-mono" style={{ fontSize: 16, letterSpacing: 1 }}>{session.code}</b>
                            </div>
                            <button type="button" className="btn btn-outline-danger btn-sm px-3" onClick={handleLeave}><i className="bi bi-box-arrow-right me-1" aria-hidden="true" />Leave session</button>
                        </div>
                        <div className="mld-card-body d-flex flex-wrap align-items-center gap-4">
                            <div className="score-ring">
                                <svg width="196" height="196" viewBox="0 0 196 196" role="img" aria-label={`Engagement score ${overallScore} percent`}>
                                    <circle cx="98" cy="98" r={RING_R} fill="none" stroke="#e9ecf2" strokeWidth="16" />
                                    <circle cx="98" cy="98" r={RING_R} fill="none" stroke={TIER_STROKE[tier.key]} strokeWidth="16" strokeLinecap="round"
                                        strokeDasharray={`${(overallScore / 100) * RING_C} ${RING_C}`} />
                                </svg>
                                <div className="center">
                                    <div className={`num text-${tier.key}`}>{live.hasData ? `${overallScore}%` : '–'}</div>
                                    <div className="lbl">{live.hasData ? tier.label : 'Waiting for data'}</div>
                                </div>
                            </div>
                            <div className="flex-grow-1 d-flex flex-column gap-3" style={{ minWidth: 260, flexBasis: 420 }}>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                                    <div className="mini-stat"><span className="k">Time in session</span><span className="v">{formatClock(live.duration)}</span></div>
                                    <div className="mini-stat"><span className="k">Idle</span><span className="v">{formatDuration(live.idleSeconds)}</span></div>
                                    <div className="mini-stat"><span className="k">Webcam</span><span className={`v ${live.webcam ? 'text-engaged' : 'text-low'}`}>{live.webcam ? 'On' : 'Off'}</span></div>
                                    <div className="mini-stat"><span className="k">Current window</span><span className="v text-truncate" style={{ fontSize: 15, lineHeight: '1.9rem' }} title={live.activeWindow}>{live.activeWindow || '—'}</span></div>
                                </div>
                                <div className="info-note">
                                    <i className="bi bi-info-circle" aria-hidden="true" />
                                    <span>Keep the meeting window in front to stay above 50%. Scores under 50% for a few minutes alert your host. Agent not running? <Link to="/agent-setup" className="fw-semibold">Set it up</Link>.</span>
                                </div>
                            </div>
                        </div>
                    </section>
                )}

                <section className="mld-card">
                    <div className="mld-card-header">
                        <h2>My session history</h2>
                        {history.length > 0 && <span className="text-muted" style={{ fontSize: 13 }}>{history.length} sessions · average {avgHistory}%</span>}
                    </div>
                    <div className="table-scroll">
                        <table className="mld-table">
                            <thead>
                                <tr><th scope="col">Date</th><th scope="col">Session</th><th scope="col">Duration</th><th scope="col">Score</th><th scope="col" className="text-end">Timeline</th></tr>
                            </thead>
                            <tbody>
                                {loading && history.length === 0 ? <SkeletonRows rows={3} cols={5} /> : history.length === 0 ? (
                                    <tr><td colSpan="5"><EmptyState icon="bi-calendar2-week" title="No sessions yet">Your sessions show up here once you have joined one.</EmptyState></td></tr>
                                ) : history.map((emp, i) => {
                                    const score = getScore(emp);
                                    return (
                                        <tr key={emp.id || `${emp.timestamp}-${i}`}>
                                            <td className="text-nowrap">{formatDateTime(recordTime(emp))}</td>
                                            <td className="font-mono" style={{ fontSize: 13 }}>{emp.sessionCode || '—'}</td>
                                            <td>{formatDuration(getDuration(emp))}</td>
                                            <td><div className="d-flex align-items-center gap-2"><b className={`text-${getTier(score).key}`}>{score}%</b><TierBadge score={score} label={statusLabel(emp, score)} /></div></td>
                                            <td className="text-end"><button type="button" className="btn btn-sm btn-light" onClick={() => setTimelineFor(emp)}><i className="bi bi-clock-history me-1" aria-hidden="true" />View timeline</button></td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </section>
            </main>

            <TimelineModal open={Boolean(timelineFor)} onClose={() => setTimelineFor(null)} timeline={timelineFor?.timeline || []} report={timelineFor} fallbackName={profileName} />
        </div>
    );
}
