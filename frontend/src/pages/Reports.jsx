import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import AppLayout from '../components/AppLayout';
import TimelineModal from '../components/TimelineModal';
import { useFeedback } from '../components/Feedback';
import { Avatar, EmptyState, PageHeader, ScoreCell, SkeletonRows, StatCard, TierBadge } from '../components/ui';
import { api } from '../api';
import { getScore, getDuration, getTier, formatDuration, formatDateTime, recordTime, statusLabel, isAiCheck } from '../utils/score';
import { isManagerRole } from '../utils/session';

const PAGE_SIZE = 15;

export default function Reports() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [timelineFor, setTimelineFor] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [sessionFilter, setSessionFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [deletingKey, setDeletingKey] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  });
  const isManager = isManagerRole();
  const navigate = useNavigate();
  const { toast, confirm } = useFeedback();

  const fetchReports = async () => {
    try {
      const result = await api.get('/engagement');
      if (Array.isArray(result)) setData(result);
    } catch (error) {
      console.error('Failed to load reports', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!localStorage.getItem('uuid_token')) { navigate('/'); return undefined; }
    fetchReports();
    const interval = setInterval(fetchReports, 5000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { setPage(1); }, [searchTerm, sessionFilter, tierFilter, sort]);

  const rowKey = (emp) => (emp.id ? `id_${emp.id}` : `ts_${emp.timestamp}_${emp.name}`);

  const handleDeleteReport = async (emp) => {
    const t = recordTime(emp);
    const ok = await confirm({
      title: 'Delete this report?',
      message: `The report for ${emp.name || 'this participant'}${t ? ` (${formatDateTime(t)})` : ''} will be permanently deleted.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    const key = rowKey(emp);
    try {
      setDeletingKey(key);
      const params = new URLSearchParams();
      if (emp.id) params.append('id', emp.id);
      if (emp.timestamp) params.append('timestamp', emp.timestamp);
      if (emp.sessionCode) params.append('sessionCode', emp.sessionCode);
      const res = await api.delete(`/engagement?${params.toString()}`);
      if (res && res.success) {
        setData(prev => prev.filter(item => (emp.id && item.id ? item.id !== emp.id : item.timestamp !== emp.timestamp)));
        toast('Report deleted', 'success');
      } else {
        toast(res?.message || 'Failed to delete report.', 'error');
      }
    } catch (err) {
      console.error('Delete error:', err);
      toast('Failed to delete report. Please try again.', 'error');
    } finally {
      setDeletingKey(null);
    }
  };

  const sessions = useMemo(() => Array.from(new Set(data.map(d => d.sessionCode).filter(Boolean))), [data]);

  const filteredData = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const rows = data.filter(emp => {
      if (q && !(emp.name || '').toLowerCase().includes(q)) return false;
      if (sessionFilter !== 'all' && emp.sessionCode !== sessionFilter) return false;
      if (tierFilter !== 'all' && getTier(getScore(emp)).key !== tierFilter) return false;
      return true;
    });
    const dir = sort.dir === 'asc' ? 1 : -1;
    const val = (r) => {
      if (sort.key === 'name') return (r.name || '').toLowerCase();
      if (sort.key === 'score') return getScore(r);
      if (sort.key === 'duration') return getDuration(r);
      const t = new Date(recordTime(r) || 0).getTime();
      return isNaN(t) ? 0 : t;
    };
    return [...rows].sort((a, b) => (val(a) > val(b) ? dir : val(a) < val(b) ? -dir : 0));
  }, [data, searchTerm, sessionFilter, tierFilter, sort]);

  const pages = Math.max(1, Math.ceil(filteredData.length / PAGE_SIZE));
  const pageRows = filteredData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const avg = filteredData.length ? Math.round(filteredData.reduce((a, r) => a + getScore(r), 0) / filteredData.length) : 0;
  const lowCount = filteredData.filter(r => getScore(r) < 50).length;
  const monthLabel = (() => {
    const [y, m] = selectedMonth.split('-');
    return new Date(parseInt(y, 10), parseInt(m, 10) - 1).toLocaleString('default', { month: 'long' });
  })();

  const toggleSort = (key) => setSort(s => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }));
  const sortHeader = (k, children, width) => (
    <th scope="col" key={k} style={{ width }} aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`sort-btn ${sort.key === k ? 'active' : ''}`} onClick={() => toggleSort(k)}>
        {children}
        <i className={`bi ${sort.key !== k ? 'bi-chevron-expand' : sort.dir === 'asc' ? 'bi-chevron-up' : 'bi-chevron-down'}`} aria-hidden="true" />
      </button>
    </th>
  );

  const handleExport = async () => {
    if (filteredData.length === 0) { toast('No data to export.', 'error'); return; }
    const [year, month] = selectedMonth.split('-');
    const dataForMonth = filteredData.filter(emp => {
      const date = new Date(recordTime(emp) || new Date().toISOString());
      return date.getFullYear() === parseInt(year, 10) && (date.getMonth() + 1) === parseInt(month, 10);
    });
    if (dataForMonth.length === 0) { toast(`No records found for ${monthLabel} ${year}.`, 'error'); return; }

    const groupedByDay = {};
    dataForMonth.forEach(emp => {
      const date = new Date(recordTime(emp) || new Date().toISOString());
      const day = date.getDate();
      if (!groupedByDay[day]) groupedByDay[day] = [];
      groupedByDay[day].push({ ...emp, dateObj: date });
    });

    const workbook = new ExcelJS.Workbook();
    const monthName = new Date(parseInt(year, 10), parseInt(month, 10) - 1).toLocaleString('default', { month: 'short' });
    Object.keys(groupedByDay).sort((a, b) => a - b).forEach(day => {
      const ws = workbook.addWorksheet(`${monthName} ${day}`);
      ws.columns = [
        { header: 'Participant', key: 'name', width: 22 },
        { header: 'Session Code', key: 'sessionCode', width: 16 },
        { header: 'Duration', key: 'duration', width: 14 },
        { header: 'Score (%)', key: 'score', width: 14 },
        { header: 'Status', key: 'status', width: 18 },
        { header: 'Date & Time', key: 'dateTime', width: 25 },
      ];
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
      groupedByDay[day].forEach(emp => {
        const score = getScore(emp);
        const row = ws.addRow({
          name: emp.name,
          sessionCode: emp.sessionCode || '—',
          duration: formatDuration(getDuration(emp)),
          score: `${score}%`,
          status: statusLabel(emp, score),
          dateTime: emp.dateObj.toLocaleString(),
        });
        const fill = score > 75 ? 'FFDCFCE7' : (score >= 50 ? 'FFFEF3C7' : 'FFFEE2E2');
        row.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }; });
      });
    });
    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${monthName}_Engagement_Score.xlsx`);
    toast(`Exported ${dataForMonth.length} records for ${monthLabel}`, 'success');
  };

  return (
    <AppLayout>
      <PageHeader title="Engagement reports" subtitle="Every participant record from past and live sessions">
        <input type="month" className="form-control" style={{ width: 170 }} value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} aria-label="Month to export" />
        <button type="button" onClick={handleExport} className="btn btn-primary">
          <i className="bi bi-download me-2" aria-hidden="true" />Export {monthLabel} (.xlsx)
        </button>
      </PageHeader>

      <section className="stat-grid" aria-label="Summary">
        <StatCard label="Records shown" icon="bi-list-ul" value={filteredData.length} meta={`${data.length} in total`} />
        <StatCard label="Sessions" icon="bi-collection" value={sessions.length} />
        <StatCard label="Average score" icon="bi-activity" value={`${avg}%`} valueClass={filteredData.length ? `text-${getTier(avg).key}` : ''} />
        <StatCard label="Low-focus records" icon="bi-exclamation-triangle" value={lowCount} valueClass={lowCount ? 'text-low' : ''} />
      </section>

      <section className="mld-card">
        <div className="mld-card-body d-flex flex-wrap gap-3 align-items-end" style={{ borderBottom: '1px solid var(--border-soft)' }}>
          <div style={{ flex: '2 1 240px' }}>
            <label className="form-label" htmlFor="reportSearch">Search participant</label>
            <div className="position-relative">
              <i className="bi bi-search position-absolute text-muted" style={{ left: 12, top: '50%', transform: 'translateY(-50%)' }} aria-hidden="true" />
              <input id="reportSearch" type="search" className="form-control" style={{ paddingLeft: 36 }} placeholder="Search by name" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
            </div>
          </div>
          <div style={{ flex: '1 1 160px' }}>
            <label className="form-label" htmlFor="sessionFilter">Session</label>
            <select id="sessionFilter" className="form-select" value={sessionFilter} onChange={e => setSessionFilter(e.target.value)}>
              <option value="all">All sessions</option>
              {sessions.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="d-flex flex-wrap gap-2" role="group" aria-label="Filter by status">
            {[['all', 'All'], ['engaged', 'Engaged'], ['focused', 'Focused'], ['low', 'Low focus']].map(([k, label]) => (
              <button key={k} type="button" className={`filter-chip ${tierFilter === k ? 'active' : ''}`} style={{ padding: '10px 14px' }} aria-pressed={tierFilter === k} onClick={() => setTierFilter(k)}>{label}</button>
            ))}
          </div>
        </div>

        <div className="table-scroll">
          <table className="mld-table">
            <thead>
              <tr>
                {sortHeader('name', 'Participant')}
                <th scope="col">Session</th>
                {sortHeader('date', 'Date')}
                {sortHeader('duration', 'Duration')}
                {sortHeader('score', 'Score')}
                <th scope="col">Status</th>
                <th scope="col" className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && data.length === 0 ? (
                <SkeletonRows rows={6} cols={7} />
              ) : pageRows.length === 0 ? (
                <tr><td colSpan="7"><EmptyState icon="bi-search" title="No records found">{data.length ? 'Try a different search or filter.' : 'Reports appear here after your first session.'}</EmptyState></td></tr>
              ) : pageRows.map((emp) => {
                const score = getScore(emp);
                const key = rowKey(emp);
                const hasAi = Array.isArray(emp.timeline) && emp.timeline.some(isAiCheck);
                return (
                  <tr key={key}>
                    <td><div className="d-flex align-items-center gap-2 fw-medium"><Avatar name={emp.name} />{emp.name || 'Participant'}{emp.isLive && <span className="chip chip-engaged chip-live"><span className="chip-dot" />Live</span>}</div></td>
                    <td className="font-mono" style={{ fontSize: 13 }}>{emp.sessionCode || '—'}</td>
                    <td className="text-muted text-nowrap" style={{ fontSize: 13 }}>{formatDateTime(recordTime(emp))}</td>
                    <td className="text-nowrap">{formatDuration(getDuration(emp))}</td>
                    <td><ScoreCell score={score} /></td>
                    <td><div className="d-flex gap-1 flex-wrap"><TierBadge score={score} label={statusLabel(emp, score)} />{hasAi && <span className="chip chip-low"><i className="bi bi-robot" aria-hidden="true" />AI</span>}</div></td>
                    <td className="text-end text-nowrap">
                      <button type="button" className="btn btn-sm btn-light me-2" onClick={() => setTimelineFor(emp)}>
                        <i className="bi bi-clock-history me-1" aria-hidden="true" />Timeline
                      </button>
                      {isManager && !emp.isLive && (
                        <button type="button" className="icon-btn danger" style={{ width: 32, height: 32, verticalAlign: 'middle' }}
                          aria-label={`Delete report for ${emp.name || 'participant'}`} disabled={deletingKey === key} onClick={() => handleDeleteReport(emp)}>
                          {deletingKey === key ? <span className="spinner-border spinner-border-sm" aria-hidden="true" /> : <i className="bi bi-trash" aria-hidden="true" />}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredData.length > 0 && (
          <div className="mld-card-footer d-flex flex-wrap gap-2 justify-content-between align-items-center" style={{ fontSize: 13 }}>
            <span className="text-muted">Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredData.length)} of {filteredData.length}</span>
            <nav className="d-flex gap-1" aria-label="Pagination">
              <button type="button" className="btn btn-sm btn-light" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</button>
              <span className="px-2 align-self-center text-muted">Page {page} of {pages}</span>
              <button type="button" className="btn btn-sm btn-light" disabled={page === pages} onClick={() => setPage(p => p + 1)}>Next</button>
            </nav>
          </div>
        )}
      </section>

      <TimelineModal open={Boolean(timelineFor)} onClose={() => setTimelineFor(null)} timeline={timelineFor?.timeline || []} report={timelineFor} />
    </AppLayout>
  );
}
