import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, MoreVertical, Search, X } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  buttonClassName?: string;
  disabled?: boolean;
  searchable?: boolean;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = 'Pilih...',
  className = '',
  buttonClassName = '',
  disabled = false,
  searchable,
}: CustomSelectProps) {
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
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query, showSearch]);

  const updatePos = () => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < 220 && rect.top > spaceBelow;
    setPos({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(rect.left, window.innerWidth - Math.max(rect.width, 160) - 12),
      width: Math.max(rect.width, 148),
      flipUp,
    });
  };

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    updatePos();
    if (showSearch) {
      setTimeout(() => searchRef.current?.focus(), 30);
    }
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => updatePos();
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`flex w-full items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-semibold text-slate-800 transition hover:border-blue-300 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${buttonClassName}`}
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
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
                  left: Math.max(8, pos.left),
                  minWidth: pos.width,
                }}
                className="z-[9999] flex max-h-72 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 p-1.5 shadow-xl ring-1 ring-slate-900/5 backdrop-blur-md"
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
                          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium transition ${
                            active
                              ? 'bg-blue-600 font-bold text-white'
                              : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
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

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];
const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAY_SHORT_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Mng'];

function formatDisplayDate(iso: string) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTH_SHORT_ID[m - 1]} ${y}`;
}

interface CustomDatePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  className?: string;
}

export function CustomDatePicker({
  value,
  onChange,
  placeholder = 'Pilih tanggal',
  allowClear = false,
  className = '',
}: CustomDatePickerProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, flipUp: false });

  const todayIso = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const [viewYrMo, setViewYrMo] = useState(() => {
    if (value && /^\d{4}-\d{2}/.test(value)) {
      return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) - 1 };
    }
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  useEffect(() => {
    if (value && /^\d{4}-\d{2}/.test(value)) {
      setViewYrMo({ year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) - 1 });
    }
  }, [value]);

  const updatePos = () => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < 310 && rect.top > spaceBelow;
    setPos({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(rect.left, window.innerWidth - 276),
      flipUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePos();
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScroll = () => updatePos();
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYrMo.year, viewYrMo.month, 1).getDay(); // 0=Sun..6=Sat
    const mondayOffset = firstDay === 0 ? 6 : firstDay - 1;
    const daysInMonth = new Date(viewYrMo.year, viewYrMo.month + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso?: string }> = [];
    for (let i = 0; i < mondayOffset; i++) cells.push({ day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYrMo.year}-${String(viewYrMo.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, iso });
    }
    return cells;
  }, [viewYrMo]);

  const shiftMonth = (delta: number) => {
    setViewYrMo((prev) => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-blue-300 focus:border-blue-500 focus:outline-none"
      >
        <span className="flex items-center gap-1.5 truncate">
          <Calendar className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span className={value ? 'font-mono-num text-slate-900' : 'text-slate-400'}>
            {value ? formatDisplayDate(value) : placeholder}
          </span>
        </span>
        {allowClear && value ? (
          <span
            role="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3 w-3" />
          </span>
        ) : null}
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
                  width: 264,
                }}
                className="z-[9999] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl ring-1 ring-slate-900/5"
              >
                <div className="mb-2.5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="text-xs font-bold text-slate-900">
                    {MONTH_NAMES_ID[viewYrMo.month]} {viewYrMo.year}
                  </div>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">
                  {DAY_SHORT_ID.map((d) => (
                    <div key={d} className="py-1">
                      {d}
                    </div>
                  ))}
                </div>

                <div className="mt-1 grid grid-cols-7 gap-1 text-center">
                  {calendarCells.map((cell, idx) => {
                    if (!cell.day || !cell.iso) return <div key={`e-${idx}`} />;
                    const selected = cell.iso === value;
                    const isToday = cell.iso === todayIso;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() => {
                          onChange(cell.iso!);
                          setOpen(false);
                        }}
                        className={`font-mono-num flex h-8 items-center justify-center rounded-xl text-[11px] font-semibold transition ${
                          selected
                            ? 'bg-blue-600 font-bold text-white shadow-sm'
                            : isToday
                              ? 'bg-blue-50 font-bold text-blue-700 ring-1 ring-blue-200'
                              : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onChange(todayIso);
                      setOpen(false);
                    }}
                    className="rounded-lg px-2 py-1 text-[11px] font-bold text-blue-600 hover:bg-blue-50"
                  >
                    Hari Ini
                  </button>
                  {allowClear && (
                    <button
                      type="button"
                      onClick={() => {
                        onChange('');
                        setOpen(false);
                      }}
                      className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100"
                    >
                      Reset
                    </button>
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

interface CustomMonthPickerProps {
  value: string; // YYYY-MM
  onChange: (value: string) => void;
  className?: string;
}

export function CustomMonthPicker({ value, onChange, className = '' }: CustomMonthPickerProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [year, setYear] = useState(() =>
    value && /^\d{4}/.test(value) ? Number(value.slice(0, 4)) : new Date().getFullYear()
  );

  useEffect(() => {
    if (value && /^\d{4}/.test(value)) setYear(Number(value.slice(0, 4)));
  }, [value]);

  useEffect(() => {
    if (!open) return;
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - 236) });
    }
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const activeMo = value && value.length >= 7 ? Number(value.slice(5, 7)) - 1 : -1;
  const activeYr = value && value.length >= 4 ? Number(value.slice(0, 4)) : -1;
  const display =
    activeMo >= 0 && activeYr > 0 ? `${MONTH_NAMES_ID[activeMo]} ${activeYr}` : value;

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition hover:border-blue-300"
      >
        <Calendar className="h-3.5 w-3.5 text-blue-600" />
        <span>{display}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={popRef}
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                style={{ position: 'fixed', top: pos.top, left: Math.max(8, pos.left), width: 224 }}
                className="z-[9999] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl ring-1 ring-slate-900/5"
              >
                <div className="mb-2.5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setYear((y) => y - 1)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-mono-num text-xs font-bold text-slate-900">{year}</span>
                  <button
                    type="button"
                    onClick={() => setYear((y) => y + 1)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {MONTH_SHORT_ID.map((m, idx) => {
                    const iso = `${year}-${String(idx + 1).padStart(2, '0')}`;
                    const selected = iso === value;
                    return (
                      <button
                        key={iso}
                        type="button"
                        onClick={() => {
                          onChange(iso);
                          setOpen(false);
                        }}
                        className={`rounded-xl py-2 text-xs font-semibold transition ${
                          selected
                            ? 'bg-blue-600 font-bold text-white shadow-sm'
                            : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                        }`}
                      >
                        {m}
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

export interface RowActionItem {
  label: string;
  icon: typeof MoreVertical;
  onClick: () => void;
  danger?: boolean;
}

export function RowActionMenu({ items }: { items: RowActionItem[] }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, flipUp: false });

  useEffect(() => {
    if (!open) return;
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const flipUp = spaceBelow < 160 && r.top > spaceBelow;
      setPos({
        top: flipUp ? r.top - 6 : r.bottom + 6,
        left: Math.max(8, r.right - 168),
        flipUp,
      });
    }
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  return (
    <div className="relative inline-block">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Menu Aksi"
        className={`flex h-8 w-8 items-center justify-center rounded-xl border transition ${
          open
            ? 'border-blue-300 bg-blue-50 text-blue-600'
            : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800'
        }`}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0, y: pos.flipUp ? 6 : -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.flipUp ? 6 : -6, scale: 0.96 }}
                transition={{ duration: 0.13 }}
                style={{
                  position: 'fixed',
                  top: pos.flipUp ? undefined : pos.top,
                  bottom: pos.flipUp ? window.innerHeight - pos.top : undefined,
                  left: pos.left,
                  width: 168,
                }}
                className="z-[9999] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-slate-900/5"
              >
                {items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        item.onClick();
                      }}
                      className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${
                        item.danger
                          ? 'text-rose-600 hover:bg-rose-50'
                          : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 ${item.danger ? 'text-rose-500' : 'text-blue-600'}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}


interface CustomCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: React.ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}

export function CustomCheckbox({
  checked,
  onChange,
  disabled = false,
  label,
  size = 'md',
  className = '',
}: CustomCheckboxProps) {
  const boxCls = size === 'sm' ? 'h-4 w-4 rounded-md' : 'h-[18px] w-[18px] rounded-[6px]';
  const iconCls = size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3';

  return (
    <motion.button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      whileTap={disabled ? undefined : { scale: 0.92 }}
      onClick={() => !disabled && onChange(!checked)}
      className={`inline-flex items-center gap-2 select-none text-left transition ${
        disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
      } ${className}`}
    >
      <motion.span
        animate={{ scale: checked ? [0.85, 1.08, 1] : 1 }}
        transition={{ duration: 0.18 }}
        className={`flex shrink-0 items-center justify-center border transition-colors duration-150 ${boxCls} ${
          checked
            ? 'border-[#2563EB] bg-[#2563EB] text-white shadow-xs shadow-blue-600/25'
            : 'border-slate-300 bg-white text-transparent hover:border-blue-400'
        }`}
      >
        <Check className={`${iconCls} stroke-[3] transition-transform duration-150 ${checked ? 'scale-100' : 'scale-0'}`} />
      </motion.span>
      {label !== undefined && label !== null && <span>{label}</span>}
    </motion.button>
  );
}


interface CustomDateRangePickerProps {
  startDate: string;
  endDate: string;
  onChange: (start: string, end: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  className?: string;
}

export function CustomDateRangePicker({
  startDate,
  endDate,
  onChange,
  placeholder = 'Pilih tanggal',
  allowClear = true,
  className = '',
}: CustomDateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(startDate);
  const [draftEnd, setDraftEnd] = useState(endDate);
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [pickingEnd, setPickingEnd] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, flipUp: false });

  const initialYM = useMemo(() => {
    const src = startDate || endDate;
    if (src && /^\d{4}-\d{2}-\d{2}$/.test(src)) {
      const [y, m] = src.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [startDate, endDate]);

  const [viewYear, setViewYear] = useState(initialYM.year);
  const [viewMonth, setViewMonth] = useState(initialYM.month);

  useEffect(() => {
    if (open) {
      setDraftStart(startDate);
      setDraftEnd(endDate);
      setPickingEnd(false);
      setHoverDate(null);
      setViewYear(initialYM.year);
      setViewMonth(initialYM.month);
    }
  }, [open, startDate, endDate, initialYM]);

  const updatePos = () => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < 320 && rect.top > spaceBelow;
    setPos({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 290)),
      flipUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePos();
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScroll = () => updatePos();
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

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

  const handleDayClick = (iso: string) => {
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

  const previewStart = pickingEnd && hoverDate ? (hoverDate < draftStart ? hoverDate : draftStart) : draftStart;
  const previewEnd = pickingEnd && hoverDate ? (hoverDate < draftStart ? draftStart : hoverDate) : draftEnd;

  const fmtShort = (iso: string) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const [, m, d] = iso.split('-').map(Number);
    return `${String(d).padStart(2, '0')} ${MONTH_NAMES_ID[m - 1].slice(0, 3)}`;
  };

  const labelText =
    startDate && endDate
      ? startDate === endDate
        ? fmtShort(startDate)
        : `${fmtShort(startDate)} – ${fmtShort(endDate)}`
      : startDate
        ? fmtShort(startDate)
        : placeholder;

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-left text-xs font-semibold text-slate-800 transition hover:border-blue-300 focus:border-blue-500"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span className={`truncate font-mono-num ${startDate ? 'text-slate-800' : 'text-slate-400'}`}>
            {labelText}
          </span>
        </span>
        {allowClear && (startDate || endDate) && (
          <span
            onClick={(e) => {
              e.stopPropagation();
              onChange('', '');
            }}
            className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            title="Hapus"
          >
            <X className="h-3 w-3" />
          </span>
        )}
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
                  width: 276,
                }}
                className="z-[9999] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl ring-1 ring-slate-900/5"
              >
                <div className="mb-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      if (viewMonth === 0) {
                        setViewYear((y) => y - 1);
                        setViewMonth(11);
                      } else setViewMonth((m) => m - 1);
                    }}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-extrabold text-slate-900">
                    {MONTH_NAMES_ID[viewMonth]} {viewYear}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (viewMonth === 11) {
                        setViewYear((y) => y + 1);
                        setViewMonth(0);
                      } else setViewMonth((m) => m + 1);
                    }}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="mb-1.5 text-center text-[10px] font-bold text-blue-600">
                  {pickingEnd ? 'Pilih tanggal akhir' : 'Pilih tanggal mulai'}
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
                    const isStart = Boolean(previewStart && iso === previewStart);
                    const isEnd = Boolean(previewEnd && iso === previewEnd);
                    const inRange = Boolean(previewStart && previewEnd && iso > previewStart && iso < previewEnd);
                    return (
                      <button
                        key={iso}
                        type="button"
                        onMouseEnter={() => pickingEnd && setHoverDate(iso)}
                        onClick={() => handleDayClick(iso)}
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

interface CustomTimePickerProps {
  value: string; // HH:mm
  onChange: (value: string) => void;
  className?: string;
  buttonClassName?: string;
  disabled?: boolean;
  placeholder?: string;
}

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_STEP5 = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

export function CustomTimePicker({
  value,
  onChange,
  className = '',
  buttonClassName = '',
  disabled = false,
  placeholder = '08:30',
}: CustomTimePickerProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, flipUp: false });

  const cleanVal = /^\d{2}:\d{2}/.test(value || '') ? value.slice(0, 5) : '';
  const [draft, setDraft] = useState(cleanVal || placeholder);
  const [curHour, curMin] = (cleanVal || placeholder).split(':');

  useEffect(() => {
    setDraft(cleanVal || placeholder);
  }, [cleanVal, placeholder]);

  const updatePos = () => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < 250 && rect.top > spaceBelow;
    setPos({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(rect.left, Math.max(8, window.innerWidth - 220)),
      flipUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePos();
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const commitDraft = (raw: string) => {
    const m = /^(\d{1,2}):(\d{1,2})$/.exec(raw.trim());
    if (!m) return;
    const h = Math.min(23, Math.max(0, Number(m[1])));
    const mn = Math.min(59, Math.max(0, Number(m[2])));
    const formatted = `${String(h).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
    onChange(formatted);
    setDraft(formatted);
  };

  return (
    <div className={`relative ${className}`}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
          open
            ? 'border-blue-500 bg-white text-slate-900 ring-2 ring-blue-500/15'
            : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300'
        } ${disabled ? 'cursor-not-allowed opacity-60' : ''} ${buttonClassName}`}
      >
        <span className="inline-flex items-center gap-1.5 font-mono-num">
          <Clock className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span>{cleanVal || placeholder}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180 text-blue-600' : ''}`}
        />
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
                  top: pos.top,
                  left: pos.left,
                  width: 210,
                  transformOrigin: pos.flipUp ? 'bottom left' : 'top left',
                }}
                className={`z-[9999] rounded-2xl border border-slate-200 bg-white p-2.5 shadow-2xl ${
                  pos.flipUp ? '-translate-y-full' : ''
                }`}
              >
                <div className="mb-2 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={draft}
                    maxLength={5}
                    placeholder="HH:MM"
                    onChange={(e) => {
                      const v = e.target.value;
                      setDraft(v);
                      if (/^\d{2}:\d{2}$/.test(v)) commitDraft(v);
                    }}
                    onBlur={() => commitDraft(draft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitDraft(draft);
                        setOpen(false);
                      }
                    }}
                    className="font-mono-num w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-center text-xs font-bold text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      commitDraft(draft);
                      setOpen(false);
                    }}
                    className="rounded-xl bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700"
                  >
                    OK
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-1 text-center text-[10px] font-bold uppercase text-slate-400">Jam</div>
                    <div className="max-h-40 space-y-0.5 overflow-y-auto pr-0.5">
                      {HOURS_24.map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => {
                            const next = `${h}:${curMin || '00'}`;
                            onChange(next);
                            setDraft(next);
                          }}
                          className={`font-mono-num flex w-full items-center justify-center rounded-lg py-1 text-xs font-bold transition ${
                            curHour === h
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {h}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 text-center text-[10px] font-bold uppercase text-slate-400">Menit</div>
                    <div className="max-h-40 space-y-0.5 overflow-y-auto pr-0.5">
                      {MINUTES_STEP5.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            const next = `${curHour || '08'}:${m}`;
                            onChange(next);
                            setDraft(next);
                            setOpen(false);
                          }}
                          className={`font-mono-num flex w-full items-center justify-center rounded-lg py-1 text-xs font-bold transition ${
                            curMin === m
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
