import { useState } from 'react';

const DEFAULT_FEATURES = [
  { icon: 'bi-activity', title: 'Live engagement scores', text: 'Every participant, updated every few seconds.' },
  { icon: 'bi-shield-check', title: 'Session-only tracking', text: 'No screenshots or keystrokes, and nothing outside sessions.' },
  { icon: 'bi-file-earmark-spreadsheet', title: 'Reports you can export', text: 'Per-session timelines in Excel or CSV.' },
];

export default function AuthLayout({ title, tagline, features = DEFAULT_FEATURES, children }) {
  return (
    <div className="auth-layout">
      <section className="auth-brand-panel">
        <div className="auth-brand-logo"><img src="/logo.png" alt="" />Meeting Leech Detector</div>
        <div className="auth-brand-content">
          <h1>{title}</h1>
          <p className="auth-tagline">{tagline}</p>
          <ul className="auth-features">
            {features.map((f) => (
              <li key={f.title}>
                <div className="fi"><i className={`bi ${f.icon}`} aria-hidden="true" /></div>
                <div><b>{f.title}</b><span>{f.text}</span></div>
              </li>
            ))}
          </ul>
        </div>
        <div className="auth-foot">Windows, macOS, Linux and mobile web</div>
      </section>
      <section className="auth-form-panel">
        <div className="auth-form-card">{children}</div>
      </section>
    </div>
  );
}

export function PasswordInput({ id, value, onChange, placeholder = 'Your password', autoComplete = 'current-password', required = true }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-wrap">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        className="form-control auth-input"
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        value={value}
        onChange={onChange}
      />
      <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
        <i className={`bi ${show ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true" />
      </button>
    </div>
  );
}

export function passwordChecks(pw) {
  return [
    { label: '8+ characters', ok: pw.length >= 8 },
    { label: 'Uppercase', ok: /[A-Z]/.test(pw) },
    { label: 'Lowercase', ok: /[a-z]/.test(pw) },
    { label: 'Number', ok: /[0-9]/.test(pw) },
  ];
}

export function PasswordRules({ value }) {
  return (
    <ul className="pw-rules" aria-label="Password requirements">
      {passwordChecks(value).map((r) => (
        <li key={r.label} className={r.ok ? 'ok' : ''}>
          <i className={`bi ${r.ok ? 'bi-check-circle-fill' : 'bi-circle'} me-1`} aria-hidden="true" />{r.label}
        </li>
      ))}
    </ul>
  );
}

export const GOOGLE_CLIENT_ID = '117803210601-81apks2hhlv1p4og1g5knp85375r69em.apps.googleusercontent.com';

// Renders the Google Identity button into the container. Google only accepts
// a pixel width, so measure the container instead of passing '100%'.
// Returns a cleanup function for useEffect.
export function mountGoogleButton(containerId, callback, text) {
  const init = () => {
    if (!window.google?.accounts?.id) return false;
    window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback, auto_select: false });
    const el = document.getElementById(containerId);
    if (el) {
      el.innerHTML = '';
      const width = Math.min(400, Math.max(200, Math.round(el.getBoundingClientRect().width || 360)));
      window.google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', width, text, shape: 'rectangular' });
    }
    return true;
  };
  if (init()) return () => {};
  const timer = setInterval(() => { if (init()) clearInterval(timer); }, 400);
  return () => clearInterval(timer);
}
