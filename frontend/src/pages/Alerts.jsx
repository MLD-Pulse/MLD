import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import AppLayout from '../components/AppLayout';
import { useFeedback } from '../components/Feedback';
import { EmptyState, PageHeader } from '../components/ui';
import { api } from '../api';
import { isAiAlert } from '../utils/score';

const DISMISSED_KEY = 'mld_dismissed_alerts';
const alertKey = (a) => `${a.name || ''}|${a.reason || a.message || ''}|${a.time || ''}`;

function loadDismissed() {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]')); } catch { return new Set(); }
}

export default function Alerts() {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all');
  const [dismissed, setDismissed] = useState(loadDismissed);
  const navigate = useNavigate();
  const { toast, confirm } = useFeedback();

  const fetchAlerts = async () => {
    try {
      const result = await api.get('/alerts');
      if (Array.isArray(result)) setAlerts(result);
    } catch (error) {
      console.error('Failed to load alerts', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!localStorage.getItem('uuid_token')) { navigate('/'); return undefined; }
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 2500);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = (set) => {
    setDismissed(set);
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(set).slice(-500)));
  };

  const dismissAlert = (a) => {
    const next = new Set(dismissed);
    next.add(alertKey(a));
    persist(next);
  };

  const clearAll = async () => {
    const ok = await confirm({ title: 'Clear all alerts?', message: 'This removes every alert for the workspace.', confirmLabel: 'Clear all', danger: true });
    if (!ok) return;
    try { await api.delete('/alerts'); } catch { /* ignore */ }
    setAlerts([]);
    persist(new Set());
    toast('Alerts cleared', 'success');
  };

  const active = useMemo(() => alerts.filter(a => !dismissed.has(alertKey(a))), [alerts, dismissed]);
  const aiCount = active.filter(isAiAlert).length;
  const lowCount = active.length - aiCount;
  const shown = filter === 'ai' ? active.filter(isAiAlert) : filter === 'low' ? active.filter(a => !isAiAlert(a)) : active;

  return (
    <AppLayout alertCount={active.length}>
      <PageHeader title="Alerts" subtitle="Low engagement and possible AI assistance, newest first">
        <button type="button" className="btn btn-light" onClick={() => { setRefreshing(true); fetchAlerts(); }} disabled={refreshing}>
          <i className={`bi bi-arrow-clockwise me-1 d-inline-block ${refreshing ? 'spin' : ''}`} aria-hidden="true" />Refresh
        </button>
        <button type="button" className="btn btn-outline-danger" onClick={clearAll} disabled={active.length === 0}>Clear all</button>
      </PageHeader>

      <section className="mld-card">
        <div className="mld-card-header">
          <div className="segmented" role="group" aria-label="Filter alerts">
            {[['all', 'All', active.length], ['low', 'Low engagement', lowCount], ['ai', 'AI assistance', aiCount]].map(([key, label, n]) => (
              <button key={key} type="button" className={filter === key ? 'active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label}<span className="chip chip-neutral" style={{ padding: '0 7px' }}>{n}</span>
              </button>
            ))}
          </div>
          <span className="text-muted" style={{ fontSize: 13 }}>Updates every few seconds</span>
        </div>
        <div className="mld-card-body d-flex flex-column gap-2">
          {loading && alerts.length === 0 ? (
            [0, 1, 2].map(i => <div key={i} className="skeleton" style={{ height: 64 }} />)
          ) : shown.length === 0 ? (
            <EmptyState icon="bi-shield-check" title="No active alerts">
              {filter === 'all' ? 'Everyone is above the engagement threshold.' : 'Nothing in this category right now.'}
            </EmptyState>
          ) : shown.map((alert) => {
            const ai = isAiAlert(alert);
            return (
              <div key={alertKey(alert)} className={`alert-row align-items-center ${ai ? 'ai' : ''}`}>
                <div className={`alert-icon ${ai ? 'ai' : 'low'}`}><i className={`bi ${ai ? 'bi-robot' : 'bi-exclamation-triangle'}`} aria-hidden="true" /></div>
                <div className="min-w-0 flex-grow-1">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <b>{alert.name || 'Participant'}</b>
                    <span className={`chip ${ai ? 'chip-low' : 'chip-focused'}`}>{ai ? 'AI assistance review' : 'Low engagement'}</span>
                  </div>
                  <div className="text-muted" style={{ fontSize: 14 }}>{alert.reason || alert.message}</div>
                </div>
                {alert.time && <span className="text-muted text-nowrap d-none d-sm-inline" style={{ fontSize: 13 }}><i className="bi bi-clock me-1" aria-hidden="true" />{alert.time}</span>}
                <button type="button" className="btn btn-sm btn-light" onClick={() => dismissAlert(alert)}>Dismiss</button>
              </div>
            );
          })}
        </div>
      </section>
    </AppLayout>
  );
}
