import { useEffect, useState } from 'react';
import {
  type Employee,
  getAuthToken,
  onApiUnauthorized,
  setAuthToken,
  useRealtimeEvents,
} from '@absensi/shared';
import TerminalPage from './pages/TerminalPage';
import PortalPage from './pages/PortalPage';
import { PortalLoginView } from './components/PortalLoginView';

export type AppMode = 'portal' | 'terminal';

function isPortalEligible(u: Employee | null): u is Employee {
  return Boolean(
    u &&
      (u.is_super_admin ||
        u.nik === 'A001' ||
        u.job_level === 'DIREKTUR_UTAMA' ||
        u.job_level === 'DIREKTUR_OPS' ||
        u.can_access_portal ||
        u.system_role === 'HR_ADMIN')
  );
}

export default function App() {
  const [initialPortalTab] = useState<'overview' | 'testing'>(() =>
    window.location.hash === '#/testing' ? 'testing' : 'overview'
  );
  const [kioskLocked] = useState(() => window.location.search.includes('kiosk=1'));
  const [mode, setMode] = useState<AppMode>(() => {
    return window.location.hash === '#/terminal' ? 'terminal' : 'portal';
  });

  const [portalUser, setPortalUser] = useState<Employee | null>(() => {
    try {
      const token = getAuthToken();
      const saved = localStorage.getItem('pkg_mobile_user');
      if (!token || !saved) return null;
      const parsed = JSON.parse(saved) as Employee;
      return isPortalEligible(parsed) ? parsed : null;
    } catch {
      return null;
    }
  });
  const [verifyingSession, setVerifyingSession] = useState<boolean>(() => Boolean(getAuthToken()));

  const { connected } = useRealtimeEvents('');

  useEffect(() => {
    const unsub = onApiUnauthorized(() => {
      setPortalUser(null);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setVerifyingSession(false);
      return;
    }
    let cancelled = false;
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const emp = data?.employee as Employee | undefined;
        if (emp && isPortalEligible(emp)) {
          setPortalUser(emp);
          localStorage.setItem('pkg_mobile_user', JSON.stringify(emp));
        } else {
          setPortalUser(null);
        }
      })
      .catch(() => {
        if (!cancelled) setPortalUser(null);
      })
      .finally(() => {
        if (!cancelled) setVerifyingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (mode === 'terminal') {
      window.location.hash = '#/terminal';
    } else if (window.location.hash !== '#/testing') {
      window.location.hash = '#/portal';
    }
  }, [mode]);

  const handlePortalLogout = () => {
    setAuthToken(null);
    localStorage.removeItem('pkg_mobile_user');
    setPortalUser(null);
  };

  if (mode === 'terminal') {
    return (
      <TerminalPage
        sseConnected={connected}
        kioskLocked={kioskLocked}
        onSwitchToPortal={() => setMode('portal')}
      />
    );
  }

  if (verifyingSession && !portalUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-xs font-semibold text-[#78716C]">
        Memverifikasi sesi Portal HR...
      </div>
    );
  }

  if (!portalUser) {
    return (
      <PortalLoginView
        onSuccess={(u) => setPortalUser(u)}
        onSwitchToTerminal={() => setMode('terminal')}
      />
    );
  }

  return (
    <PortalPage
      sseConnected={connected}
      onSwitchToTerminal={() => setMode('terminal')}
      initialTab={initialPortalTab}
      currentUser={portalUser}
      onLogout={handlePortalLogout}
    />
  );
}
