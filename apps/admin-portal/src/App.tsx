import { useEffect, useState } from 'react';
import {
  type Employee,
  type PortalRoleMode,
  getAuthToken,
  getPortalRoleMode,
  onApiUnauthorized,
  setAuthToken,
  setPortalRoleMode,
  useRealtimeEvents,
} from '@absensi/shared';
import TerminalPage from './pages/TerminalPage';
import PortalPage from './pages/PortalPage';
import { PortalLoginView } from './components/PortalLoginView';
import { PairTerminalView } from './components/PairTerminalView';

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
  const [pairCode, setPairCode] = useState<string | null>(() => {
    const h = window.location.hash || '';
    if (h.startsWith('#/pair-terminal')) {
      const qs = h.includes('?') ? h.slice(h.indexOf('?') + 1) : '';
      return new URLSearchParams(qs).get('code') || '';
    }
    return null;
  });
  const [terminalOnly] = useState(
    () => Boolean((window as unknown as { __TERMINAL_ONLY__?: boolean }).__TERMINAL_ONLY__)
  );
  const [kioskLocked] = useState(
    () =>
      Boolean((window as unknown as { __TERMINAL_ONLY__?: boolean }).__TERMINAL_ONLY__) ||
      window.location.search.includes('kiosk=1')
  );
  const [mode, setMode] = useState<AppMode>(() => {
    if ((window as unknown as { __TERMINAL_ONLY__?: boolean }).__TERMINAL_ONLY__) return 'terminal';
    return window.location.hash === '#/terminal' ? 'terminal' : 'portal';
  });

  const [activePortalRole, setActivePortalRole] = useState<PortalRoleMode>(() => getPortalRoleMode());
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

  const refreshCurrentUser = () => {
    const token = getAuthToken();
    if (!token) return Promise.resolve();
    return fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const emp = data?.employee as Employee | undefined;
        if (emp && isPortalEligible(emp)) {
          setPortalUser(emp);
          localStorage.setItem('pkg_mobile_user', JSON.stringify(emp));
          if (!emp.employee_can_access_portal && getPortalRoleMode() === 'EMPLOYEE') {
            setPortalRoleMode('SUPER_USER');
            setActivePortalRole('SUPER_USER');
          }
        } else {
          setPortalUser(null);
        }
      })
      .catch(() => {
        // ignore transient errors during SSE revalidation
      });
  };

  const { connected } = useRealtimeEvents('', (type) => {
    if (type === 'employee_updated' && getAuthToken()) {
      void refreshCurrentUser();
    }
  });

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
          if (!emp.employee_can_access_portal && getPortalRoleMode() === 'EMPLOYEE') {
            setPortalRoleMode('SUPER_USER');
            setActivePortalRole('SUPER_USER');
          }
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
    if (pairCode !== null) return;
    if (mode === 'terminal') {
      window.location.hash = '#/terminal';
    } else if (window.location.hash !== '#/testing') {
      window.location.hash = '#/portal';
    }
  }, [mode, pairCode]);

  const handlePortalLogout = () => {
    setAuthToken(null);
    setPortalRoleMode(null);
    localStorage.removeItem('pkg_mobile_user');
    setPortalUser(null);
    setActivePortalRole('SUPER_USER');
  };

  const handleSwitchPortalRole = (nextRole: PortalRoleMode) => {
    setPortalRoleMode(nextRole);
    setActivePortalRole(nextRole);
    void fetch('/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: nextRole }),
    }).catch(() => {});
  };

  if (terminalOnly || mode === 'terminal') {
    return (
      <TerminalPage
        sseConnected={connected}
        kioskLocked={terminalOnly || kioskLocked}
        onSwitchToPortal={() => !terminalOnly && setMode('portal')}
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
        onSuccess={(u, roleMode) => {
          setActivePortalRole(roleMode);
          setPortalUser(u);
        }}
        onSwitchToTerminal={() => setMode('terminal')}
      />
    );
  }

  if (pairCode !== null) {
    return (
      <PairTerminalView
        code={pairCode}
        currentUser={portalUser}
        onDone={() => {
          setPairCode(null);
          window.location.hash = '#/portal';
        }}
      />
    );
  }

  return (
    <PortalPage
      sseConnected={connected}
      onSwitchToTerminal={() => setMode('terminal')}
      initialTab={initialPortalTab}
      currentUser={portalUser}
      activePortalRole={activePortalRole}
      onSwitchPortalRole={handleSwitchPortalRole}
      onLogout={handlePortalLogout}
    />
  );
}
