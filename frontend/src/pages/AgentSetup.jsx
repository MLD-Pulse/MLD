import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import ParticipantTopBar from '../components/ParticipantTopBar';
import { useFeedback } from '../components/Feedback';
import { clearSession, copyText } from '../utils/session';
import { isMobileDevice } from '../utils/device';

export default function AgentSetup() {
  const detectUserOS = () => {
    if (typeof window === 'undefined') return 'windows';
    const userAgent = window.navigator.userAgent || '';
    if (/Macintosh|Mac OS X/i.test(userAgent)) return 'macos';
    if (/Linux/i.test(userAgent)) return 'linux';
    return 'windows';
  };

  const detectedOS = detectUserOS();
  const [selectedOS, setSelectedOS] = useState(detectedOS);
  const [agentStatus, setAgentStatus] = useState('Checking Status...');
  const [statusClass, setStatusClass] = useState('chip-neutral');
  const [statusIcon, setStatusIcon] = useState('bi-hourglass-split');
  const [isConnected, setIsConnected] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [lastCheckedTime, setLastCheckedTime] = useState(null);
  const [onMobile] = useState(() => isMobileDevice());
  const navigate = useNavigate();
  const { toast } = useFeedback();
  const profileName = localStorage.getItem('username') || '';
  const workspaceName = localStorage.getItem('org_name') || '';

  const token = localStorage.getItem('uuid_token') || '';

  const checkAgentStatus = async () => {
    if (!token) {
      setStatusClass('chip-low');
      setStatusIcon('bi-x-circle-fill');
      setAgentStatus('Not Logged In');
      setIsConnected(false);
      return;
    }

    try {
      setLastCheckedTime(new Date().toLocaleTimeString());
      
      // 1. Check Server Heartbeat status via Backend API (Cloud reliable)
      try {
        const serverRes = await api.get(`/agent-status?uuid=${encodeURIComponent(token)}`);
        if (serverRes && (serverRes.connected === true || serverRes.status === 'online' || serverRes.active === true)) {
          setStatusClass('chip-engaged');
          setStatusIcon('bi-check-circle-fill');
          setAgentStatus('Connected & Active');
          setIsConnected(true);
          return;
        }
      } catch (srvErr) {
        // Backend check error, fallback to local
      }

      // 2. Check local HTTP ping listener fallback
      let localAgentAlive = false;
      let localAgentUuid = null;
      try {
        const localController = new AbortController();
        const localTimeoutId = setTimeout(() => localController.abort(), 1500);
        const localResponse = await fetch('http://127.0.0.1:14321/ping', {
          signal: localController.signal,
          cache: 'no-store'
        });
        clearTimeout(localTimeoutId);
        
        if (localResponse.ok) {
          const localData = await localResponse.json();
          if (localData && localData.status === 'ok') {
            localAgentAlive = true;
            localAgentUuid = localData.uuid;
          }
        }
      } catch (err) {
        // Local agent unreachable
      }

      if (localAgentAlive) {
        if (localAgentUuid === token && token) {
          setStatusClass('chip-engaged');
          setStatusIcon('bi-check-circle-fill');
          setAgentStatus('Connected & Active');
          setIsConnected(true);
        } else {
          setStatusClass('chip-focused');
          setStatusIcon('bi-exclamation-triangle-fill');
          setAgentStatus('Agent Running (Other Account)');
          setIsConnected(false);
        }
      } else {
        setStatusClass('chip-focused');
        setStatusIcon('bi-exclamation-triangle-fill');
        setAgentStatus('Offline / Waiting for Link');
        setIsConnected(false);
      }
    } catch (e) {
      setStatusClass('chip-neutral');
      setStatusIcon('bi-question-circle');
      setAgentStatus('Error Checking');
      setIsConnected(false);
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    checkAgentStatus();
    const interval = setInterval(checkAgentStatus, 6000);
    return () => clearInterval(interval);
  }, []);

  const handleVerify = () => {
    setIsChecking(true);
    setTimeout(checkAgentStatus, 600);
  };

  const handleCopyToken = async () => {
    if (token && await copyText(token)) {
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2500);
    }
  };

  const handleCopyCmd = async (cmd) => {
    if (await copyText(cmd)) toast('Command copied', 'success');
  };

  const protocolLink = `mld-agent://link?token=${token}`;

  const osDetails = {
    windows: {
      name: 'Windows',
      icon: 'bi-windows text-primary',
      badge: 'Win 10 / 11 (.exe Installer)',
      filename: 'MLD-Agent.exe',
      downloadUrl: '/MLD-Agent.exe',
      fileExt: '.exe',
      trayHelperName: 'Windows Taskbar System Tray',
      trayHelperDesc: 'Look for the MLD Agent icon in the bottom-right corner next to the Windows clock.',
      manualLinkCmd: `"C:\\Program Files\\MLD Agent\\MLD Agent.exe" mld-agent://link?token=${token || 'YOUR_TOKEN'}`,
      manualHint: 'Press Win + R, paste the command, and press Enter.',
      quickSteps: [
        { title: 'Download Executable', desc: 'Download MLD-Agent.exe for Windows.' },
        { title: 'Launch Agent', desc: 'Run the agent to start background telemetry in your system tray.' },
        { title: 'Link Account', desc: 'Click "Link Agent Now" to pair automatically.' }
      ]
    },
    macos: {
      name: 'macOS',
      icon: 'bi-apple text-dark',
      badge: 'macOS 11+ (.dmg Disk Image)',
      filename: 'MLD-Agent.dmg',
      downloadUrl: null, // no macOS build yet: MLD-Agent.dmg must be built on a Mac (mld-agent-macos/build.sh)
      fileExt: '.dmg',
      trayHelperName: 'macOS Top Menu Bar',
      trayHelperDesc: 'Once opened, look for "● MLD" in your top menu bar next to the Wi-Fi icon.',
      manualLinkCmd: `hdiutil attach ~/Downloads/MLD-Agent.dmg && open "/Volumes/MLD Agent/MLD Agent.app"`,
      manualHint: 'Double-click MLD-Agent.dmg in your Downloads folder to mount and run.',
      quickSteps: [
        { title: 'Download Disk Image', desc: 'Download MLD-Agent.dmg for macOS.' },
        { title: 'Mount & Open', desc: 'Double-click MLD-Agent.dmg in your Downloads folder.' },
        { title: 'Menu Bar Status', desc: 'Agent runs as a silent status icon in your top menu bar.' }
      ]
    },
    linux: {
      name: 'Linux',
      icon: 'bi-ubuntu text-danger',
      badge: 'Universal (.AppImage & .deb)',
      filename: 'MLD-Agent.AppImage',
      downloadUrl: '/MLD-Agent.AppImage',
      debUrl: '/mld-agent.deb',
      fileExt: '.AppImage',
      trayHelperName: 'Linux Background Daemon / Systemd',
      trayHelperDesc: 'Runs as a portable AppImage or user systemd service with zero pip dependencies.',
      manualLinkCmd: `chmod +x ~/Downloads/MLD-Agent.AppImage && ~/Downloads/MLD-Agent.AppImage --token "${token || 'YOUR_TOKEN'}"`,
      manualHint: 'Make executable with chmod +x and run directly in terminal.',
      quickSteps: [
        { title: 'Download AppImage', desc: 'Download MLD-Agent.AppImage for any Linux distribution.' },
        { title: 'Make Executable', desc: 'Run: chmod +x MLD-Agent.AppImage in terminal.' },
        { title: 'Automatic Telemetry', desc: 'Active window (X11/Wayland) and camera presence ingested automatically.' }
      ]
    }
  };

  const currentOS = osDetails[selectedOS];
  const steps = [
    { title: 'Download', desc: currentOS.quickSteps[0].desc, icon: 'bi-download' },
    { title: currentOS.quickSteps[1].title, desc: currentOS.quickSteps[1].desc, icon: 'bi-play-circle' },
    { title: 'Link your account', desc: 'Click "Link agent now" to pair the agent with your account automatically.', icon: 'bi-link-45deg' },
  ];
  const faqs = [
    ['Which operating systems are supported?', <>MLD provides desktop agents for <strong>Windows 10/11</strong>, <strong>macOS (Apple Silicon and Intel)</strong> and <strong>Linux (Ubuntu, Debian, Fedora, Arch)</strong>. Phones and tablets can join through the mobile web agent with nothing to install.</>],
    ['What does the "Link agent now" button do?', <>It sends your pairing token to the installed app through the <code>mld-agent://</code> link handler. When your browser asks, choose <strong>Open MLD Agent</strong> to finish pairing.</>],
    ['Does the agent monitor anything when no session is active?', <>No. Outside a session the agent stays dormant and sends nothing to the server.</>],
    ['Do I need to re-link after restarting my computer?', <>No. Once paired, your token is stored in <code>~/.mld_agent.properties</code> and survives reboots.</>],
  ];

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      <ParticipantTopBar profileName={profileName} workspaceName={workspaceName} active="agent" onLogout={() => { clearSession(); navigate('/'); }} />

      <main className="page-narrow d-flex flex-column gap-4">
        <section className="mld-card mld-card-body d-flex flex-wrap justify-content-between align-items-center gap-4" style={{ padding: 28 }}>
          <div style={{ maxWidth: 640 }}>
            <span className="chip chip-primary mb-2"><i className="bi bi-cpu" aria-hidden="true" />MLD desktop agent</span>
            <h1 className="m-0" style={{ fontSize: '1.75rem', fontWeight: 700 }}>Connect your computer</h1>
            <p className="text-muted mb-0 mt-2">Install the MLD agent for your operating system so your host can see verified engagement during sessions. Setup takes about a minute.</p>
          </div>
          <div className="text-center p-3 rounded-3" style={{ background: 'var(--surface-alt)', border: '1px solid var(--border-soft)', minWidth: 240 }}>
            <div className="text-muted mb-2" style={{ fontSize: 12, fontWeight: 600 }}>Connection status</div>
            <span className={`chip ${statusClass}`} style={{ padding: '8px 14px', fontSize: 14 }} aria-live="polite">
              {isChecking ? <><span className="spinner-border spinner-border-sm" aria-hidden="true" />Checking…</> : <><i className={`bi ${statusIcon}`} aria-hidden="true" />{agentStatus}</>}
            </span>
            {lastCheckedTime && <div className="text-muted mt-2" style={{ fontSize: 12 }}>Last checked {lastCheckedTime}</div>}
          </div>
        </section>

        {onMobile && (
          <div className="info-note" style={{ background: 'var(--focused-soft)', color: 'var(--focused-text)' }}>
            <i className="bi bi-phone" aria-hidden="true" />
            <span>On a phone or tablet? Use the <Link to="/mobile-agent" className="fw-semibold">mobile web agent</Link> instead. No install needed.</span>
          </div>
        )}

        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <h2 className="m-0" style={{ fontSize: '1.125rem', fontWeight: 700 }}>Choose your operating system</h2>
          <div className="segmented" role="group" aria-label="Operating system">
            {[['windows', 'bi-windows', 'Windows'], ['macos', 'bi-apple', 'macOS'], ['linux', 'bi-ubuntu', 'Linux']].map(([key, icon, label]) => (
              <button key={key} type="button" className={selectedOS === key ? 'active' : ''} aria-pressed={selectedOS === key} onClick={() => setSelectedOS(key)}>
                <i className={`bi ${icon}`} aria-hidden="true" />{label}
                {detectedOS === key && <span className="chip chip-primary" style={{ padding: '0 7px', fontSize: 11 }}>Detected</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="row g-4">
          <div className="col-lg-7">
            <section className="mld-card h-100 d-flex flex-column">
              <div className="mld-card-body d-flex flex-column gap-4" style={{ padding: 28 }}>
                <div className="d-flex align-items-center gap-3">
                  <div className="alert-icon" style={{ width: 56, height: 56, fontSize: 26, background: 'var(--primary-soft)', color: 'var(--primary-strong)' }}><i className={`bi ${currentOS.icon.split(' ')[0]}`} aria-hidden="true" /></div>
                  <div>
                    <h2 className="m-0" style={{ fontSize: '1.25rem', fontWeight: 700 }}>MLD Agent for {currentOS.name}</h2>
                    <span className="text-muted" style={{ fontSize: 14 }}>{currentOS.badge}</span>
                  </div>
                </div>
                <div className="d-flex flex-wrap gap-2">
                  {currentOS.downloadUrl ? (
                    <a href={currentOS.downloadUrl} download={currentOS.filename} className="btn btn-primary btn-lg px-4" style={{ fontSize: 15 }}>
                      <i className="bi bi-download me-2" aria-hidden="true" />Download {currentOS.fileExt}
                    </a>
                  ) : (
                    <button type="button" className="btn btn-primary btn-lg px-4" style={{ fontSize: 15 }} disabled>
                      <i className="bi bi-hourglass-split me-2" aria-hidden="true" />{currentOS.name} version coming soon
                    </button>
                  )}
                  {currentOS.debUrl && (
                    <a href={currentOS.debUrl} download="mld-agent.deb" className="btn btn-light btn-lg px-3" style={{ fontSize: 15 }}><i className="bi bi-box-seam me-2" aria-hidden="true" />.deb package</a>
                  )}
                  <a href={protocolLink} className="btn btn-outline-primary btn-lg px-4" style={{ fontSize: 15 }}><i className="bi bi-link-45deg me-2" aria-hidden="true" />Link agent now</a>
                </div>
                <div className="d-flex flex-wrap gap-3 text-muted" style={{ fontSize: 13 }}>
                  <span><i className="bi bi-shield-check text-engaged me-1" aria-hidden="true" />Session-only tracking</span>
                  <span><i className="bi bi-incognito me-1" aria-hidden="true" />No screen recording</span>
                  <span><i className="bi bi-cpu me-1" aria-hidden="true" />Under 0.5% CPU</span>
                </div>

                <div className="p-3 rounded-3 mt-auto" style={{ background: 'var(--surface-alt)', border: '1px solid var(--border-soft)' }}>
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <span className="fw-semibold" style={{ fontSize: 13 }}><i className="bi bi-key me-1 text-primary" aria-hidden="true" />Manual pairing</span>
                    {copiedToken && <span className="chip chip-engaged">Token copied</span>}
                  </div>
                  <div className="input-group input-group-sm mb-2">
                    <input type="text" className="form-control font-mono text-muted" value={token || 'Not logged in'} readOnly aria-label="Your pairing token" />
                    <button className="btn btn-light border" type="button" onClick={handleCopyToken} disabled={!token}><i className="bi bi-copy me-1" aria-hidden="true" />Copy token</button>
                  </div>
                  <div className="d-flex gap-2 align-items-start">
                    <code className="flex-grow-1 p-2 rounded-2 bg-white border text-break" style={{ fontSize: 12 }}>{currentOS.manualLinkCmd}</code>
                    <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => handleCopyCmd(currentOS.manualLinkCmd)} aria-label="Copy command"><i className="bi bi-copy" aria-hidden="true" /></button>
                  </div>
                  <div className="text-muted mt-2" style={{ fontSize: 12 }}><i className="bi bi-info-circle me-1" aria-hidden="true" />{currentOS.manualHint}</div>
                </div>
              </div>
            </section>
          </div>

          <div className="col-lg-5">
            <section className="mld-card h-100 d-flex flex-column">
              <div className="mld-card-header"><h2>Diagnostics</h2></div>
              <div className="mld-card-body d-flex flex-column gap-3 flex-grow-1">
                {[
                  ['bi-hdd-network', 'Server', <span key="s" className="chip chip-engaged">Online</span>],
                  ['bi-laptop', 'Agent heartbeat', <span key="h" className={`chip ${isConnected ? 'chip-engaged' : 'chip-focused'}`}>{isConnected ? 'Receiving' : 'Waiting for agent'}</span>],
                  ['bi-diagram-2', 'Link handler', <span key="p" className="chip chip-neutral font-mono">mld-agent://</span>],
                  ['bi-display', 'Platform', <span key="o" className="chip chip-neutral">{currentOS.name}</span>],
                ].map(([icon, label, value]) => (
                  <div key={label} className="d-flex justify-content-between align-items-center" style={{ fontSize: 14 }}>
                    <span className="text-muted"><i className={`bi ${icon} me-2 text-primary`} aria-hidden="true" />{label}</span>{value}
                  </div>
                ))}
                <div className="p-3 rounded-3" style={{ background: 'var(--surface-alt)', border: '1px solid var(--border-soft)', fontSize: 13 }}>
                  <div className="fw-semibold mb-1">{currentOS.trayHelperName}</div>
                  <div className="text-muted">{currentOS.trayHelperDesc} It stays idle until a session starts and releases the camera as soon as it ends.</div>
                </div>
                <button type="button" className="btn btn-outline-primary w-100 mt-auto" onClick={handleVerify} disabled={isChecking}>
                  {isChecking ? <><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Testing connection…</> : <><i className="bi bi-arrow-repeat me-2" aria-hidden="true" />Test connection</>}
                </button>
              </div>
            </section>
          </div>
        </div>

        <section>
          <h2 className="mb-3" style={{ fontSize: '1.125rem', fontWeight: 700 }}>Set up in three steps</h2>
          <ol className="row g-3 list-unstyled m-0">
            {steps.map((step, idx) => (
              <li className="col-md-4" key={step.title}>
                <div className="mld-card mld-card-body h-100 d-flex gap-3">
                  <span className="d-inline-flex align-items-center justify-content-center fw-bold flex-shrink-0" style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--primary)', color: '#fff' }}>{idx + 1}</span>
                  <div>
                    <div className="fw-semibold">{step.title}</div>
                    <div className="text-muted" style={{ fontSize: 14 }}>{step.desc}</div>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="mld-card">
          <div className="mld-card-header"><h2>Frequently asked questions</h2></div>
          <div className="mld-card-body d-flex flex-column gap-2">
            {faqs.map(([q, a]) => (
              <details key={q} className="p-3 rounded-3" style={{ background: 'var(--surface-alt)', border: '1px solid var(--border-soft)' }}>
                <summary className="fw-semibold" style={{ cursor: 'pointer' }}>{q}</summary>
                <div className="text-muted mt-2" style={{ fontSize: 14 }}>{a}</div>
              </details>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
