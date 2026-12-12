import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { isMobileDevice } from '../utils/device';

export default function MobileAgent() {
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [currentSessionCode, setCurrentSessionCode] = useState('');
  const [webcamActive, setWebcamActive] = useState(false);
  const [isFocused, setIsFocused] = useState(true);
  const [onMobile] = useState(() => isMobileDevice());
  const [cameraError, setCameraError] = useState('');
  
  const videoRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const token = localStorage.getItem('uuid_token');
    if (!token) {
      navigate('/');
      return;
    }

    const handleVisibilityChange = () => {
      setIsFocused(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const runTelemetry = async () => {
      try {
        const sessionRes = await api.get('/active-session');
        if (sessionRes && sessionRes.active && sessionRes.sessionCode) {
          setIsMonitoring(true);
          setCurrentSessionCode(sessionRes.sessionCode);
          
          const isVisible = document.visibilityState === 'visible';
          const windowTitle = isVisible ? 'Google Meet (Mobile Web Agent)' : 'Unknown Background App';
          
          await api.post('/track', {
            sessionCode: sessionRes.sessionCode,
            window: windowTitle,
            webcam: webcamActive,
            idle: isVisible ? 0 : 999 
          });
        } else {
          setIsMonitoring(false);
          setCurrentSessionCode('');
        }
      } catch (error) {
        console.error('Agent loop error', error);
      }
    };

    const loopInterval = setInterval(runTelemetry, 5000);
    runTelemetry();

    return () => {
      clearInterval(loopInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [navigate, webcamActive]);

  const enableCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setWebcamActive(true);
    } catch {
      setCameraError('Camera access was denied, so your webcam is reported as off.');
    }
  };

  const kv = (label, value, cls = '') => (
    <div className="row-kv"><span className="k">{label}</span><span className={`fw-semibold ${cls}`}>{value}</span></div>
  );

  return (
    <div className="agent-dark">
      <div style={{ width: '100%', maxWidth: 440 }}>
        <div className="d-flex align-items-center gap-2 mb-4">
          <img src="/logo.png" alt="" width="36" height="36" className="rounded-3" />
          <div>
            <div className="fw-bold text-white">Mobile web agent</div>
            <div style={{ fontSize: 13, color: '#94a3b8' }}>This browser tab reports your engagement</div>
          </div>
        </div>

        {!onMobile && (
          <div className="p-3 rounded-3 mb-3" style={{ background: '#1e293b', border: '1px solid #334155', fontSize: 13, color: '#cbd5e1' }}>
            <i className="bi bi-laptop me-2" aria-hidden="true" />
            On a computer? The <Link to="/agent-setup" style={{ color: '#a5b4fc' }}>desktop agent</Link> keeps tracking in the background. This page only works while the tab stays open.
          </div>
        )}

        <div className="panel mb-3">
          <div className="d-flex justify-content-between align-items-center px-4 pt-4">
            <span className="fw-semibold text-white"><i className="bi bi-activity me-2" style={{ color: '#a5b4fc' }} aria-hidden="true" />Status</span>
            {isMonitoring ? (
              <span className="chip chip-live" style={{ background: 'rgba(18,163,107,0.18)', color: '#6ee7b7' }}><span className="chip-dot" />Recording</span>
            ) : (
              <span className="chip" style={{ background: '#334155', color: '#cbd5e1' }}>Standby</span>
            )}
          </div>
          <div className="px-4 pb-2 pt-2">
            {kv('Session', currentSessionCode || 'Waiting for host', 'font-mono text-white')}
            {kv('Browser focus', !isMonitoring ? '—' : isFocused ? 'Focused' : 'In background', !isMonitoring ? '' : isFocused ? 'text-success' : 'text-danger')}
            {kv('Camera', webcamActive ? 'On' : 'Off', webcamActive ? 'text-success' : 'text-danger')}
          </div>
          <div className="px-4 py-3" style={{ background: 'rgba(229,165,10,0.08)', borderTop: '1px solid #334155', fontSize: 13, color: '#fcd34d' }}>
            <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
            Keep this tab open and in front during the session. Switching apps drops your score to 0%.
          </div>
        </div>

        {cameraError && <div className="p-3 rounded-3 mb-3" style={{ background: 'rgba(196,43,28,0.15)', color: '#fca5a5', fontSize: 13 }}>{cameraError}</div>}

        {!webcamActive && (
          <button type="button" onClick={enableCamera} className="btn btn-primary w-100 mb-3" style={{ minHeight: 48 }}>
            <i className="bi bi-camera-video me-2" aria-hidden="true" />Turn on camera tracking
          </button>
        )}

        <div className="text-center">
          <Link to="/employee-dashboard" style={{ color: '#94a3b8', fontSize: 14 }}><i className="bi bi-arrow-left me-1" aria-hidden="true" />Back to my dashboard</Link>
        </div>
      </div>
      <video ref={videoRef} autoPlay playsInline muted style={{ display: 'none' }}></video>
    </div>
  );
}
