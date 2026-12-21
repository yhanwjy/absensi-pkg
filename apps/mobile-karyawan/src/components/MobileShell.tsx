import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Maximize2, Minimize2, Wifi, WifiOff } from 'lucide-react';

interface MobileShellProps {
  children: ReactNode;
  sseConnected: boolean;
}

export default function MobileShell({ children, sseConnected }: MobileShellProps) {
  const [fullScreenDesktop, setFullScreenDesktop] = useState(false);

  const nowTime = new Date().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return (
    <div className="relative flex min-h-[100dvh] w-full items-center justify-center bg-[#F1F5F9] sm:p-4">
      {/* Desktop Preview Bar */}
      <div className="fixed right-5 top-4 z-50 hidden items-center gap-2 sm:flex">
        <button
          onClick={() => setFullScreenDesktop((f) => !f)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] shadow-2xs hover:bg-[#F8FAFC]"
        >
          {fullScreenDesktop ? (
            <>
              <Minimize2 className="h-3.5 w-3.5" />
              Bingkai HP
            </>
          ) : (
            <>
              <Maximize2 className="h-3.5 w-3.5" />
              Perbesar
            </>
          )}
        </button>
        <a
          href="http://localhost:5173"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-[#1E293B]"
        >
          Portal & Terminal
          <ArrowUpRight className="h-3.5 w-3.5 text-[#2563EB]" />
        </a>
      </div>

      {/* Mobile Device Frame */}
      <div
        className={`relative flex flex-col overflow-hidden bg-[#F8FAFC] text-[#0F172A] transition-all duration-300 ${
          fullScreenDesktop
            ? 'h-[100dvh] w-full max-w-md sm:h-[92dvh] sm:rounded-[32px] sm:border sm:border-slate-200 sm:shadow-2xl'
            : 'h-[100dvh] w-full sm:h-[820px] sm:max-h-[92dvh] sm:w-[392px] sm:rounded-[44px] sm:border-[8px] sm:border-[#0F172A] sm:shadow-[0_28px_70px_rgba(15,23,42,0.22)]'
        }`}
      >
        {/* Top Phone Bar */}
        <div className="relative z-30 flex shrink-0 items-center justify-between bg-[#F8FAFC] px-6 pb-2 pt-3">
          <span className="font-mono-num text-xs font-bold text-[#0F172A]">{nowTime}</span>
          <div className="hidden h-5 w-24 rounded-full bg-[#0F172A] sm:block" />
          <div className="flex items-center gap-1.5">
            {sseConnected ? (
              <Wifi className="h-3.5 w-3.5 text-emerald-700" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-amber-600" />
            )}
          </div>
        </div>

        <div className="relative flex flex-1 flex-col overflow-hidden">{children}</div>
      </div>
    </div>
  );
}
