import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanFace,
  Search,
} from 'lucide-react';
import {
  type AttendanceRecord,
  formatDurationMinutes,
  formatIndonesianDate,
  getInitials,
} from '@absensi/shared';
import { CustomDateRangePicker, CustomSelect } from './CustomControls';

export interface AttendanceExportFilterParams {
  startDate: string;
  endDate: string;
  department: string;
  status: string;
  method: string;
  workMode: string;
  clockOutState: string;
  search: string;
}

interface PaginatedAttendanceResponse {
  rows: AttendanceRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  stats?: {
    lateCount: number;
    openCount: number;
  };
}

interface AttendanceDataTabProps {
  departments: string[];
  refreshSignal: number;
  onOpenManual: () => void;
  onOpenFaceCheck: (attendanceId: number) => void;
  onEditRecord: (record: AttendanceRecord) => void;
  onExportCsv: (filters: AttendanceExportFilterParams) => void;
  onExportXlsx: (filters: AttendanceExportFilterParams) => void;
}

type MasaPreset = 'all' | 'today' | '7d' | '30d' | 'custom';

function getPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push('ellipsis');
  for (let i = left; i <= right; i++) pages.push(i);
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

function formatMethodLabel(method?: string | null) {
  if (method === 'MOBILE_GPS_PHOTO') return 'GPS & Foto HP';
  if (method === 'MANUAL_HR') return 'Input Manual HR';
  if (method === 'TERMINAL_FACE') return 'Terminal Wajah';
  return method || '—';
}

export function AttendanceDataTab({
  departments,
  refreshSignal,
  onOpenManual,
  onOpenFaceCheck,
  onEditRecord,
  onExportCsv,
  onExportXlsx,
}: AttendanceDataTabProps) {
  const [preset, setPreset] = useState<MasaPreset>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [workModeFilter, setWorkModeFilter] = useState('ALL');
  const [clockOutFilter, setClockOutFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [data, setData] = useState<PaginatedAttendanceResponse>({
    rows: [],
    total: 0,
    page: 1,
    pageSize: 25,
    totalPages: 1,
    stats: { lateCount: 0, openCount: 0 },
  });
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);

  // Debounce search typing to avoid rapid API calls per keystroke
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 220);
    return () => clearTimeout(t);
  }, [search]);

  // Reset to page 1 whenever any filter changes
  useEffect(() => {
    setPage(1);
  }, [startDate, endDate, debouncedSearch, deptFilter, statusFilter, methodFilter, workModeFilter, clockOutFilter, pageSize]);

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({
        paginated: '1',
        page: String(page),
        pageSize: String(pageSize),
      });
      if (startDate) p.set('start_date', startDate);
      if (endDate) p.set('end_date', endDate);
      if (deptFilter !== 'ALL') p.set('department', deptFilter);
      if (statusFilter !== 'ALL') p.set('status', statusFilter);
      if (methodFilter !== 'ALL') p.set('method', methodFilter);
      if (workModeFilter !== 'ALL') p.set('work_mode', workModeFilter);
      if (clockOutFilter !== 'ALL') p.set('clock_out_state', clockOutFilter);
      if (debouncedSearch) p.set('search', debouncedSearch);

      const res = await fetch(`/api/attendance?${p.toString()}`);
      if (!res.ok) return;
      const json = (await res.json()) as PaginatedAttendanceResponse;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, startDate, endDate, deptFilter, statusFilter, methodFilter, workModeFilter, clockOutFilter, debouncedSearch]);

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance, refreshSignal]);

  const applyMasaPreset = (nextPreset: 'all' | 'today' | '7d' | '30d') => {
    const today = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    setPreset(nextPreset);
    if (nextPreset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (nextPreset === 'today') {
      const s = fmt(today);
      setStartDate(s);
      setEndDate(s);
    } else if (nextPreset === '7d') {
      const prev = new Date(Date.now() - 6 * 86400000);
      setStartDate(fmt(prev));
      setEndDate(fmt(today));
    } else {
      const prev = new Date(Date.now() - 29 * 86400000);
      setStartDate(fmt(prev));
      setEndDate(fmt(today));
    }
  };

  const hasActiveFilters = Boolean(
    startDate ||
      endDate ||
      search.trim() ||
      deptFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      methodFilter !== 'ALL' ||
      workModeFilter !== 'ALL' ||
      clockOutFilter !== 'ALL'
  );

  const resetAllFilters = () => {
    setPreset('all');
    setStartDate('');
    setEndDate('');
    setSearch('');
    setDebouncedSearch('');
    setDeptFilter('ALL');
    setStatusFilter('ALL');
    setMethodFilter('ALL');
    setWorkModeFilter('ALL');
    setClockOutFilter('ALL');
    setPage(1);
  };

  const handleManualRefresh = async () => {
    setSpinning(true);
    await Promise.all([loadAttendance(), new Promise((r) => setTimeout(r, 500))]);
    setSpinning(false);
  };

  const currentFilters: AttendanceExportFilterParams = useMemo(
    () => ({
      startDate,
      endDate,
      department: deptFilter,
      status: statusFilter,
      method: methodFilter,
      workMode: workModeFilter,
      clockOutState: clockOutFilter,
      search: debouncedSearch,
    }),
    [startDate, endDate, deptFilter, statusFilter, methodFilter, workModeFilter, clockOutFilter, debouncedSearch]
  );

  const rows = data.rows || [];
  const total = Number(data.total || 0);
  const currentPage = Number(data.page || 1);
  const totalPages = Math.max(1, Number(data.totalPages || 1));
  const startIdx = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endIdx = Math.min(total, currentPage * pageSize);
  const pageButtons = getPageNumbers(currentPage, totalPages);

  return (
    <motion.div
      key="attendance"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className="space-y-4"
    >
      {/* Toolbar Masa Absen & Filter Data */}
      <div className="rounded-3xl border border-[#E2E8F0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#0F172A]">Masa Absen:</span>
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'today', label: 'Hari Ini' },
                { id: '7d', label: '7 Hari' },
                { id: '30d', label: '30 Hari' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyMasaPreset(p.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  preset === p.id
                    ? 'bg-[#0F172A] text-white'
                    : 'border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-slate-200/60'
                }`}
              >
                {p.label}
              </button>
            ))}
            <CustomDateRangePicker
              startDate={startDate}
              endDate={endDate}
              onChange={(s, e) => {
                setPreset(s || e ? 'custom' : 'all');
                setStartDate(s);
                setEndDate(e);
              }}
              placeholder="Rentang tanggal"
              className="w-52"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => void handleManualRefresh()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition hover:bg-slate-200/60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-blue-600' : ''}`} />
              Refresh
            </motion.button>
            <button
              type="button"
              onClick={onOpenManual}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <Plus className="h-3.5 w-3.5 text-blue-600" />
              Input Manual
            </button>
            <button
              type="button"
              onClick={() => onExportCsv(currentFilters)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <Download className="h-3.5 w-3.5 text-[#2563EB]" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => onExportXlsx(currentFilters)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        {/* Baris Filter Data */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NIK, atau departemen..."
              className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-2 pl-8 pr-3 text-xs font-medium text-[#0F172A] outline-none transition focus:border-blue-500 focus:bg-white"
            />
          </div>

          <CustomSelect
            value={deptFilter}
            onChange={setDeptFilter}
            className="w-44"
            options={departments.map((d) => ({
              value: d,
              label: d === 'ALL' ? 'Semua Departemen' : d,
            }))}
          />

          <CustomSelect
            value={statusFilter}
            onChange={setStatusFilter}
            className="w-36"
            options={[
              { value: 'ALL', label: 'Semua Status' },
              { value: 'Hadir', label: 'Hadir' },
              { value: 'Terlambat', label: 'Terlambat' },
            ]}
          />

          <CustomSelect
            value={methodFilter}
            onChange={setMethodFilter}
            className="w-40"
            options={[
              { value: 'ALL', label: 'Semua Metode' },
              { value: 'TERMINAL_FACE', label: 'Terminal Wajah' },
              { value: 'MOBILE_GPS_PHOTO', label: 'GPS & Foto HP' },
              { value: 'MANUAL_HR', label: 'Input Manual HR' },
            ]}
          />

          <CustomSelect
            value={workModeFilter}
            onChange={setWorkModeFilter}
            className="w-32"
            options={[
              { value: 'ALL', label: 'Semua Mode' },
              { value: 'WFO', label: 'WFO' },
              { value: 'WFH', label: 'WFH' },
              { value: 'WFA', label: 'WFA' },
            ]}
          />

          <CustomSelect
            value={clockOutFilter}
            onChange={setClockOutFilter}
            className="w-40"
            options={[
              { value: 'ALL', label: 'Semua Jam Pulang' },
              { value: 'CLOSED', label: 'Sudah Pulang' },
              { value: 'OPEN', label: 'Belum Pulang' },
            ]}
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
        </div>

        {/* Ringkasan Statistik Filter */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-num rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              Total: {total} data
            </span>
            <span className="font-mono-num rounded-lg bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">
              Terlambat: {data.stats?.lateCount ?? 0}
            </span>
            <span className="font-mono-num rounded-lg bg-rose-50 px-2.5 py-1 font-semibold text-rose-700">
              Belum Pulang: {data.stats?.openCount ?? 0}
            </span>
          </div>
          <span className="font-mono-num text-slate-500">
            Halaman {currentPage} / {totalPages}
          </span>
        </div>
      </div>

      {/* Tabel Data Absen Standar */}
      <div className="overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3.5">Tanggal</th>
                <th className="px-4 py-3.5">Karyawan</th>
                <th className="px-4 py-3.5">Shift &amp; Verifikasi</th>
                <th className="px-4 py-3.5">Masuk</th>
                <th className="px-4 py-3.5">Pulang</th>
                <th className="px-4 py-3.5">Durasi</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-500">
                    <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-blue-600" />
                    Memuat data absensi...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-500">
                    <Calendar className="mx-auto mb-2 h-7 w-7 text-slate-300" />
                    <div className="font-semibold text-slate-700">Tidak ada data absensi sesuai filter.</div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="mt-2 inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset semua filter
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="font-mono-num whitespace-nowrap px-4 py-3.5 text-slate-700">
                      <div className="font-semibold text-slate-900">{formatIndonesianDate(row.date)}</div>
                      {row.shift_name && (
                        <div className="text-[10px] font-medium text-slate-400">{row.shift_name}</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        {row.selfie_in ? (
                          <img
                            src={row.selfie_in}
                            alt={row.name}
                            className="h-8 w-8 rounded-full object-cover ring-1 ring-[#E2E8F0]"
                          />
                        ) : (
                          <div
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                            style={{ backgroundColor: row.avatar_color || '#0F172A' }}
                          >
                            {getInitials(row.name || 'K')}
                          </div>
                        )}
                        <div>
                          <div className="font-bold text-slate-900">{row.name}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">
                            {row.nik} • {row.department}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                          {row.work_mode || 'WFO'}
                        </span>
                        {row.face_confidence ? (
                          <span className="font-mono-num rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                            Wajah {row.face_confidence}%
                          </span>
                        ) : row.method_in === 'MOBILE_GPS_PHOTO' ? (
                          <span className="font-mono-num rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800 ring-1 ring-sky-200">
                            GPS Foto ({row.distance_meters ?? 0}m)
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                            {formatMethodLabel(row.method_in)}
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num mt-0.5 max-w-[220px] truncate text-[10px] text-slate-400">
                        {row.gps_guard_status === 'VERIFIED_GPS'
                          ? `${row.location_in || 'GPS'} • Anti-Fake OK`
                          : row.location_in || formatMethodLabel(row.method_in)}
                      </div>
                    </td>
                    <td className="font-mono-num whitespace-nowrap px-4 py-3.5 font-bold text-slate-900">
                      {row.clock_in || '—'}
                    </td>
                    <td className="font-mono-num whitespace-nowrap px-4 py-3.5 font-semibold text-slate-600">
                      {row.clock_out ? (
                        row.clock_out
                      ) : (
                        <span className="inline-flex rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                          Belum Pulang
                        </span>
                      )}
                    </td>
                    <td className="font-mono-num whitespace-nowrap px-4 py-3.5 text-slate-600">
                      {row.clock_out ? formatDurationMinutes(row.work_minutes) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${
                          row.status === 'Terlambat'
                            ? 'bg-amber-50 text-amber-800 ring-amber-200'
                            : 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                        }`}
                      >
                        {row.status}
                        {row.late_minutes > 0 ? ` (${row.late_minutes}m)` : ''}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenFaceCheck(row.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A] hover:bg-slate-200/60"
                        >
                          <ScanFace className="h-3 w-3 text-[#2563EB]" />
                          Cek Wajah
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditRecord({ ...row })}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-[#F8FAFC]"
                        >
                          <Edit3 className="h-3 w-3" />
                          Koreksi
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar: Prev / Page Numbers / Next + Per Halaman */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC]/80 px-5 py-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono-num text-slate-600">
              Menampilkan <b className="text-slate-900">{startIdx}–{endIdx}</b> dari{' '}
              <b className="text-slate-900">{total}</b> data
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">Per halaman:</span>
              <CustomSelect
                value={String(pageSize)}
                onChange={(val) => setPageSize(Number(val) || 25)}
                className="w-24"
                buttonClassName="!py-1 !text-xs"
                options={[
                  { value: '15', label: '15' },
                  { value: '25', label: '25' },
                  { value: '50', label: '50' },
                  { value: '100', label: '100' },
                ]}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>

            <div className="hidden items-center gap-1 sm:flex">
              {pageButtons.map((item, idx) =>
                item === 'ellipsis' ? (
                  <span key={`e-${idx}`} className="px-1.5 text-slate-400">
                    ...
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    disabled={loading}
                    onClick={() => setPage(item)}
                    className={`font-mono-num min-w-[32px] rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                      item === currentPage
                        ? 'bg-[#0F172A] text-white'
                        : 'border border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {item}
                  </button>
                )
              )}
            </div>

            <span className="font-mono-num px-2 font-semibold text-slate-600 sm:hidden">
              {currentPage} / {totalPages}
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
