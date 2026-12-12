import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import AuthLayout, { PasswordInput, PasswordRules, mountGoogleButton } from '../components/AuthLayout';
import { useFeedback } from '../components/Feedback';

export default function EmployeeSignup() {
  const [orgCode, setOrgCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const orgCodeRef = useRef(orgCode);
  orgCodeRef.current = orgCode;

  const navigate = useNavigate();
  const { toast } = useFeedback();

  const handleGoogleCallback = async (googleResponse) => {
    if (!googleResponse || !googleResponse.credential) {
      setError('Google verification failed.');
      return;
    }
    const currentCode = orgCodeRef.current ? orgCodeRef.current.trim() : '';
    if (!currentCode) {
      setError('Please enter your Workspace Code in the field above before joining with Google.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const res = await api.post('/google-signup-emp', {
        token: googleResponse.credential,
        orgCode: currentCode
      });
      if (res && res.success && res.token) {
        localStorage.setItem('uuid_token', res.token);
        localStorage.setItem('user_role', 'EMPLOYEE');
        if (res.name) localStorage.setItem('username', res.name);
        navigate('/employee-dashboard');
      } else {
        setError(res.message || 'Failed to join workspace with Google. Please check your Workspace Code.');
      }
    } catch (err) {
      setError('Failed to join workspace with Google. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => mountGoogleButton('googleEmpJoinBtn', handleGoogleCallback, 'signup_with'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const payload = {
        orgCode: orgCode,
        name: empName,
        email: empEmail,
        password: empPassword
      };
      
      const response = await api.post('/signup-emp', payload);
      if (response.success) {
        toast('Account created. Sign in to continue.', 'success');
        navigate('/');
      } else {
        setError(response.message || 'Failed to join workspace.');
      }
    } catch (err) {
      setError('A network error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Join your team's workspace."
      tagline="Use the workspace code from your host. Your engagement is measured only during sessions you join."
      features={[
        { icon: 'bi-key', title: 'Workspace code', text: 'Your host shares it with you. It looks like ACME-7Q2.' },
        { icon: 'bi-shield-check', title: 'Session-only tracking', text: 'No screenshots or keystrokes, and nothing outside sessions.' },
        { icon: 'bi-laptop', title: 'Desktop or mobile', text: 'Install the agent or join from your phone browser.' },
      ]}
    >
      <h2>Join as participant</h2>
      <p className="lead-text">Create your account in your host's workspace</p>
      {error && <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: 14 }} role="alert"><i className="bi bi-exclamation-circle me-2" aria-hidden="true" />{error}</div>}
      <form className="d-flex flex-column gap-3" onSubmit={handleSubmit}>
        <div>
          <label htmlFor="orgCodeInput" className="form-label">Workspace code</label>
          <input type="text" className="form-control auth-input fw-bold text-center font-mono text-uppercase" id="orgCodeInput" placeholder="ACME-7Q2"
            style={{ letterSpacing: 2, fontSize: '1.1rem', color: 'var(--primary-strong)' }} required value={orgCode} onChange={e => setOrgCode(e.target.value)} />
          <div className="form-text"><i className="bi bi-info-circle me-1" aria-hidden="true" />Ask your host or organizer for this code.</div>
        </div>
        <div>
          <label htmlFor="empName" className="form-label">Full name</label>
          <input type="text" className="form-control auth-input" id="empName" placeholder="Your full name" autoComplete="name" required value={empName} onChange={e => setEmpName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="empEmail" className="form-label">Email</label>
          <input type="email" className="form-control auth-input" id="empEmail" placeholder="you@company.com" autoComplete="email" required value={empEmail} onChange={e => setEmpEmail(e.target.value)} />
        </div>
        <div>
          <label htmlFor="empPassword" className="form-label">Password</label>
          <PasswordInput id="empPassword" value={empPassword} onChange={e => setEmpPassword(e.target.value)} placeholder="Create a password" autoComplete="new-password" />
          <PasswordRules value={empPassword} />
        </div>
        <button type="submit" className="btn btn-primary auth-btn mt-1" disabled={loading}>
          {loading ? <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Joining…</> : 'Join workspace'}
        </button>
      </form>
      <div className="auth-divider">OR</div>
      <p className="text-muted text-center mb-2" style={{ fontSize: 13 }}>Enter the workspace code first, then continue with Google.</p>
      <div id="googleEmpJoinBtn" className="d-flex justify-content-center" style={{ minHeight: 44 }}></div>
      <div className="auth-alt text-center">
        <span className="text-muted" style={{ fontSize: 14 }}>Already have an account? </span>
        <Link to="/" className="fw-semibold text-decoration-none" style={{ fontSize: 14 }}>Sign in</Link>
      </div>
    </AuthLayout>
  );
}
