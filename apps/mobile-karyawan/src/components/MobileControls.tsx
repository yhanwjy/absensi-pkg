import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ScanFace,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  type Employee,
  detectAndExtractFace,
  loadFaceModels,
  setAuthToken,
} from '@absensi/shared';

export function MobileSelect({
  value,
  onChange,
  options,
  placeholder = 'Pilih...',
  searchable,
  className = '',
}: {
  value: string;
  onChange: (val: string) => void;
  options: Array<{ value: string; label: string; sublabel?: string }>;
  placeholder?: string;
  searchable?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 160, flipUp: false });

  const showSearch = searchable ?? options.length >= 6;
  const selected = options.find((o) => o.value === value);
  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!showSearch || !q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel || '').toLowerCase().includes(q)
    );
  }, [options, query, showSearch]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const flipUp = spaceBelow < 240 && r.top > spaceBelow;
      setPos({
        top: flipUp ? r.top - 6 : r.bottom + 6,
        left: Math.max(8, r.left),
        width: r.width,
        flipUp,
      });
    }
    if (showSearch) {
      setTimeout(() => searchRef.current?.focus(), 30);
    }
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, showSearch]);

  return (
    <div className={`relative ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-xs font-semibold text-slate-900 transition focus:border-blue-500"
      >
        <span className="truncate">{selected?.label || placeholder}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
            open ? 'rotate-180 text-blue-600' : ''
          }`}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0, y: pos.flipUp ? 6 : -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.flipUp ? 6 : -6, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                style={{
                  position: 'fixed',
                  top: pos.flipUp ? undefined : pos.top,
                  bottom: pos.flipUp ? window.innerHeight - pos.top : undefined,
                  left: pos.left,
                  width: pos.width,
                }}
                className="z-[9999] flex max-h-64 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl"
              >
                {showSearch && (
                  <div className="relative mb-1.5 shrink-0">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={searchRef}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Ketik untuk cari..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-2.5 pl-8 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                )}
                <div className="overflow-y-auto">
                  {filteredOptions.length === 0 ? (
                    <div className="px-3 py-3 text-center text-[11px] text-slate-400">
                      Tidak ditemukan
                    </div>
                  ) : (
                    filteredOptions.map((opt) => {
                      const active = opt.value === value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            onChange(opt.value);
                            setOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${
                            active ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-blue-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate">{opt.label}</div>
                            {opt.sublabel && (
                              <div className={`truncate text-[10px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                                {opt.sublabel}
                              </div>
                            )}
                          </div>
                          {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAY_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Mng'];

export function MobileDatePicker({
  value,
  onChange,
  className = '',
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, flipUp: false });

  const todayIso = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const [view, setView] = useState(() => {
    if (value && /^\d{4}-\d{2}/.test(value)) {
      return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) - 1 };
    }
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  useEffect(() => {
    if (!open) return;
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const flipUp = spaceBelow < 300 && r.top > spaceBelow;
      setPos({
        top: flipUp ? r.top - 6 : r.bottom + 6,
        left: Math.min(r.left, window.innerWidth - 268),
        flipUp,
      });
    }
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const cells = useMemo(() => {
    const first = new Date(view.year, view.month, 1).getDay();
    const offset = first === 0 ? 6 : first - 1;
    const total = new Date(view.year, view.month + 1, 0).getDate();
    const list: Array<{ day: number | null; iso?: string }> = [];
    for (let i = 0; i < offset; i++) list.push({ day: null });
    for (let d = 1; d <= total; d++) {
      list.push({
        day: d,
        iso: `${view.year}-${String(view.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      });
    }
    return list;
  }, [view]);

  const label = useMemo(() => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Pilih tanggal';
    const [y, m, d] = value.split('-').map(Number);
    return `${d} ${MONTH_SHORT[m - 1]} ${y}`;
  }, [value]);

  return (
    <div className={`relative ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-900"
      >
        <Calendar className="h-3.5 w-3.5 shrink-0 text-blue-600" />
        <span className="font-mono-num truncate">{label}</span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={popRef}
                initial={{ opacity: 0, y: pos.flipUp ? 6 : -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.flipUp ? 6 : -6, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                style={{
                  position: 'fixed',
                  top: pos.flipUp ? undefined : pos.top,
                  bottom: pos.flipUp ? window.innerHeight - pos.top : undefined,
                  left: Math.max(8, pos.left),
                  width: 256,
                }}
                className="z-[9999] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl"
              >
                <div className="mb-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date(view.year, view.month - 1, 1);
                      setView({ year: d.getFullYear(), month: d.getMonth() });
                    }}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-bold text-slate-900">
                    {MONTH_NAMES[view.month]} {view.year}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date(view.year, view.month + 1, 1);
                      setView({ year: d.getFullYear(), month: d.getMonth() });
                    }}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">
                  {DAY_SHORT.map((d) => (
                    <div key={d}>{d}</div>
                  ))}
                </div>
                <div className="mt-1 grid grid-cols-7 gap-1 text-center">
                  {cells.map((c, idx) =>
                    !c.day || !c.iso ? (
                      <div key={`e-${idx}`} />
                    ) : (
                      <button
                        key={c.iso}
                        type="button"
                        onClick={() => {
                          onChange(c.iso!);
                          setOpen(false);
                        }}
                        className={`font-mono-num flex h-7 items-center justify-center rounded-lg text-[11px] font-semibold ${
                          c.iso === value
                            ? 'bg-blue-600 text-white'
                            : c.iso === todayIso
                              ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200'
                              : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {c.day}
                      </button>
                    )
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

export function MobileFaceLoginModal({
  onSuccess,
  onClose,
}: {
  onSuccess: (employee: Employee) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const [status, setStatus] = useState('Menyiapkan kamera...');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastAttempt = 0;

    async function run() {
      try {
        const [stream] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } },
          }),
          loadFaceModels(),
        ]);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStatus('Hadapkan wajah ke kamera');

        const loop = async () => {
          if (cancelled) return;
          const v = videoRef.current;
          if (v && v.readyState >= 2 && Date.now() - lastAttempt > 1400) {
            try {
              const det = await detectAndExtractFace(v);
              if (det && !cancelled) {
                lastAttempt = Date.now();
                setVerifying(true);
                setStatus('Memverifikasi...');
                const res = await fetch('/api/auth/login-face', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ descriptor: det.descriptor }),
                });
                const data = await res.json();
                if (!cancelled) {
                  if (res.ok && data.employee) {
                    if (data.token) setAuthToken(data.token);
                    onSuccessRef.current(data.employee as Employee);
                    return;
                  }
                  setVerifying(false);
                  setError(data.error || 'Wajah belum dikenali');
                  setStatus('Posisikan ulang wajah');
                }
              }
            } catch {
              setVerifying(false);
            }
          }
          if (!cancelled) timer = setTimeout(loop, 280);
        };
        timer = setTimeout(loop, 300);
      } catch {
        if (!cancelled) setError('Kamera tidak tersedia / belum diizinkan.');
      }
    }

    void run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        className="w-full rounded-3xl border border-slate-200 bg-white p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <ScanFace className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900">Verifikasi Wajah</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-950">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />
          <motion.div
            animate={{ y: ['10%', '82%', '10%'] }}
            transition={{ duration: 2.5, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute inset-x-6 h-0.5 bg-gradient-to-r from-transparent via-blue-400 to-transparent shadow-[0_0_12px_#3b82f6]"
          />
          <div className="absolute inset-x-3 bottom-3 flex items-center justify-center gap-1.5 rounded-xl bg-slate-950/75 px-3 py-1.5 text-[11px] font-semibold text-white">
            {verifying && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />}
            <span>{status}</span>
          </div>
        </div>

        {error && (
          <div className="mt-2.5 flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}


export function MobileDateRangePicker({
  startDate,
  endDate,
  onChange,
  className = '',
}: {
  startDate: string;
  endDate: string;
  onChange: (start: string, end: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(startDate);
  const [draftEnd, setDraftEnd] = useState(endDate);
  const [pickingEnd, setPickingEnd] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 280, flipUp: false });

  const monthsId = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];

  const init = useMemo(() => {
    const src = startDate || endDate;
    if (src && /^\d{4}-\d{2}-\d{2}$/.test(src)) {
      const [y, m] = src.split('-').map(Number);
      return { y, m: m - 1 };
    }
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() };
  }, [startDate, endDate]);

  const [viewYear, setViewYear] = useState(init.y);
  const [viewMonth, setViewMonth] = useState(init.m);

  useEffect(() => {
    if (!open) return;
    setDraftStart(startDate);
    setDraftEnd(endDate);
    setPickingEnd(false);
    setViewYear(init.y);
    setViewMonth(init.m);
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const flipUp = spaceBelow < 310 && r.top > spaceBelow;
      const w = Math.min(300, Math.max(r.width, 270));
      setPos({
        top: flipUp ? r.top - 6 : r.bottom + 6,
        left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)),
        width: w,
        flipUp,
      });
    }
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, startDate, endDate, init]);

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const total = new Date(viewYear, viewMonth + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;
    const arr: Array<{ date: string | null; day?: number }> = [];
    for (let i = 0; i < lead; i++) arr.push({ date: null });
    for (let d = 1; d <= total; d++) {
      arr.push({
        date: `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      });
    }
    return arr;
  }, [viewYear, viewMonth]);

  const handleDay = (iso: string) => {
    if (!pickingEnd) {
      setDraftStart(iso);
      setDraftEnd(iso);
      setPickingEnd(true);
    } else {
      const [s, e] = iso < draftStart ? [iso, draftStart] : [draftStart, iso];
      setDraftStart(s);
      setDraftEnd(e);
      setPickingEnd(false);
      onChange(s, e);
      setOpen(false);
    }
  };

  const fmt = (iso: string) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const [, m, d] = iso.split('-').map(Number);
    return `${String(d).padStart(2, '0')} ${monthsId[m - 1].slice(0, 3)}`;
  };

  return (
    <div className={`relative ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-xs font-semibold text-slate-900"
      >
        <span className="flex items-center gap-2 font-mono-num">
          <Calendar className="h-3.5 w-3.5 text-blue-600" />
          {startDate && endDate
            ? startDate === endDate
              ? fmt(startDate)
              : `${fmt(startDate)} – ${fmt(endDate)}`
            : 'Pilih tanggal'}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={popRef}
                initial={{ opacity: 0, y: pos.flipUp ? 6 : -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.flipUp ? 6 : -6, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                style={{
                  position: 'fixed',
                  top: pos.flipUp ? undefined : pos.top,
                  bottom: pos.flipUp ? window.innerHeight - pos.top : undefined,
                  left: pos.left,
                  width: pos.width,
                }}
                className="z-[9999] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl"
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      if (viewMonth === 0) { setViewYear((y) => y - 1); setViewMonth(11); }
                      else setViewMonth((m) => m - 1);
                    }}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-extrabold text-slate-900">
                    {monthsId[viewMonth]} {viewYear}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (viewMonth === 11) { setViewYear((y) => y + 1); setViewMonth(0); }
                      else setViewMonth((m) => m + 1);
                    }}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="mb-1.5 text-center text-[10px] font-bold text-blue-600">
                  {pickingEnd ? 'Tap tanggal akhir' : 'Tap tanggal mulai'}
                </div>

                <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-bold text-slate-400">
                  {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Mng'].map((d) => (
                    <div key={d} className="py-1">{d}</div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-y-0.5">
                  {cells.map((c, idx) => {
                    if (!c.date) return <div key={`b-${idx}`} className="h-8" />;
                    const iso = c.date;
                    const isStart = Boolean(draftStart && iso === draftStart);
                    const isEnd = Boolean(draftEnd && iso === draftEnd);
                    const inRange = Boolean(draftStart && draftEnd && iso > draftStart && iso < draftEnd);
                    return (
                      <button
                        key={iso}
                        type="button"
                        onClick={() => handleDay(iso)}
                        className={`font-mono-num h-8 text-[11px] font-bold transition ${
                          isStart && isEnd
                            ? 'rounded-xl bg-blue-600 text-white'
                            : isStart
                              ? 'rounded-l-xl bg-blue-600 text-white'
                              : isEnd
                                ? 'rounded-r-xl bg-blue-600 text-white'
                                : inRange
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'rounded-xl text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {c.day}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
