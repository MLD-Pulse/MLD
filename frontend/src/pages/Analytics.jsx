import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chart as ChartJS, ArcElement, Tooltip, Legend, CategoryScale, LinearScale, PointElement, LineElement, BarElement, Filler } from 'chart.js';
import { Doughnut, Bar, Line } from 'react-chartjs-2';
import AppLayout from '../components/AppLayout';
import { Avatar, EmptyState, PageHeader, ScoreCell, StatCard, TierBadge } from '../components/ui';
import { api } from '../api';
import { getScore, getDuration, getTier, formatDuration, formatDateTime, recordTime, statusLabel } from '../utils/score';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, PointElement, LineElement, BarElement, Filler);
ChartJS.defaults.font.family = "'Inter', system-ui, sans-serif";
ChartJS.defaults.color = '#5b6475';

const C = { engaged: '#12a36b', focused: '#e5a50a', low: '#c42b1c', primary: '#4f46e5', grid: '#eef0f4' };
const tierColor = (s) => C[getTier(s).key];

function formatTotalHours(sec) {
  if (!sec || isNaN(sec) || sec <= 0) return '0h';
  return `${(sec / 3600).toFixed(1)}h`;
}

export default function Analytics() {
  const [reports, setReports] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();

  const fetchAnalyticsData = async () => {
    try {
      const [engRes, alertRes] = await Promise.all([api.get('/engagement'), api.get('/alerts')]);
      setReports(Array.isArray(engRes) ? engRes : []);
      setAlerts(Array.isArray(alertRes) ? alertRes : []);
    } catch (err) {
      console.error('Failed to load analytics data', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!localStorage.getItem('uuid_token')) { navigate('/'); return undefined; }
    fetchAnalyticsData();
    const interval = setInterval(fetchAnalyticsData, 10000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const total = reports.length;
  const scores = reports.map(getScore);
  const avgEngagement = total ? Math.round(scores.reduce((a, b) => a + b, 0) / total) : 0;
  const totalTrackedSeconds = reports.reduce((acc, r) => acc + getDuration(r), 0);
  const uniqueSessions = Array.from(new Set(reports.map(r => r.sessionCode).filter(Boolean)));
  const lowCount = scores.filter(s => s < 50).length;
  const alertCount = Math.max(lowCount, alerts.length);
  const engagedCount = scores.filter(s => s > 75).length;
  const focusedCount = scores.filter(s => s >= 50 && s <= 75).length;

  // Session trend (chronological)
  const sessionStats = {};
  [...reports].reverse().forEach(r => {
    const code = r.sessionCode || 'General';
    if (!sessionStats[code]) sessionStats[code] = [];
    sessionStats[code].push(getScore(r));
  });
  const sessionLabels = Object.keys(sessionStats).slice(-10);
  const sessionAverages = sessionLabels.map(code => Math.round(sessionStats[code].reduce((a, b) => a + b, 0) / sessionStats[code].length));

  // Participant ranking
  const byName = {};
  reports.forEach(r => {
    const name = r.name || 'Anonymous';
    if (!byName[name]) byName[name] = [];
    byName[name].push(getScore(r));
  });
  const ranking = Object.entries(byName)
    .map(([name, s]) => ({ name, avg: Math.round(s.reduce((a, b) => a + b, 0) / s.length) }))
    .sort((a, b) => b.avg - a.avg)
    .slice(0, 10);

  const pctTick = { callback: (v) => `${v}%` };
  const tooltipPct = { callbacks: { label: (ctx) => ` Avg score: ${ctx.parsed.y ?? ctx.parsed.x}%` } };

  return (
    <AppLayout alertCount={alerts.length}>
      <PageHeader title="Analytics" subtitle="Trends across every monitored meeting in your workspace">
        <span className="chip chip-engaged chip-live" style={{ padding: '8px 12px' }}><span className="chip-dot" />Live data</span>
        <button type="button" className="btn btn-light" onClick={() => { setRefreshing(true); fetchAnalyticsData(); }} disabled={refreshing}>
          <i className={`bi bi-arrow-clockwise me-1 d-inline-block ${refreshing ? 'spin' : ''}`} aria-hidden="true" />{refreshing ? 'Refreshing' : 'Refresh'}
        </button>
      </PageHeader>

      <section className="stat-grid" aria-label="Key numbers">
        <StatCard label="Avg engagement" icon="bi-activity" value={loading ? '–' : `${avgEngagement}%`} valueClass={total ? `text-${getTier(avgEngagement).key}` : ''} meta={`${total} participant records`} />
        <StatCard label="Total tracked time" icon="bi-clock" value={formatTotalHours(totalTrackedSeconds)} meta={`${formatDuration(totalTrackedSeconds)} recorded`} />
        <StatCard label="Monitored meetings" icon="bi-collection" value={uniqueSessions.length} meta={uniqueSessions.slice(0, 2).join(', ') || 'No sessions yet'} />
        <StatCard label="Low-focus records" icon="bi-exclamation-triangle" value={alertCount} valueClass={alertCount ? 'text-low' : ''} meta="Scores under 50%" />
      </section>

      {!loading && total === 0 ? (
        <section className="mld-card">
          <EmptyState icon="bi-graph-up" title="No meeting data yet">Run a session with your participants and the charts fill in automatically.</EmptyState>
        </section>
      ) : (
        <>
          <div className="row g-4 mb-4">
            <div className="col-xl-8">
              <section className="mld-card h-100">
                <div className="mld-card-header"><div><h2>Engagement by meeting</h2><p className="hint">Average score for the last {sessionLabels.length || 10} sessions</p></div></div>
                <div className="mld-card-body" style={{ height: 320, position: 'relative' }}>
                  {loading ? <div className="skeleton h-100" /> : (
                    <Line
                      data={{ labels: sessionLabels, datasets: [{ label: 'Average score', data: sessionAverages, borderColor: C.primary, backgroundColor: 'rgba(79, 70, 229, 0.08)', fill: true, tension: 0.35, pointRadius: 4, pointHoverRadius: 6, pointBackgroundColor: sessionAverages.map(tierColor), pointBorderColor: '#fff', pointBorderWidth: 2 }] }}
                      options={{ maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tooltipPct }, scales: { y: { min: 0, max: 100, ticks: { stepSize: 25, ...pctTick }, grid: { color: C.grid }, border: { display: false } }, x: { grid: { display: false } } } }}
                    />
                  )}
                </div>
              </section>
            </div>
            <div className="col-xl-4">
              <section className="mld-card h-100">
                <div className="mld-card-header"><div><h2>Focus breakdown</h2><p className="hint">All participant records</p></div></div>
                <div className="mld-card-body d-flex flex-column align-items-center gap-3">
                  <div style={{ width: 200, height: 200, position: 'relative' }}>
                    {!loading && (
                      <Doughnut
                        data={{ labels: ['Engaged', 'Focused', 'Low focus'], datasets: [{ data: [engagedCount, focusedCount, lowCount], backgroundColor: [C.engaged, C.focused, C.low], borderWidth: 3, borderColor: '#fff' }] }}
                        options={{ maintainAspectRatio: false, cutout: '70%', plugins: { legend: { display: false } } }}
                      />
                    )}
                    <div className="position-absolute top-50 start-50 translate-middle text-center">
                      <div className="fw-bold" style={{ fontSize: 28 }}>{total}</div>
                      <div className="text-muted" style={{ fontSize: 12 }}>records</div>
                    </div>
                  </div>
                  <div className="w-100 d-flex flex-column gap-2" style={{ fontSize: 14 }}>
                    {[['Engaged', 'engaged', engagedCount, '76–100'], ['Focused', 'focused', focusedCount, '50–75'], ['Low focus', 'low', lowCount, 'under 50']].map(([label, k, n, range]) => (
                      <div key={k} className="d-flex align-items-center gap-2">
                        <span className={`fill-${k}`} style={{ width: 10, height: 10, borderRadius: 3, display: 'inline-block' }} />
                        <span>{label} <span className="text-muted">({range})</span></span>
                        <b className="ms-auto">{n}</b>
                        <span className="text-muted" style={{ width: 40, textAlign: 'right' }}>{total ? Math.round((n / total) * 100) : 0}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          </div>

          <section className="mld-card mb-4">
            <div className="mld-card-header"><div><h2>Participant ranking</h2><p className="hint">Average score per person, top {ranking.length}</p></div></div>
            <div className="mld-card-body" style={{ height: Math.max(220, ranking.length * 34 + 40), position: 'relative' }}>
              {!loading && (
                <Bar
                  data={{ labels: ranking.map(r => r.name), datasets: [{ label: 'Average score', data: ranking.map(r => r.avg), backgroundColor: ranking.map(r => tierColor(r.avg)), borderRadius: 6, barThickness: 18 }] }}
                  options={{ indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` Avg score: ${ctx.parsed.x}%` } } }, scales: { x: { min: 0, max: 100, ticks: { stepSize: 25, ...pctTick }, grid: { color: C.grid }, border: { display: false } }, y: { grid: { display: false } } } }}
                />
              )}
            </div>
          </section>

          <section className="mld-card">
            <div className="mld-card-header"><h2>Recent records</h2><span className="chip chip-neutral">{total} records</span></div>
            <div className="table-scroll">
              <table className="mld-table">
                <thead><tr><th scope="col">Participant</th><th scope="col">Session</th><th scope="col">Date</th><th scope="col">Duration</th><th scope="col">Score</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  {reports.slice(0, 10).map((r, idx) => {
                    const score = getScore(r);
                    return (
                      <tr key={r.id || idx}>
                        <td><div className="d-flex align-items-center gap-2 fw-medium"><Avatar name={r.name} />{r.name || 'Anonymous'}</div></td>
                        <td className="font-mono" style={{ fontSize: 13 }}>{r.sessionCode || 'General'}</td>
                        <td className="text-muted text-nowrap" style={{ fontSize: 13 }}>{formatDateTime(recordTime(r))}</td>
                        <td>{formatDuration(getDuration(r))}</td>
                        <td><ScoreCell score={score} /></td>
                        <td><TierBadge score={score} label={statusLabel(r, score)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </AppLayout>
  );
}
