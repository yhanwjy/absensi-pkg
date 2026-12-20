import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import jsQR from 'jsqr';
import {
  Camera,
  CheckCircle2,
  Loader2,
  Monitor,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { type WorkLocation } from '@absensi/shared';
import { CustomCheckbox, CustomSelect } from './CustomControls';

interface TrustedTerminal {
  id: number;
  terminal_code: string;
  name: string;
  location_id: number | null;
  location_name: string | null;
  is_paired: boolean;
  is_active: boolean;
  last_seen_at: string | null;
}

function extractPairCode(raw: string): string {
  const txt = String(raw || '').trim();
  const m = txt.match(/[?&]code=([A-Za-z0-9]+)/i);
  if (m && m[1]) return m[1].toUpperCase();
  return txt.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function TerminalsTab({
  locations,
  onToast,
}: {
  locations: WorkLocation[];
  onToast: (msg: string) => void;
}) {
  const [terminals, setTerminals] = useState<TrustedTerminal[]>([]);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);

  // Add Terminal Form
  const [showAddForm, setShowAddForm] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [locationId, setLocationId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  // Pairing via QR or Code from HP/Portal
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairTargetId, setPairTargetId] = useState('');
  const [pairBusy, setPairBusy] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanError, setScanError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/terminals');
      if (!res.ok) return;
      const d = await res.json();
      const list = (d.terminals || []) as TrustedTerminal[];
      setTerminals(list);
      setPairTargetId((cur) => cur || (list[0] ? String(list[0].id) : ''));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stopScanner = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!scannerOpen) {
      stopScanner();
      return;
    }
    let active = true;
    let rafId = 0;
    setScanError('');

    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const scanTick = () => {
          if (!active) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const qr = jsQR(imgData.data, imgData.width, imgData.height);
              if (qr?.data) {
                const parsed = extractPairCode(qr.data);
                if (parsed.length >= 6) {
                  setPairCodeInput(parsed);
                  setScannerOpen(false);
                  onToast(`QR terbaca: ${parsed}`);
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(scanTick);
        };
        rafId = requestAnimationFrame(scanTick);
      } catch {
        if (active) setScanError('Kamera tidak tersedia / izin ditolak.');
      }
    })();

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      stopScanner();
    };
  }, [scannerOpen, onToast]);

  const handleRefresh = async () => {
    setSpinning(true);
    await Promise.all([load(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const handleApprovePairing = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = extractPairCode(pairCodeInput);
    if (!cleanCode) {
      onToast('Masukkan kode dari layar Terminal');
      return;
    }
    if (!pairTargetId) {
      onToast('Tambah & pilih Terminal dulu');
      return;
    }
    setPairBusy(true);
    try {
      const res = await fetch(`/api/kiosk/pair-session/${encodeURIComponent(cleanCode)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminal_id: Number(pairTargetId) }),
      });
      const d = await res.json();
      if (!res.ok) {
        onToast(d.error || 'Gagal menghubungkan terminal');
      } else {
        setPairCodeInput('');
        onToast(`Terminal ${d.terminal?.terminal_code || ''} terhubung!`);
        void load();
      }
    } catch {
      onToast('Gagal terhubung ke server');
    } finally {
      setPairBusy(false);
    }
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
        setShowAddForm(false);
        onToast(`Terminal ${d.terminal_code} ditambahkan`);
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
      onToast(next ? `${t.terminal_code} aktif` : `${t.terminal_code} nonaktif`);
      void load();
    }
  };

  const handleRevoke = async (t: TrustedTerminal) => {
    const res = await fetch(`/api/terminals/${t.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke' }),
    });
    if (res.ok) {
      onToast(`Sesi ${t.terminal_code} dicabut`);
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

  return (
    <div className="space-y-4">
      {/* Header + Hubungkan Terminal (Scan QR / Ketik Kode) */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-slate-900 text-white">
              <Monitor className="h-4 w-4 text-blue-400" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900">Perangkat Terminal</h2>
          </div>
          <div className="flex items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5 text-blue-400" />
              Tambah
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => void handleRefresh()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-blue-600' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </motion.button>
          </div>
        </div>

        {/* Quick Pairing Bar (Scan QR atau Ketik Kode) */}
        <form
          onSubmit={handleApprovePairing}
          className="grid grid-cols-1 gap-2 rounded-2xl border border-blue-100 bg-blue-50/60 p-3 text-xs sm:grid-cols-12"
        >
          <div className="flex gap-2 sm:col-span-5">
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 font-bold text-white shadow-xs hover:bg-blue-700"
            >
              <QrCode className="h-4 w-4" />
              Scan QR
            </motion.button>
            <input
              value={pairCodeInput}
              onChange={(e) => setPairCodeInput(e.target.value.toUpperCase())}
              placeholder="Kode di layar Terminal"
              className="font-mono-num min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-bold uppercase tracking-wider outline-none focus:border-blue-500"
            />
          </div>
          <div className="sm:col-span-4">
            <CustomSelect
              value={pairTargetId}
              onChange={setPairTargetId}
              placeholder="Pilih Terminal..."
              className="w-full"
              options={terminals.map((t) => ({
                value: String(t.id),
                label: `${t.terminal_code} — ${t.name}`,
              }))}
            />
          </div>
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="submit"
            disabled={pairBusy || !pairCodeInput.trim() || !pairTargetId}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50 sm:col-span-3"
          >
            {pairBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Hubungkan
          </motion.button>
        </form>

        {/* Form Tambah Terminal Baru */}
        <AnimatePresence>
          {showAddForm && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleCreate}
              className="grid grid-cols-1 gap-2 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-12"
            >
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="ID Terminal (cth: TRM-LOBBY-01)"
                className="font-mono-num rounded-xl border border-slate-200 bg-white px-3 py-2 font-bold uppercase outline-none focus:border-blue-500 sm:col-span-3"
              />
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama (cth: Lobby Utama)"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium outline-none focus:border-blue-500 sm:col-span-4"
              />
              <div className="sm:col-span-3">
                <CustomSelect
                  value={locationId}
                  onChange={setLocationId}
                  placeholder="Lokasi"
                  className="w-full"
                  options={[
                    { value: '', label: 'Lokasi Default' },
                    ...locations.map((l) => ({ value: String(l.id), label: l.name })),
                  ]}
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-blue-600 px-3 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-60 sm:col-span-2"
              >
                Simpan
              </button>
            </motion.form>
          )}
        </AnimatePresence>
      </div>

      {/* Daftar Terminal: Mobile Cards (< md) & Desktop Table (>= md) */}
      {terminals.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
          Belum ada terminal terdaftar.
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="space-y-2.5 md:hidden">
            {terminals.map((t) => (
              <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-slate-900">{t.terminal_code}</div>
                    <div className="text-xs text-slate-500">
                      {t.name} • {t.location_name || 'Default'}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      !t.is_active
                        ? 'bg-slate-100 text-slate-500'
                        : t.is_paired
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {!t.is_active ? 'Nonaktif' : t.is_paired ? 'Terhubung' : 'Belum Konek'}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
                  <CustomCheckbox
                    size="sm"
                    checked={t.is_active}
                    onChange={(next) => void handleToggleActive(t, next)}
                    label={<span className="text-xs font-semibold text-slate-600">Aktif</span>}
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleRevoke(t)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800"
                    >
                      <RotateCcw className="h-3 w-3" /> Putus
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(t)}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-3xl border border-slate-200 bg-white md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Terminal</th>
                  <th className="px-4 py-3">Lokasi</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Aktif</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {terminals.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <div className="font-mono-num font-extrabold text-slate-900">{t.terminal_code}</div>
                      <div className="text-[11px] text-slate-500">{t.name}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{t.location_name || 'Default'}</td>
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
                        {!t.is_active ? 'Nonaktif' : t.is_paired ? 'Terhubung' : 'Belum Konek'}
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
                          title="Putuskan perangkat"
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                        >
                          <RotateCcw className="h-3 w-3" /> Putus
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
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Modal Scanner QR Kamera */}
      <AnimatePresence>
        {scannerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setScannerOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/75 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.94, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm space-y-3 rounded-3xl bg-white p-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                  <Camera className="h-4 w-4 text-blue-600" />
                  Scan QR Terminal
                </div>
                <button
                  type="button"
                  onClick={() => setScannerOpen(false)}
                  className="rounded-xl p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-slate-900">
                <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                <canvas ref={canvasRef} className="hidden" />
                <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-blue-400/80" />
              </div>
              {scanError && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-center text-xs font-semibold text-rose-700">
                  {scanError}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
