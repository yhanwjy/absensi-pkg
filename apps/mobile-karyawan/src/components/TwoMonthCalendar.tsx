import { useMemo, useState } from 'react';
import { AlertCircle, CalendarCheck2 } from 'lucide-react';
import { type AttendanceRecord, type HolidayItem, formatDurationMinutes } from '@absensi/shared';

interface TwoMonthCalendarProps {
  history: AttendanceRecord[];
  workDays?: number;
  workDaysMask?: string;
  holidayWork?: boolean;
  holidays?: HolidayItem[];
  onComplainDate: (dateIso: string) => void;
}

export function TwoMonthCalendar({
  history,
  workDays = 5,
  workDaysMask,
  holidayWork = false,
  holidays = [],
  onComplainDate,
}: TwoMonthCalendarProps) {
  const [monthMode, setMonthMode] = useState<'current' | 'prev'>('current');
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  const recordMap = useMemo(() => {
    const m = new Map<string, AttendanceRecord>();
    for (const r of history) m.set(r.date, r);
    return m;
  }, [history]);

  const holidayMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of holidays) m.set(h.date, h.name);
    return m;
  }, [holidays]);

  const activeWeekdaySet = useMemo(() => {
    if (workDaysMask && workDaysMask.trim()) {
      const nums = workDaysMask
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
      if (nums.length > 0) return new Set(nums);
    }
    return new Set(workDays === 6 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]);
  }, [workDaysMask, workDays]);

  const { year, month, label, cells } = useMemo(() => {
    const base = new Date();
    const target =
      monthMode === 'current'
        ? new Date(base.getFullYear(), base.getMonth(), 1)
        : new Date(base.getFullYear(), base.getMonth() - 1, 1);

    const y = target.getFullYear();
    const m = target.getMonth();
    const lbl = target.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    // Monday=0 .. Sunday=6
    const firstWeekday = (target.getDay() + 6) % 7;

    const list: Array<{ day: number | null; iso: string | null; isWeekend: boolean; holidayName?: string }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      list.push({ day: null, iso: null, isWeekend: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const wd = new Date(y, m, d).getDay();
      const holidayName = holidayMap.get(iso);
      const isOffDay = !activeWeekdaySet.has(wd) || (Boolean(holidayName) && !holidayWork);
      list.push({ day: d, iso, isWeekend: isOffDay, holidayName });
    }
    return { year: y, month: m, label: lbl, cells: list };
  }, [monthMode, activeWeekdaySet, holidayMap, holidayWork]);

  const selectedRecord = selectedDate ? recordMap.get(selectedDate) : undefined;
  const todayIso = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  return (
    <div className="rounded-3xl border border-[#E6E1D6] bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-[#1F1629]">Kalender Kehadiran</div>
          <div className="text-[11px] capitalize text-[#78716C]">
            {label} • {activeWeekdaySet.size} Hari Kerja
          </div>
        </div>
        <div className="inline-flex rounded-xl bg-[#F5F3EE] p-1">
          <button
            onClick={() => {
              setMonthMode('prev');
              const base = new Date();
              const prev = new Date(base.getFullYear(), base.getMonth() - 1, 1);
              setSelectedDate(
                `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}-01`
              );
            }}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
              monthMode === 'prev' ? 'bg-[#1F1629] text-white' : 'text-[#57534E]'
            }`}
          >
            Bulan Lalu
          </button>
          <button
            onClick={() => {
              setMonthMode('current');
              setSelectedDate(todayIso);
            }}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
              monthMode === 'current' ? 'bg-[#1F1629] text-white' : 'text-[#57534E]'
            }`}
          >
            Bulan Ini
          </button>
        </div>
      </div>

      {/* Weekday Headers */}
      <div className="mb-1.5 grid grid-cols-7 text-center text-[10px] font-bold text-[#A8A29E]">
        {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((w) => (
          <div key={w}>{w}</div>
        ))}
      </div>

      {/* Days Grid */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((c, idx) => {
          if (!c.day || !c.iso) {
            return <div key={`empty-${year}-${month}-${idx}`} className="h-8" />;
          }
          const rec = recordMap.get(c.iso);
          const isSelected = selectedDate === c.iso;
          const isFuture = c.iso > todayIso;

          let bgClass = 'bg-[#FAF9F6] text-[#57534E]';
          if (rec) {
            if (rec.overtime_minutes && rec.overtime_minutes > 0) {
              bgClass = 'bg-indigo-600 text-white';
            } else if (rec.status === 'Terlambat') {
              bgClass = 'bg-[#E26D2A] text-white';
            } else {
              bgClass = 'bg-emerald-600 text-white';
            }
          } else if (c.holidayName && !holidayWork) {
            bgClass = 'bg-rose-50/70 text-rose-500';
          } else if (c.isWeekend) {
            bgClass = 'bg-transparent text-[#C4BDB0]';
          } else if (!isFuture) {
            bgClass = 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';
          }

          return (
            <button
              key={c.iso}
              onClick={() => setSelectedDate(c.iso!)}
              className={`font-mono-num flex h-8 items-center justify-center rounded-lg text-[11px] font-bold transition ${bgClass} ${
                isSelected ? 'ring-2 ring-[#1F1629] ring-offset-1' : ''
              }`}
            >
              {c.day}
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[#EFECE4] pt-2.5 text-[10px] text-[#78716C]">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-xs bg-emerald-600" /> Hadir
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-xs bg-[#E26D2A]" /> Terlambat
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-xs bg-indigo-600" /> Lembur
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-xs bg-rose-200" /> Tanpa Ket.
        </span>
      </div>

      {/* Selected Day Detail + Quick Komplain / Koreksi */}
      {selectedDate && (
        <div className="mt-3 rounded-2xl bg-[#FAF9F6] p-3 ring-1 ring-[#EFECE4]">
          <div className="flex items-center justify-between">
            <span className="font-mono-num text-[11px] font-bold text-[#1F1629]">
              {selectedDate}
            </span>
            {selectedRecord ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                <CalendarCheck2 className="h-3 w-3" />
                {selectedRecord.status}
              </span>
            ) : selectedDate && holidayMap.has(selectedDate) ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600">
                <AlertCircle className="h-3 w-3" />
                {holidayMap.get(selectedDate)} ({holidayWork ? 'Masuk' : 'Libur'})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#78716C]">
                <AlertCircle className="h-3 w-3 text-[#E26D2A]" />
                Tidak ada log absen
              </span>
            )}
          </div>

          {selectedRecord ? (
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#57534E]">
              <span className="font-mono-num">
                Masuk: <b>{selectedRecord.clock_in || '-'}</b> • Pulang:{' '}
                <b>{selectedRecord.clock_out || '-'}</b>
              </span>
              <span className="font-mono-num">
                {formatDurationMinutes(selectedRecord.work_minutes)}
              </span>
            </div>
          ) : null}

          {selectedDate <= todayIso && (
            <button
              onClick={() => onComplainDate(selectedDate)}
              className="mt-2.5 w-full rounded-xl border border-[#E6E1D6] bg-white py-1.5 text-[11px] font-bold text-[#1F1629] hover:bg-[#F5F3EE]"
            >
              Ajukan Koreksi / Komplain Tanggal Ini
            </button>
          )}
        </div>
      )}
    </div>
  );
}
