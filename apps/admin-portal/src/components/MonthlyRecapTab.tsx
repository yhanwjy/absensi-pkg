import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, Download, FileSpreadsheet, Loader2, RefreshCw, Search } from 'lucide-react';
import { type MonthlySummaryRow, formatDurationMinutes } from '@absensi/shared';
import { CustomMonthPicker, CustomSelect } from './CustomControls';
import { EmployeeCalendarModal } from './EmployeeCalendarModal';

interface MonthlyRecapTabProps {
  departments: string[];
  onToast: (msg: string) => void;
}

export function MonthlyRecapTab({ departments, onToast }: MonthlyRecapTabProps) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [department, setDepartment] = useState('ALL');
  const [payrollType, setPayrollType] = useState('ALL');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<MonthlySummaryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [calendarEmpId, setCalendarEmpId] = useState<number | null>(null);

  const handleManualRefresh = async () => {
    setSpinning(true);
    await Promise.all([loadSummary(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ month });
      if (department !== 'ALL') p.set('department', department);
      if (payrollType !== 'ALL') p.set('payroll_type', payrollType);
      const res = await fetch(`/api/attendance/monthly-summary?${p.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setRows(data.rows || []);
    } finally {
      setLoading(false);
    }
  }, [month, department, payrollType]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.nik.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        (r.shift_name || '').toLowerCase().includes(q)
    );
  }, [rows, search]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => {
        acc.present += r.present_days;
        acc.late += r.late_days;
        acc.workMins += r.total_work_minutes;
        acc.otMins += r.approved_overtime_minutes;
        acc.alpha += r.alpha_days;
        return acc;
      },
      { present: 0, late: 0, workMins: 0, otMins: 0, alpha: 0 }
    );
  }, [filteredRows]);

  const handleExportXlsx = async () => {
    try {
      const res = await fetch(`/api/attendance/export-xlsx?month=${month}`);
      if (!res.ok) {
        onToast('Gagal mengunduh laporan Excel');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `laporan-absensi-pkg-${month}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(`Laporan Excel multi-sheet (Rekap + Detail + Lembur) ${month} diunduh`);
    } catch {
      onToast('Gagal mengunduh Excel');
    }
  };

  const handleExportCsv = async () => {
    try {
      const p = new URLSearchParams({ month, export: 'csv' });
      if (department !== 'ALL') p.set('department', department);
      if (payrollType !== 'ALL') p.set('payroll_type', payrollType);
      const res = await fetch(`/api/attendance/monthly-summary?${p.toString()}`);
      if (!res.ok) {
        onToast('Gagal mengunduh CSV rekap bulanan');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rekap-bulanan-${month}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(`Rekap bulanan ${month} diunduh`);
    } catch {
      onToast('Gagal mengunduh CSV');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau NIK..."
              className="w-48 rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs font-medium text-slate-800 outline-none transition focus:border-blue-500 focus:bg-white sm:w-56"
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
            value={payrollType}
            onChange={setPayrollType}
            className="w-40"
            options={[
              { value: 'ALL', label: 'Semua Penggajian' },
              { value: 'BULANAN', label: 'Bulanan' },
              { value: 'HARIAN', label: 'Harian' },
            ]}
          />
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => void handleManualRefresh()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-bold text-slate-800 transition hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-blue-600' : ''}`} />
            Refresh
          </motion.button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-blue-600" />
            CSV
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="button"
            onClick={() => void handleExportXlsx()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-800"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </motion.button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: 'Kehadiran', val: `${totals.present} hr`, color: 'text-slate-900' },
          { label: 'Terlambat', val: `${totals.late}x`, color: 'text-amber-600' },
          { label: 'Jam Kerja', val: formatDurationMinutes(totals.workMins), color: 'text-blue-600' },
          { label: 'Lembur', val: formatDurationMinutes(totals.otMins), color: 'text-emerald-600' },
          { label: 'Alpa', val: `${totals.alpha} hr`, color: 'text-rose-600' },
        ].map((item, i) => (
          <motion.div
            key={item.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.04 }}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div className="text-[11px] font-semibold text-slate-400">{item.label}</div>
            <div className={`font-mono-num mt-1 text-xl font-extrabold ${item.color}`}>
              {item.val}
            </div>
          </motion.div>
        ))}
      </div>

      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/80 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3.5">Karyawan</th>
                <th className="px-4 py-3.5">Penggajian</th>
                <th className="px-5 py-3.5">Shift</th>
                <th className="px-4 py-3.5 text-center">Hadir</th>
                <th className="px-4 py-3.5 text-center">Tepat Waktu</th>
                <th className="px-4 py-3.5 text-center">Terlambat</th>
                <th className="px-4 py-3.5">Total Kerja</th>
                <th className="px-4 py-3.5">Lembur</th>
                <th className="px-4 py-3.5 text-center">Cuti/Izin</th>
                <th className="px-4 py-3.5 text-center">Alpa</th>
                <th className="px-4 py-3.5 text-center">Sisa Cuti</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-5 py-10 text-center text-slate-400">
                    <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-blue-600" />
                    Memuat rekap...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-5 py-10 text-center text-slate-400">
                    {search.trim()
                      ? `Tidak ada karyawan yang cocok dengan "${search.trim()}".`
                      : 'Belum ada data karyawan aktif.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => (
                  <tr key={r.employee_id} className="transition hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => setCalendarEmpId(r.employee_id)}
                        className="group text-left"
                        title="Klik untuk melihat kalender kehadiran bulanan"
                      >
                        <div className="inline-flex items-center gap-1.5 font-bold text-slate-900 group-hover:text-blue-600 group-hover:underline">
                          <span>{r.name}</span>
                          <Calendar className="h-3 w-3 text-slate-400 transition group-hover:text-blue-600" />
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {r.nik} • {r.department}
                        </div>
                      </button>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          r.payroll_type === 'HARIAN'
                            ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                            : r.payroll_type === 'BORONGAN'
                              ? 'bg-purple-50 text-purple-800 ring-1 ring-purple-200'
                              : 'bg-blue-50 text-blue-800 ring-1 ring-blue-200'
                        }`}
                      >
                        {r.payroll_type === 'HARIAN'
                          ? 'Harian'
                          : r.payroll_type === 'BORONGAN'
                            ? 'Borongan'
                            : 'Bulanan'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-medium text-slate-600">{r.shift_name}</td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-bold text-slate-900">
                      {r.present_days}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-semibold text-blue-600">
                      {r.on_time_days}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-semibold text-amber-600">
                      {r.late_days} ({r.total_late_minutes}m)
                    </td>
                    <td className="font-mono-num px-4 py-3.5 font-semibold text-slate-900">
                      {formatDurationMinutes(r.total_work_minutes)}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 font-semibold text-emerald-600">
                      {formatDurationMinutes(r.approved_overtime_minutes)}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-semibold text-sky-600">
                      {r.leave_days}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-bold text-rose-600">
                      {r.alpha_days}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-bold">
                      <span className={(r.leave_balance ?? 0) < 0 ? 'text-rose-600' : 'text-slate-700'}>
                        {r.leave_balance ?? r.leave_quota ?? 12} hr
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <AnimatePresence>
        {calendarEmpId !== null && (
          <EmployeeCalendarModal
            employeeId={calendarEmpId}
            initialMonth={month}
            onClose={() => setCalendarEmpId(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
