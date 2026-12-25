import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../api';
import AuthLayout, { PasswordInput, PasswordRules, mountGoogleButton } from '../components/AuthLayout';
import { Modal } from '../components/ui';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  // Forgot Password Modal States
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotStep, setForgotStep] = useState(1); // 1 = request code, 2 = enter otp & new pass, 3 = success
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');

  useEffect(() => {
    // If already logged in, redirect
    const token = localStorage.getItem('uuid_token');
    const role = localStorage.getItem('user_role');
    if (token) {
      if (role === 'MANAGER' || role === 'ADMIN') {
        navigate('/manager-dashboard');
      } else {
        navigate('/employee-dashboard');
      }
    }
  }, [navigate]);

  const handleGoogleCallback = async (googleResponse) => {
    if (!googleResponse || !googleResponse.credential) {
      setError('Google sign-in could not be completed.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/google-login', { token: googleResponse.credential });
      if (res && res.success && res.token) {
        localStorage.setItem('uuid_token', res.token);
        localStorage.setItem('user_role', res.role || 'EMPLOYEE');
        if (res.name) localStorage.setItem('username', res.name);
        if (res.orgName) localStorage.setItem('org_name', res.orgName);
        if (res.orgCode) localStorage.setItem('org_code', res.orgCode);
        
        if (res.role === 'MANAGER' || res.role === 'ADMIN') {
          navigate('/manager-dashboard');
        } else {
          navigate('/employee-dashboard');
        }
      } else {
        setError(res.message || "You haven't joined any workspace yet. Please register your workspace or join as a participant with your Workspace Code first.");
      }
    } catch (err) {
      setError('Failed to sign in with Google. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => mountGoogleButton('googleSignInBtn', handleGoogleCallback, 'signin_with'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const payload = { email, password };
      const response = await api.post('/login', payload);
      
      if (response.success && response.token) {
        localStorage.setItem('uuid_token', response.token);
        localStorage.setItem('user_role', response.role || 'EMPLOYEE');
        if (response.name) localStorage.setItem('username', response.name);
        if (response.orgName) localStorage.setItem('org_name', response.orgName);
        if (response.orgCode) localStorage.setItem('org_code', response.orgCode);
        
        if (response.role === 'MANAGER' || response.role === 'ADMIN') {
          navigate('/manager-dashboard');
        } else {
          navigate('/employee-dashboard');
        }
      } else {
        setError(response.message || 'Login failed. Check your credentials.');
      }
    } catch (err) {
      setError('A network error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const openForgotPassword = () => {
    setForgotEmail(email || '');
    setForgotOtp('');
    setNewPassword('');
    setConfirmPassword('');
    setForgotError('');
    setForgotSuccess('');
    setDevOtpHint('');
    setForgotStep(1);
    setShowForgotModal(true);
  };

  const handleRequestResetOtp = async (e) => {
    e.preventDefault();
    if (!forgotEmail || !forgotEmail.trim()) {
      setForgotError('Please enter your registered email address.');
      return;
    }
    setForgotError('');
    setForgotLoading(true);
    try {
      const res = await api.post('/forgot-password', { email: forgotEmail.trim() });
      if (res && res.success) {
        setForgotStep(2);
        if (res.devOtp) {
          setDevOtpHint(res.devOtp);
        }
        setForgotSuccess(res.message || 'Verification code generated.');
      } else {
        setForgotError(res.message || 'Could not find an account with that email.');
      }
    } catch (err) {
      setForgotError('Failed to send verification code. Please check your network and try again.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e) => {
    e.preventDefault();
    if (!forgotOtp || !forgotOtp.trim()) {
      setForgotError('Please enter the 6-digit verification code.');
      return;
    }
    if (!newPassword || newPassword.length < 8) {
      setForgotError('Password must be at least 8 characters long.');
      return;
    }
    if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setForgotError('Password must contain at least one uppercase letter, one lowercase letter, and one number.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setForgotError('New passwords do not match.');
      return;
    }

    setForgotError('');
    setForgotLoading(true);
    try {
      const res = await api.post('/reset-password', {
        email: forgotEmail.trim(),
        otp: forgotOtp.trim(),
        newPassword
      });
      if (res && res.success) {
        setForgotStep(3);
      } else {
        setForgotError(res.message || 'Password reset failed. Invalid or expired code.');
      }
    } catch (err) {
      setForgotError('Network error while resetting password. Please try again.');
    } finally {
      setForgotLoading(false);
    }
  };

  const finishAndSignIn = () => {
    setEmail(forgotEmail);
    setPassword('');
    setShowForgotModal(false);
  };

  const forgotTitle = forgotStep === 3 ? 'Password updated' : 'Reset your password';

  return (
    <AuthLayout
      title="See who is really in the meeting."
      tagline="MLD measures focus during live sessions so hosts can spot disengagement early and keep meetings worth everyone's time."
    >
      <h2>Welcome back</h2>
      <p className="lead-text">Sign in to your workspace</p>

      {error && <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: 14 }} role="alert"><i className="bi bi-exclamation-circle me-2" aria-hidden="true" />{error}</div>}

      <form id="loginForm" onSubmit={handleSubmit} className="d-flex flex-column gap-3">
        <div>
          <label htmlFor="email" className="form-label">Email</label>
          <input type="email" className="form-control auth-input" id="email" placeholder="you@company.com" autoComplete="email" required
            value={email} onChange={e => setEmail(e.target.value)} />
        </div>
        <div>
          <div className="d-flex justify-content-between align-items-center">
            <label htmlFor="password" className="form-label">Password</label>
            <button type="button" className="btn btn-link p-0 text-decoration-none fw-semibold mb-1" style={{ fontSize: 13 }} onClick={openForgotPassword}>Forgot password?</button>
          </div>
          <PasswordInput id="password" value={password} onChange={e => setPassword(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary auth-btn mt-1" disabled={loading}>
          {loading ? <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Signing in…</> : 'Sign in'}
        </button>
      </form>

      <div className="auth-divider">OR</div>
      <div id="googleSignInBtn" className="d-flex justify-content-center" style={{ minHeight: 44 }}></div>

      <div className="auth-alt">
        <p className="text-muted mb-2" style={{ fontSize: 14 }}>New to MLD?</p>
        <div className="d-flex gap-2 flex-wrap">
          <Link to="/organization-signup" className="btn btn-outline-primary flex-fill">Register a workspace</Link>
          <Link to="/employee-signup" className="btn btn-light flex-fill" style={{ background: 'var(--primary-soft)', color: 'var(--primary-strong)', borderColor: 'transparent' }}>Join as participant</Link>
        </div>
      </div>

      <Modal open={showForgotModal} onClose={() => setShowForgotModal(false)} size="sm" icon={forgotStep === 3 ? 'bi-check-circle' : 'bi-shield-lock'} title={forgotTitle}>
        {forgotError && <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: 14 }} role="alert">{forgotError}</div>}

        {forgotStep === 1 && (
          <form onSubmit={handleRequestResetOtp} className="d-flex flex-column gap-3">
            <p className="text-muted m-0" style={{ fontSize: 14 }}>Enter your account email and we&apos;ll send you a 6-digit code to reset your password.</p>
            <div>
              <label className="form-label" htmlFor="forgotEmail">Email</label>
              <input id="forgotEmail" type="email" className="form-control auth-input" placeholder="you@company.com" required value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-primary auth-btn" disabled={forgotLoading}>
              {forgotLoading ? <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Sending code…</> : 'Send verification code'}
            </button>
          </form>
        )}

        {forgotStep === 2 && (
          <form onSubmit={handleResetPasswordSubmit} className="d-flex flex-column gap-3">
            <div className="d-flex justify-content-between align-items-center" style={{ fontSize: 13 }}>
              <span className="text-muted">Code for <b className="text-body">{forgotEmail}</b></span>
              <button type="button" className="btn btn-link p-0 text-decoration-none" style={{ fontSize: 13 }} onClick={() => setForgotStep(1)}>Change email</button>
            </div>
            {forgotSuccess && <p className="text-muted m-0" style={{ fontSize: 14 }} role="status">{forgotSuccess}</p>}
            {devOtpHint && (
              <div className="info-note justify-content-between align-items-center">
                <span>Verification code: <b className="font-mono">{devOtpHint}</b></span>
                <button type="button" className="btn btn-sm btn-outline-primary py-0" onClick={() => setForgotOtp(devOtpHint)}>Autofill</button>
              </div>
            )}
            <div>
              <label className="form-label" htmlFor="forgotOtp">6-digit code</label>
              <input id="forgotOtp" type="text" inputMode="numeric" maxLength="6" className="form-control auth-input text-center fw-bold font-mono" style={{ letterSpacing: 6, fontSize: '1.25rem' }}
                placeholder="000000" required value={forgotOtp} onChange={e => setForgotOtp(e.target.value.replace(/\D/g, ''))} />
            </div>
            <div>
              <label className="form-label" htmlFor="newPassword">New password</label>
              <PasswordInput id="newPassword" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="New password" autoComplete="new-password" />
              <PasswordRules value={newPassword} />
            </div>
            <div>
              <label className="form-label" htmlFor="confirmPassword">Confirm new password</label>
              <PasswordInput id="confirmPassword" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Re-enter new password" autoComplete="new-password" />
            </div>
            <button type="submit" className="btn btn-primary auth-btn" disabled={forgotLoading}>
              {forgotLoading ? <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Updating…</> : 'Reset password'}
            </button>
          </form>
        )}

        {forgotStep === 3 && (
          <div className="text-center py-2">
            <div className="text-engaged mb-2"><i className="bi bi-check-circle-fill" style={{ fontSize: '2.75rem' }} aria-hidden="true" /></div>
            <p className="text-muted" style={{ fontSize: 14 }}>Your password has been updated. You can sign in with it now.</p>
            <button type="button" className="btn btn-primary auth-btn" onClick={finishAndSignIn}>Sign in now</button>
          </div>
        )}
      </Modal>
    </AuthLayout>
  );
}
