import { useEffect, useRef } from 'react';
import { getTier } from '../utils/score';

const AVATAR_COLORS = [
  ['#e0e7ff', '#3730a3'], ['#fce7f3', '#9d174d'], ['#dcfce7', '#166534'], ['#fef3c7', '#92400e'],
  ['#e0f2fe', '#075985'], ['#ede9fe', '#5b21b6'], ['#ffedd5', '#9a3412'], ['#ccfbf1', '#115e59'],
];

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Avatar({ name, size = 32, solid = false }) {
  const str = String(name || '');
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  const [bg, fg] = AVATAR_COLORS[hash % AVATAR_COLORS.length];
  const style = solid
    ? { width: size, height: size, background: '#312e81', color: '#fff', fontSize: Math.round(size * 0.36) }
    : { width: size, height: size, background: bg, color: fg, fontSize: Math.round(size * 0.36) };
  return <span className="avatar" style={style} aria-hidden="true">{initials(name)}</span>;
}

export function TierBadge({ score, label }) {
  const tier = getTier(score);
  return <span className={`chip chip-${tier.key}`}>{label || tier.label}</span>;
}

export function ScoreBar({ score, width = 110 }) {
  const tier = getTier(score);
  return (
    <div className="score-bar" style={{ width }} role="presentation">
      <span className={`fill-${tier.key}`} style={{ width: `${Math.min(100, Math.max(0, score))}%` }} />
    </div>
  );
}

export function ScoreCell({ score, showBadge = false, label }) {
  const tier = getTier(score);
  return (
    <div className="d-flex align-items-center gap-2">
      <b className={`text-${tier.key}`} style={{ minWidth: 40 }}>{score}%</b>
      <ScoreBar score={score} width={90} />
      {showBadge && <TierBadge score={score} label={label} />}
    </div>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <header className="page-header">
      <div className="min-w-0">
        <h1>{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}

export function StatCard({ label, icon, value, valueClass = '', meta, children }) {
  return (
    <div className="mld-card stat-card">
      <div className="label"><span>{label}</span>{icon && <i className={`bi ${icon}`} aria-hidden="true" />}</div>
      <div className={`value ${valueClass}`}>{value}</div>
      {meta && <div className="meta">{meta}</div>}
      {children}
    </div>
  );
}

export function EmptyState({ icon = 'bi-inbox', title, children }) {
  return (
    <div className="empty-state">
      <div className="icon"><i className={`bi ${icon}`} aria-hidden="true" /></div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function SkeletonRows({ rows = 4, cols = 4 }) {
  return Array.from({ length: rows }).map((_, r) => (
    <tr key={r}>
      {Array.from({ length: cols }).map((__, c) => (
        <td key={c}><div className="skeleton" style={{ height: 14, width: c === 0 ? '70%' : '50%' }} /></td>
      ))}
    </tr>
  ));
}

export function Modal({ open, onClose, title, icon, size = '', children, footer, flush = false, headerExtra }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const t = setTimeout(() => {
      const el = ref.current?.querySelector('input, button, select, textarea, [href]');
      el?.focus();
    }, 20);
    return () => {
      document.removeEventListener('keydown', onKey);
      clearTimeout(t);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="mld-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`mld-modal ${size}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} ref={ref}>
        <div className="mld-modal-header">
          <h2>{icon && <i className={`bi ${icon} text-primary`} aria-hidden="true" />}{title}</h2>
          <div className="d-flex align-items-center gap-2">
            {headerExtra}
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>
        </div>
        <div className={`mld-modal-body ${flush ? 'flush' : ''}`}>{children}</div>
        {footer && <div className="mld-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
