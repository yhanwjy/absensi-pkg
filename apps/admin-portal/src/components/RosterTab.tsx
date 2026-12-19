import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { FileSpreadsheet, Loader2, RefreshCw, Search, Upload } from 'lucide-react';
import { CustomMonthPicker, CustomSelect } from './CustomControls';

interface RosterShift {
  id: number;
  name: string;
  code: string;
  short_code: string;
  category: string;
  start_time: string;
  end_time: string;
  color: string;
}

interface RosterEmployee {
  id: number;
  nik: string;
  name: string;
  department: string;
  role: string;
  shift_id: number;
  shift_name: string;
  shift_code: string;
  shift_short_code: string;
  shift_category: string;
  shift_color: string;
}

interface RosterOverride {
  employee_id: number;
  date: string;
  shift_id: number | null;
  is_off: number;
  short_code: string | null;
  color: string | null;
}

interface RosterData {
  month: string;
  daysInMonth: number;
  shifts: RosterShift[];
  employees: RosterEmployee[];
  overrides: RosterOverride[];
}

export function RosterTab({
  departments,
  onToast,
}: {
  departments: string[];
  onToast: (msg: string) => void;
}) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [department, setDepartment] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<RosterData | null>(null);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [draftCells, setDraftCells] = useState<Record<string, string>>({});

  const loadRoster = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ month, department, category });
      const res = await fetch(`/api/roster?${p.toString()}`);
      if (!res.ok) return;
      const json = (await res.json()) as RosterData;
      setData(json);
      setDraftCells({});
    } finally {
      setLoading(false);
    }
  }, [month, department, category]);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  const handleRefresh = async () => {
    setSpinning(true);
    await Promise.all([loadRoster(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of data?.shifts || []) set.add(s.category || 'Umum');
    return Array.from(set).sort();
  }, [data?.shifts]);

  const overrideMap = useMemo(() => {
    const m = new Map<string, RosterOverride>();
    for (const o of data?.overrides || []) {
      m.set(`${o.employee_id}:${o.date}`, o);
    }
    return m;
  }, [data?.overrides]);

  const filteredEmployees = useMemo(() => {
    const list = data?.employees || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.nik.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q)
    );
  }, [data?.employees, search]);

  const saveCell = async (empId: number, dateStr: string, rawCode: string) => {
    const key = `${empId}:${dateStr}`;
    const res = await fetch('/api/roster/cell', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employee_id: empId, date: dateStr, code: rawCode.trim() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(json.error || 'Kode shift tidak valid');
      setDraftCells((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      return;
    }
    setDraftCells((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
    void loadRoster();
  };

  const handleDownloadTemplate = async () => {
    const p = new URLSearchParams({ month, department });
    const res = await fetch(`/api/roster/import-template?${p.toString()}`);
    if (!res.ok) {
      onToast('Gagal mengunduh template');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `template-roster-${month}${department !== 'ALL' ? `-${department}` : ''}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File | null) => {
    if (!file) return;
    setImporting(true);
    try {
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/roster/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileBase64, month }),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || 'Import gagal');
      } else {
        onToast(`Import selesai: ${json.employeesAffected} karyawan (${json.updatedCells} jadwal)`);
        void loadRoster();
      }
    } catch {
      onToast('Gagal membaca file');
    } finally {
      setImporting(false);
    }
  };

  const days = useMemo(() => {
    const count = data?.daysInMonth || 30;
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [data?.daysInMonth]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama / NIK..."
              className="w-44 rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>
          <CustomMonthPicker value={month} onChange={setMonth} />
          <CustomSelect
            value={department}
            onChange={setDepartment}
            className="w-44"
            options={[
              { value: 'ALL', label: 'Semua Departemen' },
              ...departments.map((d) => ({ value: d, label: d })),
            ]}
          />
          <CustomSelect
            value={category}
            onChange={setCategory}
            className="w-40"
            options={[
              { value: 'ALL', label: 'Semua Kategori' },
              ...categories.map((c) => ({ value: c, label: c })),
            ]}
          />
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-bold text-slate-800 hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-blue-600' : ''}`} />
            Refresh
          </motion.button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => void handleDownloadTemplate()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            Template
          </motion.button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800">
            <Upload className="h-3.5 w-3.5" />
            {importing ? 'Mengimpor...' : 'Import'}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={importing}
              className="hidden"
              onChange={(e) => {
                void handleImportFile(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {/* Kode Shift Legend */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[11px]">
        <span className="font-bold text-slate-500">Kode Ketik:</span>
        {(data?.shifts || []).map((s) => (
          <span
            key={s.id}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold text-slate-700"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
            <b className="font-mono text-slate-900">{s.short_code}</b> = {s.name} ({s.category})
          </span>
        ))}
        <span className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 font-bold text-rose-700">
          OFF = Libur
        </span>
      </div>

      {/* Matrix Table */}
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                <th className="sticky left-0 z-10 min-w-[180px] border-r border-slate-200 bg-slate-50 px-3 py-2.5">
                  Karyawan
                </th>
                {days.map((d) => (
                  <th key={d} className="min-w-[40px] px-1 py-2.5 text-center font-mono">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !data ? (
                <tr>
                  <td colSpan={days.length + 1} className="py-10 text-center text-slate-400">
                    <Loader2 className="mx-auto mb-1.5 h-5 w-5 animate-spin text-blue-600" />
                    Memuat roster...
                  </td>
                </tr>
              ) : filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={days.length + 1} className="py-10 text-center text-slate-400">
                    Tidak ada karyawan sesuai filter.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/60">
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2">
                      <div className="truncate font-bold text-slate-900">{emp.name}</div>
                      <div className="truncate font-mono text-[10px] text-slate-400">
                        {emp.nik} • {emp.department}
                      </div>
                    </td>
                    {days.map((d) => {
                      const dateStr = `${month}-${String(d).padStart(2, '0')}`;
                      const key = `${emp.id}:${dateStr}`;
                      const ov = overrideMap.get(key);
                      const displayVal =
                        draftCells[key] !== undefined
                          ? draftCells[key]
                          : ov
                            ? ov.is_off
                              ? 'OFF'
                              : ov.short_code || ''
                            : '';
                      const isOff = ov?.is_off === 1;
                      return (
                        <td key={d} className="p-0.5 text-center">
                          <input
                            value={displayVal}
                            placeholder={emp.shift_short_code}
                            onChange={(e) =>
                              setDraftCells((prev) => ({
                                ...prev,
                                [key]: e.target.value.toUpperCase(),
                              }))
                            }
                            onBlur={(e) => {
                              if (draftCells[key] !== undefined) {
                                void saveCell(emp.id, dateStr, e.target.value);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                (e.target as HTMLInputElement).blur();
                              }
                            }}
                            style={
                              ov && !isOff && ov.color
                                ? { backgroundColor: `${ov.color}18`, borderColor: `${ov.color}66`, color: ov.color }
                                : undefined
                            }
                            className={`h-7 w-9 rounded-lg border text-center font-mono text-[10px] font-extrabold uppercase outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 ${
                              isOff
                                ? 'border-rose-200 bg-rose-50 text-rose-700'
                                : ov
                                  ? ''
                                  : 'border-transparent bg-slate-50/70 text-slate-400 placeholder:text-slate-300 hover:border-slate-200'
                            }`}
                          />
                        </td>
                      );
                    })}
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
