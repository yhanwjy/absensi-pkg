import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { type MonthlySummaryRow, formatDurationMinutes } from '@absensi/shared';

interface MonthlyRecapTabProps {
  departments: string[];
  onToast: (msg: string) => void;
}

export function MonthlyRecapTab({ departments, onToast }: MonthlyRecapTabProps) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [department, setDepartment] = useState('ALL');
  const [rows, setRows] = useState<MonthlySummaryRow[]>([]);
  const [loading, setLoading] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ month });
      if (department !== 'ALL') p.set('department', department);
      const res = await fetch(`/api/attendance/monthly-summary?${p.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setRows(data.rows || []);
    } finally {
      setLoading(false);
    }
  }, [month, department]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const totals = useMemo(() => {
    return rows.reduce(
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
  }, [rows]);

  const handleExportCsv = async () => {
    try {
      const p = new URLSearchParams({ month, export: 'csv' });
      if (department !== 'ALL') p.set('department', department);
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
      onToast(`Rekap bulanan ${month} berhasil diunduh`);
    } catch {
      onToast('Gagal mengunduh CSV');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#E6E1D6] bg-white p-4">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="font-mono-num rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-3 py-2 font-semibold text-[#1C1917]"
          />
          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className="rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-3 py-2 font-semibold text-[#1C1917]"
          >
            <option value="ALL">Semua Departemen</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadSummary()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-3 py-2 font-bold text-[#1F1629] hover:bg-[#EFECE4]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleExportCsv()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F1629] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#312340]"
        >
          <Download className="h-3.5 w-3.5 text-[#E26D2A]" />
          Export Rekap Payroll (.CSV)
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-2xl border border-[#E6E1D6] bg-white p-4">
          <div className="text-[11px] font-semibold text-[#78716C]">Total Kehadiran</div>
          <div className="font-mono-num mt-1 text-xl font-extrabold text-[#1F1629]">
            {totals.present} <span className="text-xs font-medium text-[#78716C]">hari</span>
          </div>
        </div>
        <div className="rounded-2xl border border-[#E6E1D6] bg-white p-4">
          <div className="text-[11px] font-semibold text-[#78716C]">Terlambat</div>
          <div className="font-mono-num mt-1 text-xl font-extrabold text-[#E26D2A]">
            {totals.late} <span className="text-xs font-medium text-[#78716C]">kali</span>
          </div>
        </div>
        <div className="rounded-2xl border border-[#E6E1D6] bg-white p-4">
          <div className="text-[11px] font-semibold text-[#78716C]">Total Jam Kerja</div>
          <div className="font-mono-num mt-1 text-xl font-extrabold text-[#1F1629]">
            {formatDurationMinutes(totals.workMins)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E6E1D6] bg-white p-4">
          <div className="text-[11px] font-semibold text-[#78716C]">Lembur Disetujui</div>
          <div className="font-mono-num mt-1 text-xl font-extrabold text-emerald-700">
            {formatDurationMinutes(totals.otMins)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E6E1D6] bg-white p-4">
          <div className="text-[11px] font-semibold text-[#78716C]">Total Alpa</div>
          <div className="font-mono-num mt-1 text-xl font-extrabold text-rose-700">
            {totals.alpha} <span className="text-xs font-medium text-[#78716C]">hari</span>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-3xl border border-[#E6E1D6] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#EFECE4] bg-[#FAF9F6] text-[10px] font-bold uppercase tracking-wider text-[#78716C]">
                <th className="px-5 py-3.5">Karyawan</th>
                <th className="px-5 py-3.5">Shift</th>
                <th className="px-4 py-3.5 text-center">Hadir</th>
                <th className="px-4 py-3.5 text-center">Tepat Waktu</th>
                <th className="px-4 py-3.5 text-center">Terlambat</th>
                <th className="px-4 py-3.5">Total Kerja</th>
                <th className="px-4 py-3.5">Lembur Disetujui</th>
                <th className="px-4 py-3.5 text-center">Cuti/Izin</th>
                <th className="px-4 py-3.5 text-center">Alpa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F3EE]">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-10 text-center text-[#78716C]">
                    <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[#E26D2A]" />
                    Menghitung rekap bulanan...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-10 text-center text-[#78716C]">
                    Belum ada data karyawan aktif pada filter ini.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.employee_id} className="hover:bg-[#FAF9F6]">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-[#1C1917]">{r.name}</div>
                      <div className="font-mono-num text-[11px] text-[#78716C]">
                        {r.nik} • {r.department}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-medium text-[#57534E]">{r.shift_name}</td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-bold text-[#1F1629]">
                      {r.present_days}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-semibold text-emerald-700">
                      {r.on_time_days}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-semibold text-[#E26D2A]">
                      {r.late_days} ({r.total_late_minutes}m)
                    </td>
                    <td className="font-mono-num px-4 py-3.5 font-semibold text-[#1C1917]">
                      {formatDurationMinutes(r.total_work_minutes)}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 font-semibold text-emerald-700">
                      {formatDurationMinutes(r.approved_overtime_minutes)}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-semibold text-sky-700">
                      {r.leave_days}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-center font-bold text-rose-700">
                      {r.alpha_days}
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
