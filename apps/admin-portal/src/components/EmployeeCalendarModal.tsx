import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  MapPin,
  Timer,
  X,
} from 'lucide-react';
import {
  type AttendanceRecord,
  type HolidayItem,
  type LeaveRequest,
  type OvertimeLog,
  formatDurationMinutes,
  getInitials,
} from '@absensi/shared';

interface CalendarResponse {
  employee: {
    id: number;
    nik: string;
    name: string;
    department: string;
    role: string;
    avatar_color: string;
    face_photo?: string | null;
    shift_name: string;
    start_time: string;
    end_time: string;
    is_flexible: boolean;
  };
  month: string;
  today: string;
  workDaysMask: string;
  holidayWork: boolean;
  holidays: HolidayItem[];
  attendance: AttendanceRecord[];
  requests: LeaveRequest[];
  overtimeLogs: OvertimeLog[];
  summary: {
    expectedDays: number;
    presentDays: number;
    onTimeDays: number;
    lateDays: number;
    totalLateMins: number;
    totalWorkMins: number;
    approvedOtMins: number;
    leaveDays: number;
    alphaDays: number;
    leaveBalance: number;
  };
}

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const DAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Mng'];

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function EmployeeCalendarModal({
  employeeId,
  initialMonth,
  onClose,
}: {
  employeeId: number;
  initialMonth: string;
  onClose: () => void;
}) {
  const [month, setMonth] = useState(initialMonth);
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/attendance/employee-calendar?employee_id=${employeeId}&month=${month}`);
      if (!res.ok) return;
      const json = (await res.json()) as CalendarResponse;
      setData(json);
      // Auto-select latest attendance date in this month, or today if same month, else day 1
      const latestAtt = json.attendance[json.attendance.length - 1]?.date;
      if (latestAtt) {
        setSelectedDate(latestAtt);
      } else if (json.today.startsWith(month)) {
        setSelectedDate(json.today);
      } else {
        setSelectedDate(`${month}-01`);
      }
    } finally {
      setLoading(false);
    }
  }, [employeeId, month]);

  useEffect(() => {
    void load();
  }, [load]);

  const calendarCells = useMemo(() => {
    if (!data) return [];
    const [y, m] = month.split('-').map(Number);
    const totalDays = new Date(y, m, 0).getDate();
    const firstDow = new Date(y, m - 1, 1).getDay(); // 0=Sun..6=Sat
    const leadingBlanks = (firstDow + 6) % 7; // Monday-first

    const attMap = new Map<string, AttendanceRecord>();
    for (const a of data.attendance) attMap.set(a.date, a);

    const holMap = new Map<string, string>();
    for (const h of data.holidays) holMap.set(h.date, h.name);

    const workSet = new Set(
      (data.workDaysMask || '1,2,3,4,5')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n))
    );

    const findLeave = (dateStr: string) =>
      data.requests.find((r) => dateStr >= r.start_date && dateStr <= r.end_date) || null;

    const cells: Array<{
      date: string | null;
      dayNum?: number;
      att?: AttendanceRecord;
      leave?: LeaveRequest | null;
      holidayName?: string | null;
      statusType?: 'hadir' | 'terlambat' | 'cuti' | 'alpa' | 'libur' | 'future';
    }> = [];

    for (let i = 0; i < leadingBlanks; i++) cells.push({ date: null });

    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${month}-${String(day).padStart(2, '0')}`;
      const dow = new Date(y, m - 1, day).getDay();
      const att = attMap.get(dateStr);
      const leave = findLeave(dateStr);
      const holidayName = holMap.get(dateStr) || null;
      const isWorkDay = workSet.has(dow) && (data.holidayWork || !holidayName);

      let statusType: 'hadir' | 'terlambat' | 'cuti' | 'alpa' | 'libur' | 'future' = 'libur';
      if (att) {
        statusType = att.status === 'Terlambat' ? 'terlambat' : 'hadir';
      } else if (leave) {
        statusType = 'cuti';
      } else if (!isWorkDay) {
        statusType = 'libur';
      } else if (dateStr > data.today) {
        statusType = 'future';
      } else {
        statusType = 'alpa';
      }

      cells.push({ date: dateStr, dayNum: day, att, leave, holidayName, statusType });
    }
    return cells;
  }, [data, month]);

  const selectedCell = useMemo(
    () => calendarCells.find((c) => c.date === selectedDate) || null,
    [calendarCells, selectedDate]
  );

  const selectedDayOvertimes = useMemo(
    () => (data?.overtimeLogs || []).filter((o) => o.date === selectedDate),
    [data?.overtimeLogs, selectedDate]
  );

  const [yNum, mNum] = month.split('-').map(Number);
  const monthLabel = `${MONTH_NAMES_ID[(mNum || 1) - 1]} ${yNum}`;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-xs"
    >
      <motion.div
        initial={{ scale: 0.95, y: 12 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.95, y: 12 }}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-6 py-4">
          <div className="flex items-center gap-3">
            {data?.employee.face_photo ? (
              <img
                src={data.employee.face_photo}
                alt={data.employee.name}
                className="h-11 w-11 rounded-2xl object-cover ring-1 ring-slate-200"
              />
            ) : (
              <div
                className="flex h-11 w-11 items-center justify-center rounded-2xl text-xs font-extrabold text-white"
                style={{ backgroundColor: data?.employee.avatar_color || '#0F172A' }}
              >
                {getInitials(data?.employee.name || 'K')}
              </div>
            )}
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {data?.employee.name || 'Memuat...'}
              </h3>
              <p className="font-mono-num text-xs text-slate-500">
                {data?.employee.nik} • {data?.employee.department} • {data?.employee.shift_name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                title="Bulan Sebelumnya"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[120px] text-center text-xs font-bold text-slate-900">
                {monthLabel}
              </span>
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                title="Bulan Berikutnya"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading && !data ? (
            <div className="flex flex-col items-center justify-center py-16 text-xs text-slate-400">
              <Loader2 className="mb-2 h-6 w-6 animate-spin text-blue-600" />
              Memuat kalender kehadiran...
            </div>
          ) : data ? (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {[
                  { label: 'Hadir', val: `${data.summary.presentDays} hr`, cls: 'text-emerald-700 bg-emerald-50 border-emerald-100' },
                  { label: 'Tepat Waktu', val: `${data.summary.onTimeDays} hr`, cls: 'text-blue-700 bg-blue-50 border-blue-100' },
                  { label: 'Terlambat', val: `${data.summary.lateDays}x`, cls: 'text-amber-700 bg-amber-50 border-amber-100' },
                  { label: 'Cuti/Izin', val: `${data.summary.leaveDays} hr`, cls: 'text-sky-700 bg-sky-50 border-sky-100' },
                  { label: 'Alpa', val: `${data.summary.alphaDays} hr`, cls: 'text-rose-700 bg-rose-50 border-rose-100' },
                  { label: 'Lembur', val: formatDurationMinutes(data.summary.approvedOtMins), cls: 'text-indigo-700 bg-indigo-50 border-indigo-100' },
                ].map((s) => (
                  <div key={s.label} className={`rounded-2xl border px-3 py-2 text-center ${s.cls}`}>
                    <div className="text-[10px] font-semibold opacity-75">{s.label}</div>
                    <div className="font-mono-num mt-0.5 text-sm font-extrabold">{s.val}</div>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
                {/* Calendar Grid */}
                <div className="rounded-2xl border border-slate-200 p-3.5">
                  <div className="mb-2 grid grid-cols-7 gap-1.5 text-center text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {DAY_HEADERS.map((d) => (
                      <div key={d} className="py-1">
                        {d}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {calendarCells.map((cell, idx) => {
                      if (!cell.date) {
                        return <div key={`blank-${idx}`} className="h-14 rounded-xl bg-slate-50/40" />;
                      }
                      const isSelected = cell.date === selectedDate;
                      const styleMap: Record<string, string> = {
                        hadir: 'border-emerald-200 bg-emerald-50/80 text-emerald-900',
                        terlambat: 'border-amber-200 bg-amber-50/90 text-amber-900',
                        cuti: 'border-sky-200 bg-sky-50/80 text-sky-900',
                        alpa: 'border-rose-200 bg-rose-50/80 text-rose-900',
                        libur: 'border-slate-100 bg-slate-50 text-slate-400',
                        future: 'border-slate-100 bg-white text-slate-400',
                      };
                      const cls = styleMap[cell.statusType || 'libur'];
                      return (
                        <motion.button
                          key={cell.date}
                          type="button"
                          whileHover={{ scale: 1.03 }}
                          whileTap={{ scale: 0.96 }}
                          onClick={() => setSelectedDate(cell.date)}
                          className={`flex h-14 flex-col items-start justify-between rounded-xl border p-1.5 text-left transition ${cls} ${
                            isSelected ? 'ring-2 ring-blue-600 ring-offset-1' : 'hover:brightness-95'
                          }`}
                        >
                          <span className="font-mono-num text-[11px] font-extrabold">{cell.dayNum}</span>
                          <span className="w-full truncate font-mono-num text-[9px] font-bold leading-tight">
                            {cell.att
                              ? `${(cell.att.clock_in || '').slice(0, 5)}${cell.att.clock_out ? `–${cell.att.clock_out.slice(0, 5)}` : ''}`
                              : cell.leave
                                ? cell.leave.type
                                : cell.holidayName
                                  ? 'Libur'
                                  : cell.statusType === 'alpa'
                                    ? 'Alpa'
                                    : cell.statusType === 'libur'
                                      ? 'Off'
                                      : ''}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>

                  {/* Legend */}
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-[10px] font-semibold text-slate-500">
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> Hadir</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Terlambat</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-sky-400" /> Cuti/Izin</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> Alpa</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-slate-200" /> Libur/Off</span>
                  </div>
                </div>

                {/* Selected Day Detail Panel */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
                    <Calendar className="h-4 w-4 text-blue-600" />
                    <div>
                      <div className="font-bold text-slate-900">Detail Tanggal</div>
                      <div className="font-mono-num text-[11px] text-slate-500">{selectedDate || '-'}</div>
                    </div>
                  </div>

                  {!selectedCell ? (
                    <div className="py-8 text-center text-slate-400">Klik tanggal di kalender</div>
                  ) : selectedCell.att ? (
                    <div className="mt-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Status</span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            selectedCell.att.status === 'Terlambat'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {selectedCell.att.status}
                          {selectedCell.att.late_minutes > 0 ? ` (+${selectedCell.att.late_minutes}m)` : ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                          <div className="text-[10px] text-slate-400">Jam Masuk</div>
                          <div className="font-mono-num mt-0.5 text-sm font-extrabold text-slate-900">
                            {selectedCell.att.clock_in || '--:--'}
                          </div>
                        </div>
                        <div className="rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                          <div className="text-[10px] text-slate-400">Jam Pulang</div>
                          <div className="font-mono-num mt-0.5 text-sm font-extrabold text-slate-900">
                            {selectedCell.att.clock_out || '--:--'}
                          </div>
                        </div>
                      </div>
                      <div className="space-y-1.5 rounded-xl bg-white p-3 ring-1 ring-slate-200 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1 text-slate-500"><Clock className="h-3 w-3" /> Durasi Kerja</span>
                          <span className="font-mono-num font-bold text-slate-800">
                            {formatDurationMinutes(selectedCell.att.work_minutes || 0)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Mode / Metode</span>
                          <span className="font-semibold text-slate-700">
                            {selectedCell.att.work_mode} • {selectedCell.att.method_in || '-'}
                          </span>
                        </div>
                        {selectedCell.att.location_in && (
                          <div className="flex items-start justify-between gap-2">
                            <span className="flex shrink-0 items-center gap-1 text-slate-500"><MapPin className="h-3 w-3" /> Lokasi</span>
                            <span className="text-right font-medium text-slate-700">{selectedCell.att.location_in}</span>
                          </div>
                        )}
                        {selectedCell.att.notes && (
                          <div className="border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
                            Catatan: {selectedCell.att.notes}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : selectedCell.leave ? (
                    <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sky-900">
                      <div className="font-bold">{selectedCell.leave.type} (Disetujui)</div>
                      <p className="mt-1 text-[11px]">{selectedCell.leave.reason}</p>
                      <p className="font-mono-num mt-1 text-[10px] opacity-75">
                        {selectedCell.leave.start_date} s/d {selectedCell.leave.end_date}
                      </p>
                    </div>
                  ) : selectedCell.holidayName ? (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-slate-700">
                      <div className="font-bold">Tanggal Merah</div>
                      <p className="mt-0.5 text-[11px] text-slate-500">{selectedCell.holidayName}</p>
                    </div>
                  ) : selectedCell.statusType === 'alpa' ? (
                    <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800">
                      <div className="font-bold">Alpa / Tanpa Keterangan</div>
                      <p className="mt-0.5 text-[11px]">Tidak ada catatan absensi maupun izin/cuti pada hari kerja ini.</p>
                    </div>
                  ) : (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-slate-500">
                      {selectedCell.statusType === 'future'
                        ? 'Tanggal belum berlangsung.'
                        : 'Hari libur mingguan sesuai jadwal shift.'}
                    </div>
                  )}

                  {selectedDayOvertimes.length > 0 && (
                    <div className="mt-3 space-y-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
                      <div className="flex items-center gap-1 text-[11px] font-bold text-indigo-900">
                        <Timer className="h-3.5 w-3.5" /> Lembur Tanggal Ini
                      </div>
                      {selectedDayOvertimes.map((ot) => (
                        <div key={ot.id} className="text-[11px] text-indigo-800">
                          <span className="font-mono-num font-bold">
                            {ot.start_time}–{ot.end_time || '-'} ({formatDurationMinutes(ot.duration_minutes)})
                          </span>
                          <div className="text-[10px] opacity-80">{ot.task_description}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </motion.div>
    </motion.div>
  );
}
