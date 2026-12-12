// Shared engagement-score helpers. One rule everywhere:
// > 75 = Engaged, 50-75 = Focused, < 50 = Low focus.

export function getScore(rec) {
  if (!rec) return 0;
  if (typeof rec.focusedChecks === 'number' && typeof rec.totalChecks === 'number' && rec.totalChecks > 0) {
    return clamp(Math.round((rec.focusedChecks / rec.totalChecks) * 100));
  }
  const raw = Number(rec.score !== undefined && rec.score !== null ? rec.score : rec.attentionScore);
  if (isNaN(raw)) return 0;
  if (raw > 0 && raw <= 1) return clamp(Math.round(raw * 100));
  return clamp(Math.round(raw));
}

export function getDuration(rec) {
  if (!rec) return 0;
  if (rec.durationSeconds !== undefined && rec.durationSeconds !== null && Number(rec.durationSeconds) > 0) return Number(rec.durationSeconds);
  if (rec.duration !== undefined && rec.duration !== null && Number(rec.duration) > 0) return Number(rec.duration);
  if (rec.totalDuration !== undefined && Number(rec.totalDuration) > 0) return Number(rec.totalDuration);
  if (rec.totalChecks && Number(rec.totalChecks) > 0) return Number(rec.totalChecks) * 10;
  if (Array.isArray(rec.timeline) && rec.timeline.length > 0) return rec.timeline.length * 5;
  return 0;
}

export const TIERS = {
  engaged: { key: 'engaged', label: 'Engaged', range: '76–100' },
  focused: { key: 'focused', label: 'Focused', range: '50–75' },
  low: { key: 'low', label: 'Low focus', range: 'under 50' },
};

export function getTier(score) {
  if (score > 75) return TIERS.engaged;
  if (score >= 50) return TIERS.focused;
  return TIERS.low;
}

export function statusLabel(rec, score) {
  if (rec && typeof rec.status === 'string' && rec.status.trim() !== '') return rec.status;
  return getTier(score).label;
}

export function formatDuration(totalSec) {
  const s = Number(totalSec);
  if (!s || isNaN(s) || s <= 0) return '0s';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return sec ? `${m}m ${sec}s` : `${m}m`;
  return `${sec}s`;
}

export function formatClock(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function recordTime(rec) {
  return rec ? (rec.joinTime || rec.timestamp || null) : null;
}

export function isAiCheck(check) {
  const lowerWin = (check?.window || '').toLowerCase();
  return Boolean(check?.aiDetected) || lowerWin.includes('[ai detected') || lowerWin.includes('[ai tool') || lowerWin.includes('capture evasion');
}

export function isAiAlert(alert) {
  const text = `${alert?.reason || ''} ${alert?.message || ''}`.toLowerCase();
  return text.includes('unauthorized assistance') || text.includes('ai assist') || text.includes('ai tool') || text.includes('[ai detected');
}

function clamp(n) {
  return Math.min(100, Math.max(0, n));
}
