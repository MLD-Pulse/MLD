import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import AuthLayout, { PasswordInput, PasswordRules, mountGoogleButton } from '../components/AuthLayout';
import { useFeedback } from '../components/Feedback';
import { copyText } from '../utils/session';

export default function OrganizationSignup() {
  const [orgName, setOrgName] = useState('');
  const [managerName, setManagerName] = useState('');
  const [orgEmail, setOrgEmail] = useState('');
  const [orgPassword, setOrgPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [successCode, setSuccessCode] = useState('');
  const navigate = useNavigate();
  const { toast } = useFeedback();
  
  const orgNameRef = useRef(orgName);
  orgNameRef.current = orgName;

  const handleGoogleCallback = async (googleResponse) => {
    if (!googleResponse || !googleResponse.credential) {
      setError('Google verification failed.');
      return;
    }
    const currentOrg = orgNameRef.current ? orgNameRef.current.trim() : '';
    if (!currentOrg) {
      setError('Please enter your Workspace Name in the field above before registering with Google.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const res = await api.post('/google-signup-org', {
        token: googleResponse.credential,
        orgName: currentOrg
      });
      if (res && res.success) {
        if (res.token) {
          localStorage.setItem('uuid_token', res.token);
          localStorage.setItem('user_role', res.role || 'ADMIN');
          if (res.name) localStorage.setItem('username', res.name);
          navigate('/manager-dashboard');
        } else if (res.orgCode) {
          setSuccessCode(res.orgCode);
        }
      } else {
        setError(res.message || 'Failed to register workspace with Google. Email might already be in use.');
      }
    } catch (err) {
      setError('Failed to register workspace with Google. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (successCode) return undefined;
    return mountGoogleButton('googleOrgSignupBtn', handleGoogleCallback, 'signup_with');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [successCode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const payload = {
        orgName: orgName,
        name: orgName,
        managerName: managerName,
        email: orgEmail,
        password: orgPassword
      };
      
      const response = await api.post('/signup-org', payload);
      if (response.success && response.orgCode) {
        setSuccessCode(response.orgCode);
      } else {
        setError(response.message || 'Failed to register workspace.');
      }
    } catch (err) {
      setError('A network error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const copyCode = async () => {
    if (await copyText(successCode)) toast('Workspace code copied', 'success');
  };

  return (
    <AuthLayout
      title="Set up your workspace."
      tagline="Create a workspace in under a minute, share its code with participants and start measuring engagement in your next meeting."
    >
      {successCode ? (
        <div className="text-center">
          <div className="text-engaged mb-2"><i className="bi bi-check-circle-fill" style={{ fontSize: '2.75rem' }} aria-hidden="true" /></div>
          <h2>Workspace created</h2>
          <p className="lead-text mb-3">Share this code with your participants so they can join.</p>
          <div className="mld-card mld-card-body d-flex align-items-center justify-content-between gap-2 mb-3">
            <span className="code-display">{successCode}</span>
            <button type="button" className="btn btn-light" onClick={copyCode}><i className="bi bi-copy me-1" aria-hidden="true" />Copy</button>
          </div>
          <Link to="/" className="btn btn-primary auth-btn">Go to sign in</Link>
        </div>
      ) : (
        <>
          <h2>Create a workspace</h2>
          <p className="lead-text">You'll be the host for your team's sessions</p>
          {error && <div className="alert alert-danger py-2 px-3 mb-3" style={{ fontSize: 14 }} role="alert"><i className="bi bi-exclamation-circle me-2" aria-hidden="true" />{error}</div>}
          <form className="d-flex flex-column gap-3" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="orgName" className="form-label">Workspace name</label>
              <input type="text" className="form-control auth-input" id="orgName" placeholder="e.g. Acme Product Team" required value={orgName} onChange={e => setOrgName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="managerName" className="form-label">Your name</label>
              <input type="text" className="form-control auth-input" id="managerName" placeholder="Host or organizer name" autoComplete="name" required value={managerName} onChange={e => setManagerName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="orgEmail" className="form-label">Email</label>
              <input type="email" className="form-control auth-input" id="orgEmail" placeholder="you@company.com" autoComplete="email" required value={orgEmail} onChange={e => setOrgEmail(e.target.value)} />
            </div>
            <div>
              <label htmlFor="orgPassword" className="form-label">Password</label>
              <PasswordInput id="orgPassword" value={orgPassword} onChange={e => setOrgPassword(e.target.value)} placeholder="Create a password" autoComplete="new-password" />
              <PasswordRules value={orgPassword} />
            </div>
            <button type="submit" className="btn btn-primary auth-btn mt-1" disabled={loading}>
              {loading ? <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Creating workspace…</> : 'Create workspace'}
            </button>
          </form>
          <div className="auth-divider">OR</div>
          <p className="text-muted text-center mb-2" style={{ fontSize: 13 }}>Fill in the workspace name first, then continue with Google.</p>
          <div id="googleOrgSignupBtn" className="d-flex justify-content-center" style={{ minHeight: 44 }}></div>
        </>
      )}
      <div className="auth-alt text-center">
        <span className="text-muted" style={{ fontSize: 14 }}>Already have an account? </span>
        <Link to="/" className="fw-semibold text-decoration-none" style={{ fontSize: 14 }}>Sign in</Link>
      </div>
    </AuthLayout>
  );
}
