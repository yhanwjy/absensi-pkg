import { useEffect, useState } from 'react';
import { useRealtimeEvents } from '@absensi/shared';
import TerminalPage from './pages/TerminalPage';
import PortalPage from './pages/PortalPage';

export type AppMode = 'portal' | 'terminal';

export default function App() {
  const [initialPortalTab] = useState<'overview' | 'testing'>(() =>
    window.location.hash === '#/testing' ? 'testing' : 'overview'
  );
  const [mode, setMode] = useState<AppMode>(() => {
    return window.location.hash === '#/terminal' ? 'terminal' : 'portal';
  });

  const { connected } = useRealtimeEvents('');

  useEffect(() => {
    if (mode === 'terminal') {
      window.location.hash = '#/terminal';
    } else if (window.location.hash !== '#/testing') {
      window.location.hash = '#/portal';
    }
  }, [mode]);

  if (mode === 'terminal') {
    return (
      <TerminalPage
        sseConnected={connected}
        onSwitchToPortal={() => setMode('portal')}
      />
    );
  }

  return (
    <PortalPage
      sseConnected={connected}
      onSwitchToTerminal={() => setMode('terminal')}
      initialTab={initialPortalTab}
    />
  );
}
