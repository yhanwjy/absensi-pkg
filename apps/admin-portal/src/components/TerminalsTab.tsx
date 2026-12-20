import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import jsQR from 'jsqr';
import {
  Camera,
  CheckCircle2,
  Keyboard,
  Link2,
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

  // Modal: step 'create' (Nama + Lokasi) -> otomatis lanjut ke step 'pair' (By QR / Kode Pairing)
  const [modalStep, setModalStep] = useState<'closed' | 'create' | 'pair'>('closed');
  const [termName, setTermName] = useState('');
  const [locationId, setLocationId] = useState('');
  const [creating, setCreating] = useState(false);

  // Target terminal for pairing / re-pairing
  const [pairingTarget, setPairingTarget] = useState<{ id: number; terminal_code: string; name: string } | null>(null);
  const [pairMethod, setPairMethod] = useState<'qr' | 'code'>('qr');
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairingBusy, setPairingBusy] = useState(false);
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
      setTerminals((d.terminals || []) as TrustedTerminal[]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (modalStep !== 'pair' || pairMethod !== 'qr' || pairCodeInput) {
      stopCamera();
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
        const tick = () => {
          if (!active) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const img = ctx.getImageData(0, 0, c.width, c.height);
              const qr = jsQR(img.data, img.width, img.height);
              if (qr?.data) {
                const parsed = extractPairCode(qr.data);
                if (parsed.length >= 6) {
                  setPairCodeInput(parsed);
                  stopCamera();
                  onToast(`QR terbaca: ${parsed}`);
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        if (active) setScanError('Kamera tidak tersedia / izin ditolak.');
      }
    })();

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      stopCamera();
    };
  }, [modalStep, pairMethod, pairCodeInput, onToast]);

  const handleRefresh = async () => {
    setSpinning(true);
    await Promise.all([load(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const openCreateModal = () => {
    setTermName('');
    setLocationId('');
    setPairingTarget(null);
    setPairCodeInput('');
    setScanError('');
    setModalStep('create');
  };

  const openPairModalFor = (t: { id: number; terminal_code: string; name: string }) => {
    setPairingTarget(t);
    setPairCodeInput('');
    setScanError('');
    setPairMethod('qr');
    setModalStep('pair');
  };

  const handleCreateTerminal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/api/terminals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: termName.trim(),
          location_id: locationId ? Number(locationId) : null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        onToast(d.error || 'Gagal menambah terminal');
        return;
      }
      void load();
      // Langsung lanjut ke pilihan QR / Kode Pairing
      openPairModalFor({ id: d.id, terminal_code: d.terminal_code, name: d.name });
      onToast(`${d.terminal_code} dibuat — lanjut hubungkan`);
    } catch {
      onToast('Gagal terhubung ke server');
    } finally {
      setCreating(false);
    }
  };

  const handleApprovePairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairingTarget) return;
    const cleanPairCode = extractPairCode(pairCodeInput);
    if (!cleanPairCode) {
      onToast('Scan QR atau masukkan kode pairing');
      return;
    }
    setPairingBusy(true);
    try {
      const res = await fetch(`/api/kiosk/pair-session/${encodeURIComponent(cleanPairCode)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminal_id: pairingTarget.id }),
      });
      const d = await res.json();
      if (!res.ok) {
        onToast(d.error || 'Gagal menghubungkan terminal');
      } else {
        setModalStep('closed');
        onToast(`${pairingTarget.terminal_code} berhasil terhubung!`);
        void load();
      }
    } catch {
      onToast('Gagal terhubung ke server');
    } finally {
      setPairingBusy(false);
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
      onToast(`Sesi ${t.terminal_code} diputus`);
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
      {/* Header Ringkas */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-3xl border border-slate-200 bg-white p-4 sm:p-5">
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
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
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

      {/* Daftar Terminal: Mobile Cards (< md) & Desktop Table (>= md) */}
      {terminals.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
          Belum ada terminal terdaftar.
        </div>
      ) : (
        <>
          <div className="space-y-2.5 md:hidden">
            {terminals.map((t) => (
              <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-slate-900">{t.name}</div>
                    <div className="font-mono-num text-[11px] text-slate-500">
                      {t.terminal_code} • {t.location_name || 'Default'}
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
                      onClick={() => openPairModalFor(t)}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      <Link2 className="h-3 w-3" /> {t.is_paired ? 'Re-pair' : 'Scan / Pair'}
                    </button>
                    {t.is_paired && (
                      <button
                        type="button"
                        onClick={() => void handleRevoke(t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800"
                        title="Putus"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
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
                      <div className="font-extrabold text-slate-900">{t.name}</div>
                      <div className="font-mono-num text-[11px] text-slate-500">{t.terminal_code}</div>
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
                          onClick={() => openPairModalFor(t)}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                        >
                          <Link2 className="h-3 w-3" /> {t.is_paired ? 'Re-pair' : 'Scan / Pair'}
                        </button>
                        {t.is_paired && (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(t)}
                            title="Putus koneksi"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                          >
                            <RotateCcw className="h-3 w-3" /> Putus
                          </button>
                        )}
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

      {/* Modal Step 1: Tambah Terminal (Nama + Lokasi, ID Otomatis) */}
      <AnimatePresence>
        {modalStep === 'create' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setModalStep('closed')}
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          >
            <motion.form
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleCreateTerminal}
              className="w-full max-w-sm space-y-3.5 rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900">Tambah Terminal</h3>
                <button
                  type="button"
                  onClick={() => setModalStep('closed')}
                  className="rounded-xl p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                <input
                  required
                  autoFocus
                  value={termName}
                  onChange={(e) => setTermName(e.target.value)}
                  placeholder="Nama Terminal (cth: Lobby Utama)"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 outline-none transition focus:border-blue-500 focus:bg-white"
                />
                <CustomSelect
                  value={locationId}
                  onChange={setLocationId}
                  placeholder="Lokasi Default"
                  className="w-full"
                  buttonClassName="!h-10 !rounded-xl !border-slate-200 !bg-slate-50 !px-3 !py-0 !text-xs !font-semibold hover:!border-blue-300"
                  options={[
                    { value: '', label: 'Lokasi Default' },
                    ...locations.map((l) => ({ value: String(l.id), label: l.name })),
                  ]}
                />
              </div>

              <motion.button
                whileTap={{ scale: 0.97 }}
                type="submit"
                disabled={creating || !termName.trim()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3 text-xs font-bold text-white shadow-md hover:bg-blue-700 disabled:opacity-50"
              >
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Simpan &amp; Lanjut Pairing
              </motion.button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal Step 2: Hubungkan / Re-pair (By QR atau Kode Pairing) */}
      <AnimatePresence>
        {modalStep === 'pair' && pairingTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setModalStep('closed')}
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          >
            <motion.form
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleApprovePairing}
              className="max-h-[90vh] w-full max-w-sm space-y-3.5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Hubungkan Terminal</h3>
                  <p className="font-mono-num text-[11px] text-slate-500">
                    {pairingTarget.name} ({pairingTarget.terminal_code})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalStep('closed')}
                  className="rounded-xl p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setPairMethod('qr');
                    setPairCodeInput('');
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                    pairMethod === 'qr' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  By QR
                </button>
                <button
                  type="button"
                  onClick={() => setPairMethod('code')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                    pairMethod === 'code' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  Kode Pairing
                </button>
              </div>

              {pairMethod === 'qr' ? (
                pairCodeInput ? (
                  <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs">
                    <span className="inline-flex items-center gap-2 font-bold text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      QR: <code className="font-mono">{pairCodeInput}</code>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPairCodeInput('')}
                      className="text-[11px] font-bold text-emerald-700 underline"
                    >
                      Scan Ulang
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-slate-900">
                      <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                      <canvas ref={canvasRef} className="hidden" />
                      <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-blue-400/80" />
                      <div className="absolute inset-x-0 bottom-2 flex justify-center">
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/75 px-3 py-1 text-[10px] font-semibold text-white">
                          <Camera className="h-3 w-3 text-blue-400" /> Arahkan ke QR Terminal
                        </span>
                      </div>
                    </div>
                    {scanError && (
                      <div className="rounded-xl bg-rose-50 px-3 py-2 text-center text-[11px] font-semibold text-rose-700">
                        {scanError}
                      </div>
                    )}
                  </div>
                )
              ) : (
                <input
                  required
                  autoFocus
                  value={pairCodeInput}
                  onChange={(e) => setPairCodeInput(e.target.value.toUpperCase())}
                  placeholder="Kode di layar Terminal (cth: ABCD-1234)"
                  className="font-mono-num w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center text-sm font-extrabold uppercase tracking-widest outline-none focus:border-blue-500 focus:bg-white"
                />
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalStep('closed')}
                  className="flex-1 rounded-2xl border border-slate-200 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Nanti Saja
                </button>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={pairingBusy || !pairCodeInput.trim()}
                  className="flex flex-[2] items-center justify-center gap-1.5 rounded-2xl bg-blue-600 py-2.5 text-xs font-bold text-white shadow-md hover:bg-blue-700 disabled:opacity-50"
                >
                  {pairingBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Hubungkan
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
