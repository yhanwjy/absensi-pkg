import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Lock, ScanFace, ShieldCheck } from 'lucide-react';
import { type Employee, setAuthToken } from '@absensi/shared';
import { BrandMark } from './BrandMark';

interface PortalLoginViewProps {
  onSuccess: (user: Employee) => void;
  onSwitchToTerminal: () => void;
}

export function PortalLoginView({ onSuccess, onSwitchToTerminal }: PortalLoginViewProps) {
  const [identifier, setIdentifier] = useState('A001');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        setError(data.error || 'NIK atau PIN tidak sesuai.');
        return;
      }
      if (data.token) setAuthToken(data.token);
      localStorage.setItem('pkg_mobile_user', JSON.stringify(data.employee));
      onSuccess(data.employee as Employee);
    } catch {
      setError('Gagal terhubung ke server absensi.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F5F3EE] p-4">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl border border-[#E6E1D6] bg-white p-7 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandMark className="h-10 w-10" />
            <div>
              <div className="text-sm font-extrabold tracking-tight text-[#1F1629]">
                PKG HR Portal
              </div>
              <div className="text-[11px] font-medium text-[#78716C]">
                Akses Terpadu Super Admin &amp; HR
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#1F1629]/5 px-2.5 py-1 text-[10px] font-bold text-[#1F1629]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#E26D2A]" />
            Role Protected
          </span>
        </div>

        <h1 className="font-serif-display mt-6 text-2xl text-[#1F1629]">
          Masuk ke Portal Pengelola
        </h1>
        <p className="mt-1 text-xs text-[#78716C]">
          Gunakan ID Karyawan &amp; PIN yang memiliki role <b>Admin HR</b> atau <b>Super Admin</b> (default Super User: <code className="font-mono-num font-bold text-[#1F1629]">A001</code>).
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5 text-xs">
          <div>
            <label className="text-[11px] font-bold text-[#57534E]">ID / NIK</label>
            <input
              required
              autoFocus
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Contoh: A001"
              className="font-mono-num mt-1 w-full rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] px-3.5 py-2.5 text-sm font-semibold text-[#1C1917] outline-none focus:border-[#E26D2A] focus:bg-white"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-[#57534E]">PIN Pribadi</label>
            <div className="relative mt-1">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#A8A29E]" />
              <input
                required
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Masukkan PIN..."
                className="font-mono-num w-full rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] py-2.5 pr-4 pl-10 text-sm font-semibold text-[#1C1917] outline-none focus:border-[#E26D2A] focus:bg-white"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[11px] font-semibold text-rose-800">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1F1629] py-3 text-xs font-bold text-white transition hover:bg-[#312340] disabled:opacity-60"
          >
            {loading ? 'Memverifikasi...' : 'Masuk ke Portal HR'}
            <ArrowRight className="h-4 w-4 text-[#E26D2A]" />
          </button>
        </form>

        <div className="mt-5 flex items-center justify-between border-t border-[#EFECE4] pt-4 text-[11px]">
          <button
            type="button"
            onClick={onSwitchToTerminal}
            className="inline-flex items-center gap-1.5 font-bold text-[#57534E] hover:text-[#1F1629]"
          >
            <ScanFace className="h-4 w-4 text-[#E26D2A]" />
            Kembali ke Terminal Wajah
          </button>
          <a href="/mobile/" className="font-bold text-[#E26D2A] hover:underline">
            Buka Aplikasi Mobile →
          </a>
        </div>
      </motion.div>
    </div>
  );
}
