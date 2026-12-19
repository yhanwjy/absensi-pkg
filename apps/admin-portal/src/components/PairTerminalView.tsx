import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Loader2, Monitor, ShieldAlert, ShieldCheck } from 'lucide-react';
import { type Employee, type WorkLocation } from '@absensi/shared';
import { BrandMark } from './BrandMark';
import { CustomSelect } from './CustomControls';

interface TerminalItem {
  id: number;
  terminal_code: string;
  name: string;
  location_name: string | null;
  is_paired: boolean;
}

export function PairTerminalView({
  code,
  currentUser,
  onDone,
}: {
  code: string;
  currentUser: Employee;
  onDone: () => void;
}) {
  const isAuthorized = Boolean(
    currentUser.is_super_admin ||
      currentUser.nik === 'A001' ||
      currentUser.job_level === 'DIREKTUR_UTAMA' ||
      currentUser.job_level === 'DIREKTUR_OPS' ||
      currentUser.portal_permissions?.shifts_locations
  );

  const [terminals, setTerminals] = useState<TerminalItem[]>([]);
  const [locations, setLocations] = useState<WorkLocation[]>([]);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [selectedId, setSelectedId] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newLocId, setNewLocId] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [approvedInfo, setApprovedInfo] = useState<{ terminal_code: string; name: string } | null>(null);

  useEffect(() => {
    if (!isAuthorized) {
      setLoading(false);
      return;
    }
    let active = true;
    void Promise.all([
      fetch('/api/terminals').then((r) => (r.ok ? r.json() : { terminals: [] })),
      fetch('/api/locations').then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([tData, lData]) => {
        if (!active) return;
        const list = (tData?.terminals || []) as TerminalItem[];
        setTerminals(list);
        setLocations(Array.isArray(lData) ? lData : []);
        if (list.length > 0) {
          setSelectedId(String(list[0].id));
          setMode('existing');
        } else {
          setMode('new');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthorized]);

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const payload =
        mode === 'existing'
          ? { terminal_id: Number(selectedId) }
          : {
              terminal_code: newCode.trim().toUpperCase(),
              name: newName.trim(),
              location_id: newLocId ? Number(newLocId) : null,
            };
      const res = await fetch(`/api/kiosk/pair-session/${encodeURIComponent(code)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal mengaktifkan terminal.');
      } else {
        setApprovedInfo(data.terminal);
      }
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="w-full max-w-sm space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-center gap-3">
          <BrandMark className="h-9 w-9" />
          <div>
            <div className="text-sm font-extrabold text-slate-900">Aktivasi Terminal</div>
            <div className="font-mono-num text-[11px] text-slate-400">Kode QR: {code || '-'}</div>
          </div>
        </div>

        {!isAuthorized ? (
          <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center">
            <ShieldAlert className="mx-auto h-9 w-9 text-rose-600" />
            <div className="text-sm font-extrabold text-rose-800">Akses Ditolak</div>
            <p className="text-xs text-rose-700">
              Akun <b>{currentUser.name}</b> tidak memiliki izin Portal untuk mengaktifkan Terminal.
            </p>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white"
            >
              Kembali
            </button>
          </div>
        ) : approvedInfo ? (
          <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
            <div className="text-sm font-extrabold text-emerald-900">Terminal Aktif!</div>
            <p className="text-xs text-emerald-800">
              <b>{approvedInfo.terminal_code}</b> ({approvedInfo.name}) otomatis terbuka di layar Terminal.
            </p>
            <button
              type="button"
              onClick={onDone}
              className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white"
            >
              Buka Portal HR
            </button>
          </div>
        ) : loading ? (
          <div className="flex items-center justify-center py-8 text-xs text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
            Memuat daftar terminal...
          </div>
        ) : (
          <form onSubmit={handleApprove} className="space-y-3 text-xs">
            <div className="flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-[11px] font-semibold text-blue-800">
              <ShieldCheck className="h-4 w-4 shrink-0 text-blue-600" />
              Login sebagai {currentUser.name} ({currentUser.nik})
            </div>

            {terminals.length > 0 && (
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setMode('existing')}
                  className={`rounded-lg py-1.5 transition ${
                    mode === 'existing' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  Pilih Terdaftar
                </button>
                <button
                  type="button"
                  onClick={() => setMode('new')}
                  className={`rounded-lg py-1.5 transition ${
                    mode === 'new' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  Buat Baru
                </button>
              </div>
            )}

            {mode === 'existing' && terminals.length > 0 ? (
              <CustomSelect
                value={selectedId}
                onChange={setSelectedId}
                className="w-full"
                placeholder="Pilih Terminal..."
                options={terminals.map((t) => ({
                  value: String(t.id),
                  label: `${t.terminal_code} — ${t.name}`,
                }))}
              />
            ) : (
              <div className="space-y-2">
                <input
                  required
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                  placeholder="Terminal ID (cth: TRM-LOBBY-01)"
                  className="font-mono-num w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-bold uppercase outline-none focus:border-blue-500 focus:bg-white"
                />
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nama Terminal (cth: Lobby Utama)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-medium outline-none focus:border-blue-500 focus:bg-white"
                />
                <CustomSelect
                  value={newLocId}
                  onChange={setNewLocId}
                  className="w-full"
                  placeholder="Lokasi Default"
                  options={[
                    { value: '', label: 'Lokasi Default' },
                    ...locations.map((l) => ({ value: String(l.id), label: l.name })),
                  ]}
                />
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
                {error}
              </div>
            )}

            <motion.button
              whileTap={{ scale: 0.97 }}
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3 text-xs font-bold text-white shadow-md hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Monitor className="h-4 w-4" />
              )}
              Setujui &amp; Aktifkan Terminal
            </motion.button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
