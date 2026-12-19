import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Copy, ExternalLink, Monitor, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { type WorkLocation } from '@absensi/shared';
import { CustomCheckbox, CustomSelect } from './CustomControls';

interface TrustedTerminal {
  id: number;
  terminal_code: string;
  name: string;
  location_id: number | null;
  location_name: string | null;
  activation_code: string;
  is_paired: boolean;
  is_active: boolean;
  last_seen_at: string | null;
  activated_at: string | null;
}

export function TerminalsTab({
  locations,
  onToast,
}: {
  locations: WorkLocation[];
  onToast: (msg: string) => void;
}) {
  const [terminals, setTerminals] = useState<TrustedTerminal[]>([]);
  const [terminalPort, setTerminalPort] = useState(4001);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [locationId, setLocationId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/terminals');
      if (!res.ok) return;
      const d = await res.json();
      setTerminals(d.terminals || []);
      if (d.terminalPort) setTerminalPort(d.terminalPort);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = async () => {
    setSpinning(true);
    await Promise.all([load(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/terminals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          terminal_code: code.trim().toUpperCase(),
          name: name.trim(),
          location_id: locationId ? Number(locationId) : null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        onToast(d.error || 'Gagal menambah terminal');
      } else {
        setCode('');
        setName('');
        onToast(`Terminal ${d.terminal_code} dibuat • Kode: ${d.activation_code}`);
        void load();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (t: TrustedTerminal, next: boolean) => {
    const res = await fetch(`/api/terminals/${t.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: next }),
    });
    if (res.ok) {
      onToast(next ? `${t.terminal_code} diaktifkan` : `${t.terminal_code} dinonaktifkan`);
      void load();
    }
  };

  const handleRevoke = async (t: TrustedTerminal) => {
    const res = await fetch(`/api/terminals/${t.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke' }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      onToast(`Sesi ${t.terminal_code} dicabut • Kode baru: ${d.activation_code}`);
      void load();
    }
  };

  const handleDelete = async (t: TrustedTerminal) => {
    const res = await fetch(`/api/terminals/${t.id}`, { method: 'DELETE' });
    if (res.ok) {
      onToast(`${t.terminal_code} dihapus`);
      void load();
    }
  };

  const terminalUrl =
    typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname}:${terminalPort}`
      : `http://localhost:${terminalPort}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900 text-white">
            <Monitor className="h-5 w-5 text-blue-400" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Perangkat Terminal</h2>
            <p className="font-mono-num text-xs text-slate-500">
              Port Terpisah: <b className="text-blue-600">{terminalUrl}</b>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={terminalUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <ExternalLink className="h-3.5 w-3.5 text-blue-400" />
            Buka Port {terminalPort}
          </a>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-blue-600' : ''}`} />
            Refresh
          </motion.button>
        </div>
      </div>

      {/* Form Tambah Terminal */}
      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-2.5 rounded-3xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-12"
      >
        <input
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="Terminal ID (cth: TRM-LOBBY-01)"
          className="font-mono-num rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-bold uppercase outline-none focus:border-blue-500 focus:bg-white sm:col-span-3"
        />
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nama Terminal (cth: Lobby Utama)"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium outline-none focus:border-blue-500 focus:bg-white sm:col-span-4"
        />
        <div className="sm:col-span-3">
          <CustomSelect
            value={locationId}
            onChange={setLocationId}
            placeholder="Pilih Lokasi"
            className="w-full"
            options={[
              { value: '', label: 'Lokasi Default' },
              ...locations.map((l) => ({ value: String(l.id), label: l.name })),
            ]}
          />
        </div>
        <motion.button
          whileTap={{ scale: 0.97 }}
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-60 sm:col-span-2"
        >
          <Plus className="h-3.5 w-3.5" />
          Tambah
        </motion.button>
      </form>

      {/* Daftar Terminal */}
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Terminal ID</th>
                <th className="px-4 py-3">Lokasi</th>
                <th className="px-4 py-3">Kode Aktivasi</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Aktif</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {terminals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    Belum ada terminal terdaftar.
                  </td>
                </tr>
              ) : (
                terminals.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <div className="font-mono-num font-extrabold text-slate-900">{t.terminal_code}</div>
                      <div className="text-[11px] text-slate-500">{t.name}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{t.location_name || 'Default'}</td>
                    <td className="px-4 py-3">
                      <div className="inline-flex items-center gap-1.5">
                        <code className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono font-bold text-slate-800">
                          {t.activation_code}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(`${t.terminal_code} / ${t.activation_code}`);
                            onToast('ID & Kode disalin');
                          }}
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Salin"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          !t.is_active
                            ? 'bg-slate-100 text-slate-500'
                            : t.is_paired
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {!t.is_active ? 'Nonaktif' : t.is_paired ? 'Terhubung' : 'Belum Aktivasi'}
                      </span>
                      {t.last_seen_at && (
                        <div className="font-mono-num mt-0.5 text-[10px] text-slate-400">
                          {t.last_seen_at}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <CustomCheckbox
                        size="sm"
                        checked={t.is_active}
                        onChange={(next) => void handleToggleActive(t, next)}
                      />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleRevoke(t)}
                          title="Cabut sesi & buat kode baru"
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                        >
                          <RotateCcw className="h-3 w-3" /> Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(t)}
                          title="Hapus"
                          className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
