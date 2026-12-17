import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, KeyRound, ScanFace, User } from 'lucide-react';
import { type Employee, setAuthToken } from '@absensi/shared';
import { MobileFaceLoginModal } from '../components/MobileControls';

interface LoginViewProps {
  onLogin: (employee: Employee) => void;
}

export default function LoginView({ onLogin }: LoginViewProps) {
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFaceModal, setShowFaceModal] = useState(false);

  const submitLogin = async (idVal: string, pinVal: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: idVal, pin: pinVal }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'NIK atau PIN salah');
      } else {
        if (data.token) setAuthToken(data.token);
        onLogin(data.employee);
      }
    } catch {
      setError('Server tidak terjangkau');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex flex-1 flex-col justify-between overflow-y-auto bg-slate-50 px-6 pb-8 pt-10 no-scrollbar">
      <div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 40 40" fill="none" className="h-11 w-11 shrink-0">
              <rect width="40" height="40" rx="12" fill="#0F172A" />
              <path
                d="M12 28V12h7.2c3.2 0 5.3 1.7 5.3 4.6 0 2.9-2.1 4.6-5.3 4.6H15.5V28H12Z"
                fill="#F8FAFC"
              />
              <circle cx="26.5" cy="24.5" r="3.5" fill="#3B82F6" />
            </svg>
            <div>
              <div className="text-sm font-extrabold tracking-tight text-slate-900">PKG Mobile</div>
              <div className="text-[11px] font-medium text-slate-400">Absensi Karyawan</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowFaceModal(true)}
            title="Login pakai Wajah (Vermuk)"
            className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 ring-1 ring-blue-200 transition hover:bg-blue-100"
          >
            <ScanFace className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-9 flex items-center gap-2.5">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Login</h1>
          <button
            type="button"
            onClick={() => setShowFaceModal(true)}
            className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-600 ring-1 ring-blue-200 transition hover:bg-blue-100"
          >
            <ScanFace className="h-3.5 w-3.5" />
            Vermuk
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitLogin(identifier.trim(), pin.trim());
          }}
          className="mt-5 space-y-3"
        >
          <div className="relative">
            <User className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="NIK / ID"
              className="font-mono-num w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-10 pr-4 text-xs font-semibold text-slate-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
            />
          </div>

          <div className="relative">
            <KeyRound className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              required
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="PIN"
              className="font-mono-num w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-10 pr-4 text-xs font-semibold text-slate-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
            />
          </div>

          {error && (
            <div className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <motion.button
              whileTap={{ scale: 0.98 }}
              disabled={loading}
              type="submit"
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3.5 text-xs font-bold text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-60"
            >
              <span>{loading ? 'Memverifikasi...' : 'Login'}</span>
              <ArrowRight className="h-4 w-4" />
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => setShowFaceModal(true)}
              title="Masuk dengan Wajah"
              className="flex h-[46px] w-[48px] shrink-0 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 transition hover:bg-blue-100"
            >
              <ScanFace className="h-5 w-5" />
            </motion.button>
          </div>
        </form>
      </div>

      <p className="text-center text-[10px] font-medium text-slate-400">PKG • Partpresisi Kawan Gemilang</p>

      <AnimatePresence>
        {showFaceModal && (
          <MobileFaceLoginModal
            onSuccess={(emp) => {
              setShowFaceModal(false);
              onLogin(emp);
            }}
            onClose={() => setShowFaceModal(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
