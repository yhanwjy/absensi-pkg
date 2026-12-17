import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Lock, ScanFace } from 'lucide-react';
import { type Employee, setAuthToken } from '@absensi/shared';
import { BrandMark } from './BrandMark';
import { FaceLoginModal } from './FaceLoginModal';

interface PortalLoginViewProps {
  onSuccess: (user: Employee) => void;
  onSwitchToTerminal: () => void;
}

export function PortalLoginView({ onSuccess, onSwitchToTerminal }: PortalLoginViewProps) {
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFaceModal, setShowFaceModal] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          pin: pin.trim(),
          requirePortalRole: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'ID atau PIN salah.');
        return;
      }
      if (data.token) setAuthToken(data.token);
      localStorage.setItem('pkg_mobile_user', JSON.stringify(data.employee));
      onSuccess(data.employee as Employee);
    } catch {
      setError('Server tidak terjangkau.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-50 p-4">
      <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-blue-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-sky-500/10 blur-3xl" />

      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        className="relative w-full max-w-sm rounded-3xl border border-slate-200/90 bg-white/95 p-7 shadow-xl backdrop-blur-md"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandMark className="h-10 w-10" />
            <div>
              <div className="text-sm font-extrabold tracking-tight text-slate-900">PKG Portal</div>
              <div className="text-[11px] font-medium text-slate-400">HR &amp; Absensi</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowFaceModal(true)}
            title="Login dengan Wajah (Vermuk)"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 transition hover:bg-blue-100"
          >
            <ScanFace className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 flex items-center gap-2">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Login</h1>
          <button
            type="button"
            onClick={() => setShowFaceModal(true)}
            title="Masuk pakai Wajah"
            className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-600 ring-1 ring-blue-200 transition hover:bg-blue-100"
          >
            <ScanFace className="h-3.5 w-3.5" />
            Vermuk
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3 text-xs">
          <input
            required
            autoFocus
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="ID / NIK (contoh: A001)"
            className="font-mono-num w-full rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10"
          />

          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              required
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="PIN"
              className="font-mono-num w-full rounded-2xl border border-slate-200 bg-slate-50/70 py-3 pr-4 pl-10 text-sm font-semibold text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10"
            />
          </div>

          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[11px] font-semibold text-rose-700"
            >
              {error}
            </motion.div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <motion.button
              whileTap={{ scale: 0.98 }}
              type="submit"
              disabled={loading}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3 text-xs font-bold text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-60"
            >
              <span>{loading ? 'Memeriksa...' : 'Login'}</span>
              <ArrowRight className="h-4 w-4" />
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => setShowFaceModal(true)}
              title="Login pakai Verifikasi Wajah"
              className="flex h-[42px] w-[46px] shrink-0 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 transition hover:bg-blue-100"
            >
              <ScanFace className="h-5 w-5" />
            </motion.button>
          </div>
        </form>

        <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-[11px] font-semibold">
          <button
            type="button"
            onClick={onSwitchToTerminal}
            className="text-slate-500 transition hover:text-blue-600"
          >
            Terminal Wajah
          </button>
          <a href="/mobile/" className="text-blue-600 transition hover:text-blue-700">
            Mobile →
          </a>
        </div>
      </motion.div>

      <AnimatePresence>
        {showFaceModal && (
          <FaceLoginModal
            requirePortalRole
            onSuccess={(user) => {
              setShowFaceModal(false);
              onSuccess(user);
            }}
            onClose={() => setShowFaceModal(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
