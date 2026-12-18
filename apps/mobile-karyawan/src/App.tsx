import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  CalendarPlus,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Home,
  KeyRound,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  ScanFace,
  Send,
  ShieldCheck,
  Timer,
  User,
  X,
} from 'lucide-react';
import {
  type Employee,
  type EmployeeBundle,
  formatDurationMinutes,
  formatIndonesianDate,
  getAuthToken,
  getInitials,
  onApiUnauthorized,
  setAuthToken,
  useFastQuery,
  useRealtimeEvents,
} from '@absensi/shared';
import MobileShell from './components/MobileShell';
import LoginView from './pages/LoginView';
import { TwoMonthCalendar } from './components/TwoMonthCalendar';
import { MobileGpsClockModal } from './components/MobileGpsClockModal';
import { MobileDatePicker, MobileSelect } from './components/MobileControls';

type MobileTab = 'home' | 'history' | 'overtime' | 'leave' | 'profile';
type MasaFilter = '30d' | '60d' | 'all';

export default function App() {
  const [employee, setEmployee] = useState<Employee | null>(() => {
    try {
      if (!getAuthToken()) return null;
      const saved = localStorage.getItem('pkg_mobile_user');
      return saved ? (JSON.parse(saved) as Employee) : null;
    } catch {
      return null;
    }
  });
  const [pinForm, setPinForm] = useState({ currentPin: '', newPin: '', confirmPin: '' });
  const [pinBusy, setPinBusy] = useState(false);

  const [tab, setTab] = useState<MobileTab>('home');
  const [masaFilter, setMasaFilter] = useState<MasaFilter>('60d');
  const [now, setNow] = useState(() => new Date());
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Bottom Sheets: Leave/Koreksi Request & Overtime Request
  const [showLeaveSheet, setShowLeaveSheet] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    type: 'Cuti Tahunan',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  const [showOtSheet, setShowOtSheet] = useState(false);
  const [otForm, setOtForm] = useState({
    employee_id: '',
    date: new Date().toISOString().slice(0, 10),
    start_time: '18:00',
    end_time: '20:30',
    task_description: '',
  });

  const { connected } = useRealtimeEvents('');

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const bundleKey = employee ? `bundle:${employee.id}` : null;
  const bundleUrl = employee ? `/api/employee/bundle/${employee.id}` : null;
  const { data: bundle, refresh: refreshBundle } = useFastQuery<EmployeeBundle>(
    bundleKey,
    bundleUrl
  );

  useEffect(() => {
    if (bundle?.employee) {
      setEmployee(bundle.employee);
      localStorage.setItem('pkg_mobile_user', JSON.stringify(bundle.employee));
    }
  }, [bundle?.employee]);

  const showNotice = (ok: boolean, text: string) => {
    setBanner({ ok, text });
    setTimeout(() => setBanner((b) => (b?.text === text ? null : b)), 3400);
  };

  const handleLogin = (emp: Employee) => {
    localStorage.setItem('pkg_mobile_user', JSON.stringify(emp));
    setEmployee(emp);
    setTab('home');
  };

  const handleLogout = () => {
    setAuthToken(null);
    localStorage.removeItem('pkg_mobile_user');
    setEmployee(null);
  };

  useEffect(() => {
    return onApiUnauthorized(() => {
      setAuthToken(null);
      localStorage.removeItem('pkg_mobile_user');
      setEmployee(null);
    });
  }, []);

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinForm.newPin.trim().length < 4) {
      showNotice(false, 'PIN baru minimal 4 karakter');
      return;
    }
    if (pinForm.newPin.trim() !== pinForm.confirmPin.trim()) {
      showNotice(false, 'Konfirmasi PIN baru tidak cocok');
      return;
    }
    setPinBusy(true);
    try {
      const res = await fetch('/api/auth/change-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPin: pinForm.currentPin.trim(),
          newPin: pinForm.newPin.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showNotice(false, data.error || 'Gagal mengubah PIN');
        return;
      }
      setPinForm({ currentPin: '', newPin: '', confirmPin: '' });
      showNotice(true, 'PIN pribadi berhasil diperbarui');
    } finally {
      setPinBusy(false);
    }
  };

  const handleComplainDate = (dateIso: string) => {
    setLeaveForm({
      type: 'Koreksi Absen',
      start_date: dateIso,
      end_date: dateIso,
      reason: `Komplain / koreksi data absensi tanggal ${dateIso}: `,
    });
    setShowLeaveSheet(true);
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee || !leaveForm.reason.trim()) return;
    setShowLeaveSheet(false);
    await fetch('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employee_id: employee.id, ...leaveForm }),
    });
    setLeaveForm((f) => ({ ...f, reason: '' }));
    showNotice(true, 'Pengajuan dikirim ke Portal HR');
    void refreshBundle();
  };

  const activeEmpRole = bundle?.employee?.system_role || employee?.system_role || 'USER';
  const canInputOvertime =
    activeEmpRole === 'ATASAN' || activeEmpRole === 'HR_ADMIN' || activeEmpRole === 'SUPER_ADMIN';

  const { data: teamEmployees = [] } = useFastQuery<
    Array<{ id: number; nik: string; name: string; department: string; role: string }>
  >(
    canInputOvertime && employee ? `ot:team-emps:${employee.id}` : null,
    canInputOvertime && employee ? '/api/overtime/team-employees' : null
  );

  const { data: teamOvertimeLogs = [], refresh: refreshTeamOt } = useFastQuery<EmployeeBundle['overtimeLogs']>(
    canInputOvertime && employee ? `ot:team-logs:${employee.id}` : null,
    canInputOvertime && employee ? '/api/overtime' : null
  );

  const handleSubmitOvertime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee || !canInputOvertime || !otForm.task_description.trim()) return;
    const targetEmpId = Number(otForm.employee_id || employee.id);
    const res = await fetch('/api/overtime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employee_id: targetEmpId,
        date: otForm.date,
        start_time: otForm.start_time,
        end_time: otForm.end_time,
        task_description: otForm.task_description.trim(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showNotice(false, data.error || 'Gagal menyimpan data lembur');
      return;
    }
    setShowOtSheet(false);
    setOtForm((f) => ({ ...f, task_description: '' }));
    showNotice(true, 'Data lembur tim berhasil dikirim');
    void refreshBundle();
    void refreshTeamOt();
  };

  const filteredHistory = useMemo(() => {
    const list = bundle?.history || [];
    if (masaFilter === 'all') return list;
    const days = masaFilter === '30d' ? 30 : 60;
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    return list.filter((h) => h.date >= cutoff);
  }, [bundle?.history, masaFilter]);

  const rec = bundle?.todayRecord;
  const openLock = bundle?.unclosedLock || null;
  const isOverdueLocked = Boolean(openLock?.is_locked_20h);
  const hasOpenShift = Boolean((rec?.clock_in && !rec?.clock_out) || (openLock && !openLock.is_locked_20h));
  const summary = bundle?.summary;
  const activeEmp = bundle?.employee || employee;
  const canUseMobileGps =
    activeEmp?.attendance_mode === 'MOBILE_GPS' || activeEmp?.attendance_mode === 'BOTH';
  const [showGpsClockModal, setShowGpsClockModal] = useState(false);

  const todayRule = useMemo(() => {
    if (!employee) return null;
    const wd = now.getDay();
    return (
      employee.rules?.find((r) => r.days.includes(wd)) ||
      employee.rules?.[0] || {
        days: [1, 2, 3, 4, 5],
        is_flexible: Boolean(employee.is_flexible),
        start_time: employee.start_time || '08:30',
        end_time: employee.end_time || '17:30',
        grace_minutes: employee.grace_minutes || 15,
        duration_minutes: employee.required_work_minutes || 480,
      }
    );
  }, [employee, now]);

  const shiftTargetPct = useMemo(() => {
    if (!rec?.clock_in) return 0;
    if (rec.clock_out) return 100;
    const [h, m] = rec.clock_in.split(':').map(Number);
    const startMins = h * 60 + m;
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const elapsed = Math.max(0, nowMins - startMins);
    const targetDur = Math.max(30, Number(todayRule?.duration_minutes || 480));
    return Math.min(100, Math.round((elapsed / targetDur) * 100));
  }, [rec?.clock_in, rec?.clock_out, now, todayRule?.duration_minutes]);

  const flexCheckoutLabel = useMemo(() => {
    if (!todayRule?.is_flexible) return `Pulang ≥ ${todayRule?.end_time || employee?.end_time || '17:30'}`;
    const req = Math.max(30, Number(todayRule.duration_minutes || 480));
    if (!rec?.clock_in) {
      const h = Math.floor(req / 60);
      const m = req % 60;
      return `Wajib ${m > 0 ? `${h}j ${m}m` : `${h} jam`}`;
    }
    const [ih, im] = rec.clock_in.slice(0, 5).split(':').map(Number);
    const target = (ih * 60 + im + req) % 1440;
    return `Pulang ≥ ${String(Math.floor(target / 60)).padStart(2, '0')}:${String(target % 60).padStart(2, '0')}`;
  }, [todayRule, employee?.end_time, rec?.clock_in]);

  const navItems: Array<{ id: MobileTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Beranda', icon: Home },
    { id: 'history', label: 'Absensi', icon: History },
    { id: 'overtime', label: 'Lemburan', icon: Timer },
    { id: 'leave', label: 'Cuti/Izin', icon: FileText },
    { id: 'profile', label: 'Profil', icon: User },
  ];

  return (
    <MobileShell sseConnected={connected}>
      {!employee ? (
        <LoginView onLogin={handleLogin} />
      ) : (
        <>
          <AnimatePresence>
            {banner && (
              <motion.div
                initial={{ opacity: 0, y: -12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className={`absolute inset-x-4 top-2 z-40 flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold shadow-lg ${
                  banner.ok
                    ? 'border-[#E2E8F0] bg-white text-[#0F172A]'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span className="flex-1">{banner.text}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex-1 overflow-y-auto px-4 pb-24 pt-2 no-scrollbar">
            <AnimatePresence mode="wait">
              {/* BERANDA */}
              {tab === 'home' && (
                <motion.div
                  key="home"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-4"
                >
                  {/* Header Greeting */}
                  <div className="flex items-center justify-between pt-1">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                        {employee.department}
                      </p>
                      <h2 className="font-serif-display text-2xl text-[#0F172A]">
                        Halo, {employee.name.split(' ')[0]}
                      </h2>
                    </div>
                    <button onClick={() => setTab('profile')} className="shrink-0">
                      {employee.face_photo ? (
                        <img
                          src={employee.face_photo}
                          alt={employee.name}
                          className="h-11 w-11 rounded-2xl object-cover ring-2 ring-[#2563EB]/40"
                        />
                      ) : (
                        <div
                          className="flex h-11 w-11 items-center justify-center rounded-2xl text-xs font-bold text-white"
                          style={{ backgroundColor: employee.avatar_color }}
                        >
                          {getInitials(employee.name)}
                        </div>
                      )}
                    </button>
                  </div>

                  {/* Read-Only Today's Terminal Attendance Card */}
                  <div className="rounded-3xl bg-[#0F172A] p-5 text-[#F8FAFC]">
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-[#2563EB]">
                          {todayRule?.is_flexible
                            ? `Mode Fleksibel • Wajib ${Math.floor((todayRule.duration_minutes || 480) / 60)}j${(todayRule.duration_minutes || 480) % 60 ? ` ${(todayRule.duration_minutes || 480) % 60}m` : ''}`
                            : `Shift ${todayRule?.start_time || employee.start_time || '08:30'}–${todayRule?.end_time || employee.end_time || '17:30'}`}
                        </span>
                        <div className="font-mono-num mt-1 text-3xl font-bold tracking-tight text-white">
                          {now.toLocaleTimeString('id-ID', { hour12: false })}
                        </div>
                        <p className="mt-0.5 text-[11px] text-white/60">
                          {now.toLocaleDateString('id-ID', {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </p>
                      </div>

                      <div className="relative inline-flex h-16 w-16 items-center justify-center">
                        <svg width="64" height="64" className="-rotate-90">
                          <circle
                            cx="32"
                            cy="32"
                            r="26"
                            fill="none"
                            stroke="rgba(255,255,255,0.12)"
                            strokeWidth="5"
                          />
                          <circle
                            cx="32"
                            cy="32"
                            r="26"
                            fill="none"
                            stroke="#2563EB"
                            strokeWidth="5"
                            strokeLinecap="round"
                            strokeDasharray={163.36}
                            strokeDashoffset={163.36 - (shiftTargetPct / 100) * 163.36}
                          />
                        </svg>
                        <span className="font-mono-num absolute text-[11px] font-bold text-white">
                          {shiftTargetPct}%
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <div className="rounded-2xl bg-white/[0.07] p-3">
                        <div className="text-[10px] text-white/50">Scan #1 (Masuk)</div>
                        <div className="font-mono-num mt-0.5 text-sm font-bold text-white">
                          {rec?.clock_in || openLock?.clock_in || '--:--:--'}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-white/[0.07] p-3">
                        <div className="text-[10px] text-white/50">Scan #2 (Pulang)</div>
                        <div className="font-mono-num mt-0.5 text-sm font-bold text-white">
                          {rec?.clock_out || '--:--:--'}
                        </div>
                      </div>
                    </div>

                    {isOverdueLocked && openLock ? (
                      <div className="mt-3 rounded-2xl border border-rose-400/40 bg-rose-500/20 px-3.5 py-2.5 text-[11px] text-rose-100">
                        <div className="font-bold text-white">Akses Absen Terkunci (&ge;20 Jam)</div>
                        <p className="mt-0.5 leading-relaxed text-rose-100/90">
                          Anda belum absen pulang sejak {formatIndonesianDate(openLock.date)} pukul{' '}
                          {openLock.clock_in}. Konfirmasi ke Admin/HR untuk membuka akses masuk &amp; keluar.
                        </p>
                      </div>
                    ) : canUseMobileGps && bundle?.workLocation ? (
                      <div className="mt-3 space-y-2">
                        <div className="flex items-center justify-between rounded-xl bg-white/[0.06] px-3 py-2 text-[10px] text-white/80">
                          <span className="flex items-center gap-1.5 truncate">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                            <span className="truncate">
                              {bundle.workLocation.name} (Radius {bundle.workLocation.radius_meters}m)
                            </span>
                          </span>
                          <span className="font-mono-num shrink-0 text-[#93C5FD]">
                            {flexCheckoutLabel}
                          </span>
                        </div>
                        {(!rec?.clock_in || !rec?.clock_out) && (
                          <button
                            type="button"
                            onClick={() => setShowGpsClockModal(true)}
                            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] py-2.5 text-xs font-bold text-white shadow-md transition active:scale-[0.98]"
                          >
                            <Camera className="h-4 w-4" />
                            {!hasOpenShift && !rec?.clock_in ? 'Absen Masuk (GPS & Foto)' : 'Absen Pulang (GPS & Foto)'}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="mt-3 flex items-center justify-between rounded-xl bg-white/[0.06] px-3 py-2 text-[10px] text-white/75">
                        <span className="flex items-center gap-1.5">
                          <ScanFace className="h-3.5 w-3.5 text-[#2563EB]" />
                          Absensi wajah dilakukan di Terminal kantor
                        </span>
                        <span className="font-mono-num text-[#93C5FD]">{flexCheckoutLabel}</span>
                      </div>
                    )}
                  </div>

                  {/* 3-Stat Bento Strip (Absensi, Lemburan, Cuti) */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      onClick={() => setTab('history')}
                      className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-left"
                    >
                      <div className="text-[10px] font-semibold text-[#78716C]">Jam Kerja</div>
                      <div className="font-mono-num mt-1 text-lg font-extrabold text-[#0F172A]">
                        {summary?.totalWorkHours ?? 0}j
                      </div>
                      <div className="text-[10px] text-emerald-700">
                        {summary?.onTimeDays ?? 0} tepat waktu
                      </div>
                    </button>

                    <button
                      onClick={() => setTab('overtime')}
                      className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-left"
                    >
                      <div className="text-[10px] font-semibold text-[#78716C]">Lemburan</div>
                      <div className="font-mono-num mt-1 text-lg font-extrabold text-[#2563EB]">
                        {summary?.totalOvertimeHours ?? 0}j
                      </div>
                      <div className="text-[10px] text-[#78716C]">
                        {summary?.approvedOvertimeHours ?? 0}j disetujui
                      </div>
                    </button>

                    <button
                      onClick={() => setTab('leave')}
                      className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-left"
                    >
                      <div className="text-[10px] font-semibold text-[#78716C]">Sisa Cuti</div>
                      <div className="font-mono-num mt-1 text-lg font-extrabold text-[#0F172A]">
                        {summary?.leaveRemaining ?? 12}
                        <span className="text-xs font-normal text-[#A8A29E]">
                          /{summary?.leaveQuota ?? 12}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#78716C]">Hari tersedia</div>
                    </button>
                  </div>

                  {/* 2-MONTH INTERACTIVE CALENDAR (Bulan Ini & Bulan Lalu) */}
                  <TwoMonthCalendar
                    history={bundle?.history || []}
                    workDays={employee.work_days || 5}
                    workDaysMask={employee.work_days_mask}
                    holidayWork={Boolean(employee.holiday_work)}
                    holidays={bundle?.holidays || []}
                    onComplainDate={handleComplainDate}
                  />
                </motion.div>
              )}

              {/* RIWAYAT ABSENSI */}
              {tab === 'history' && (
                <motion.div
                  key="history"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-3.5"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-serif-display text-2xl text-[#0F172A]">
                      Riwayat Absensi
                    </h2>
                    <button
                      onClick={() => void refreshBundle()}
                      className="rounded-xl border border-[#E2E8F0] bg-white p-2 text-[#57534E]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#78716C]">Masa:</span>
                    {(
                      [
                        { id: '30d', label: '30 Hari' },
                        { id: '60d', label: '2 Bulan' },
                        { id: 'all', label: 'Semua' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        onClick={() => setMasaFilter(m.id)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          masaFilter === m.id
                            ? 'bg-[#0F172A] text-white'
                            : 'bg-white text-[#57534E] ring-1 ring-[#E2E8F0]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2">
                    {filteredHistory.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-2xl border border-[#E2E8F0] bg-white p-3.5"
                      >
                        <div className="flex items-center gap-3">
                          {item.selfie_in ? (
                            <img
                              src={item.selfie_in}
                              alt="Face"
                              className="h-9 w-9 rounded-xl object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F8FAFC] text-[#0F172A]">
                              <Calendar className="h-4 w-4" />
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-[#1C1917]">
                                {formatIndonesianDate(item.date)}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  item.status === 'Terlambat'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-emerald-50 text-emerald-800'
                                }`}
                              >
                                {item.status}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#78716C]">
                              {formatDurationMinutes(item.work_minutes)}
                              {item.overtime_minutes
                                ? ` • Lembur ${formatDurationMinutes(item.overtime_minutes)}`
                                : ''}
                              {item.face_confidence ? ` • Wajah ${item.face_confidence}%` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="font-mono-num text-right">
                          <div className="text-xs font-bold text-[#0F172A]">
                            {item.clock_in || '-'}
                          </div>
                          <div className="text-[11px] text-[#78716C]">
                            {item.clock_out || 'Aktif'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* LEMBURAN */}
              {tab === 'overtime' && (
                <motion.div
                  key="overtime"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-serif-display text-2xl text-[#0F172A]">Data Lemburan</h2>
                    {canInputOvertime ? (
                      <button
                        onClick={() => {
                          setOtForm((f) => ({
                            ...f,
                            employee_id: f.employee_id || (teamEmployees[0] ? String(teamEmployees[0].id) : String(employee?.id || '')),
                          }));
                          setShowOtSheet(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3 py-2 text-xs font-bold text-white"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#2563EB]" />
                        Input Lembur Tim
                      </button>
                    ) : (
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
                        Diinput oleh Atasan / HR
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#0F172A] p-4 text-white">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-white/60">
                        Total Lembur
                      </div>
                      <div className="font-mono-num text-xl font-bold">
                        {summary?.totalOvertimeHours ?? 0} Jam
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-white/60">
                        Disetujui HR
                      </div>
                      <div className="font-mono-num text-xl font-bold text-[#2563EB]">
                        {summary?.approvedOvertimeHours ?? 0} Jam
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {(canInputOvertime && teamOvertimeLogs.length > 0 ? teamOvertimeLogs : bundle?.overtimeLogs || []).map((ot) => (
                      <div
                        key={ot.id}
                        className="rounded-2xl border border-[#E2E8F0] bg-white p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-num text-xs font-bold text-[#0F172A]">
                            {ot.name && canInputOvertime ? `${ot.name} • ` : ''}
                            {formatIndonesianDate(ot.date)} • {ot.start_time}–
                            {ot.end_time || 'Aktif'}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              ot.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-800'
                                : ot.status === 'rejected'
                                  ? 'bg-rose-50 text-rose-800'
                                  : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {ot.status === 'approved'
                              ? 'Disetujui'
                              : ot.status === 'rejected'
                                ? 'Ditolak'
                                : 'Menunggu'}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-[#57534E]">{ot.task_description}</p>
                        <div className="font-mono-num mt-1.5 text-[10px] text-[#78716C]">
                          Durasi: {formatDurationMinutes(ot.duration_minutes)}
                          {ot.submitted_by ? ` • Input: ${ot.submitted_by}` : ''}
                        </div>
                      </div>
                    ))}
                    {(canInputOvertime ? teamOvertimeLogs : bundle?.overtimeLogs || []).length === 0 && (
                      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center text-xs text-[#78716C]">
                        Belum ada data lemburan yang diinput oleh Atasan atau HR.
                      </div>
                    )}
                  </div>
                </motion.div>
              )}

              {/* CUTI & IZIN */}
              {tab === 'leave' && (
                <motion.div
                  key="leave"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-serif-display text-2xl text-[#0F172A]">Cuti & Izin</h2>
                    <button
                      onClick={() => setShowLeaveSheet(true)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-bold text-white"
                    >
                      <CalendarPlus className="h-3.5 w-3.5 text-[#2563EB]" />
                      Ajukan Baru
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-2xl bg-[#0F172A] p-4 text-center text-white">
                    <div>
                      <div className="font-mono-num text-xl font-bold">{summary?.leaveQuota ?? 12}</div>
                      <div className="text-[10px] text-white/60">Kuota Tahunan</div>
                    </div>
                    <div>
                      <div className="font-mono-num text-xl font-bold text-[#2563EB]">
                        {summary?.leaveUsed ?? 0}
                      </div>
                      <div className="text-[10px] text-white/60">Terpakai</div>
                    </div>
                    <div>
                      <div className="font-mono-num text-xl font-bold text-emerald-400">
                        {summary?.leaveRemaining ?? 12}
                      </div>
                      <div className="text-[10px] text-white/60">Sisa Cuti</div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {(bundle?.requests || []).map((r) => (
                      <div
                        key={r.id}
                        className="rounded-2xl border border-[#E2E8F0] bg-white p-4"
                      >
                        <div className="flex items-center justify-between">
                          <span className="rounded-lg bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-bold text-[#0F172A]">
                            {r.type} • {r.days_count || 1} hr
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              r.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-800'
                                : r.status === 'rejected'
                                  ? 'bg-rose-50 text-rose-800'
                                  : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {r.status === 'approved'
                              ? 'Disetujui'
                              : r.status === 'rejected'
                                ? 'Ditolak'
                                : 'Menunggu HR'}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-[#1C1917]">{r.reason}</p>
                        <p className="font-mono-num mt-1 text-[10px] text-[#78716C]">
                          {r.start_date} s/d {r.end_date}
                        </p>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* PROFIL */}
              {tab === 'profile' && (
                <motion.div
                  key="profile"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-4"
                >
                  <div className="rounded-3xl bg-[#0F172A] p-5 text-white">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-[#2563EB]">
                      <span>PKG</span>
                      <span>Profil Karyawan</span>
                    </div>

                    <div className="mt-4 flex items-center gap-3.5">
                      {employee.face_photo ? (
                        <img
                          src={employee.face_photo}
                          alt={employee.name}
                          className="h-14 w-14 rounded-2xl object-cover ring-2 ring-[#2563EB]"
                        />
                      ) : (
                        <div
                          className="flex h-14 w-14 items-center justify-center rounded-2xl text-base font-bold text-white"
                          style={{ backgroundColor: employee.avatar_color }}
                        >
                          {getInitials(employee.name)}
                        </div>
                      )}
                      <div>
                        <h3 className="text-base font-bold">{employee.name}</h3>
                        <p className="text-xs text-white/70">{employee.role}</p>
                        <p className="font-mono-num text-[11px] text-[#2563EB]">
                          {employee.nik} • {employee.department}
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 space-y-2 rounded-2xl bg-white/[0.07] p-3.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-white/60">Shift Kerja</span>
                        <span className="font-mono-num font-bold">
                          {employee.shift_name}{' '}
                          {employee.is_flexible
                            ? `(Fleksibel ${Math.floor((employee.required_work_minutes || 480) / 60)}j${(employee.required_work_minutes || 480) % 60 ? ` ${(employee.required_work_minutes || 480) % 60}m` : ''})`
                            : `(${employee.start_time}–${employee.end_time})`}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-white/60">Jenis Penggajian</span>
                        <span className="font-semibold">
                          {employee.payroll_type === 'HARIAN'
                            ? 'Harian'
                            : employee.payroll_type === 'BORONGAN'
                              ? 'Borongan'
                              : 'Bulanan'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-white/60">Hari Kerja</span>
                        <span className="font-semibold">
                          {(employee.work_days_mask || '')
                            .split(',')
                            .filter(Boolean)
                            .map((d) => ({ '1': 'Sen', '2': 'Sel', '3': 'Rab', '4': 'Kam', '5': 'Jum', '6': 'Sab', '0': 'Mng' }[d] || ''))
                            .filter(Boolean)
                            .join(', ') || ((employee.work_days || 5) === 6 ? 'Sen–Sab' : 'Sen–Jum')}{' '}
                          ({employee.holiday_work ? 'Tgl Merah Masuk' : 'Tgl Merah Libur'})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-white/60">Biometrik Wajah</span>
                        <span className="font-semibold text-emerald-300">
                          {activeEmp?.face_enrolled ? 'Terdaftar di Terminal' : 'Belum Terdaftar'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-white/60">Metode Absen</span>
                        <span className="font-semibold text-[#93C5FD]">
                          {activeEmp?.attendance_mode === 'MOBILE_GPS'
                            ? 'GPS & Foto (HP)'
                            : activeEmp?.attendance_mode === 'BOTH'
                              ? 'Terminal + GPS HP'
                              : 'Terminal Wajah'}
                        </span>
                      </div>
                      {bundle?.workLocation && (
                        <div className="flex justify-between gap-2">
                          <span className="text-white/60">Lokasi Kerja</span>
                          <span className="text-right font-semibold">
                            {bundle.workLocation.name} ({bundle.workLocation.radius_meters}m)
                          </span>
                        </div>
                      )}
                      {(employee.system_role === 'SUPER_ADMIN' ||
                        employee.system_role === 'HR_ADMIN' ||
                        employee.is_terminal_admin) && (
                        <div className="flex items-center justify-between text-[#93C5FD]">
                          <span className="flex items-center gap-1">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Hak Akses
                          </span>
                          <span className="font-bold">
                            {employee.system_role === 'SUPER_ADMIN'
                              ? 'Super Admin'
                              : employee.system_role === 'HR_ADMIN'
                                ? 'Admin HR'
                                : 'Admin Terminal'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {(employee.system_role === 'SUPER_ADMIN' || employee.system_role === 'HR_ADMIN') && (
                    <a
                      href="/#/portal"
                      className="flex w-full items-center justify-between rounded-2xl bg-[#0F172A] px-4 py-3 text-xs font-bold text-white shadow-sm"
                    >
                      <span className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-[#2563EB]" />
                        Buka Portal Pengelola (HR)
                      </span>
                      <span className="text-[#2563EB]">→</span>
                    </a>
                  )}

                  {/* Ubah PIN Pribadi */}
                  <form
                    onSubmit={handleChangePin}
                    className="space-y-2.5 rounded-3xl border border-[#E2E8F0] bg-white p-4"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                      <KeyRound className="h-4 w-4 text-[#2563EB]" />
                      Ubah PIN Pribadi
                    </div>
                    <input
                      required
                      type="password"
                      inputMode="numeric"
                      placeholder="PIN Saat Ini"
                      value={pinForm.currentPin}
                      onChange={(e) => setPinForm({ ...pinForm, currentPin: e.target.value })}
                      className="font-mono-num w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs outline-none focus:border-[#2563EB]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        required
                        type="password"
                        inputMode="numeric"
                        placeholder="PIN Baru (4+ digit)"
                        value={pinForm.newPin}
                        onChange={(e) => setPinForm({ ...pinForm, newPin: e.target.value })}
                        className="font-mono-num rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs outline-none focus:border-[#2563EB]"
                      />
                      <input
                        required
                        type="password"
                        inputMode="numeric"
                        placeholder="Ulangi PIN Baru"
                        value={pinForm.confirmPin}
                        onChange={(e) => setPinForm({ ...pinForm, confirmPin: e.target.value })}
                        className="font-mono-num rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={pinBusy}
                      className="w-full rounded-xl bg-[#2563EB] py-2.5 text-xs font-bold text-white disabled:opacity-60"
                    >
                      {pinBusy ? 'Menyimpan PIN...' : 'Simpan PIN Baru'}
                    </button>
                  </form>

                  <button
                    onClick={handleLogout}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 py-3 text-xs font-bold text-rose-700"
                  >
                    <LogOut className="h-4 w-4" />
                    Keluar / Ganti Akun
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Bottom Nav */}
          <nav className="absolute inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[#E2E8F0] bg-white px-2 pb-2.5 pt-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`relative flex flex-1 flex-col items-center gap-1 py-1 transition ${
                    active ? 'text-[#0F172A]' : 'text-[#A8A29E]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-[#2563EB] stroke-[2.4]' : 'stroke-[1.9]'}`}
                  />
                  <span className={`text-[10px] ${active ? 'font-bold' : 'font-medium'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Bottom Sheet: Pengajuan Cuti / Izin / Koreksi */}
          <AnimatePresence>
            {showLeaveSheet && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-50 flex items-end bg-[#0F172A]/45 backdrop-blur-xs"
              >
                <motion.form
                  onSubmit={handleSubmitLeave}
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  className="w-full space-y-3 rounded-t-3xl bg-white p-5 shadow-2xl"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Ajukan Cuti / Izin / Koreksi
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowLeaveSheet(false)}
                      className="rounded-lg p-1 text-[#78716C]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <MobileSelect
                    value={leaveForm.type}
                    onChange={(val) => setLeaveForm({ ...leaveForm, type: val })}
                    options={[
                      { value: 'Cuti Tahunan', label: 'Cuti Tahunan' },
                      { value: 'Izin', label: 'Izin Pribadi' },
                      { value: 'Sakit', label: 'Sakit' },
                      { value: 'WFH', label: 'Permohonan WFH' },
                      { value: 'Koreksi Absen', label: 'Koreksi Absen / Komplain' },
                    ]}
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <MobileDatePicker
                      value={leaveForm.start_date}
                      onChange={(val) => setLeaveForm({ ...leaveForm, start_date: val })}
                    />
                    <MobileDatePicker
                      value={leaveForm.end_date}
                      onChange={(val) => setLeaveForm({ ...leaveForm, end_date: val })}
                    />
                  </div>
                  <textarea
                    required
                    rows={3}
                    placeholder="Keterangan / alasan..."
                    value={leaveForm.reason}
                    onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs outline-none"
                  />
                  <button
                    type="submit"
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0F172A] py-3 text-xs font-bold text-white"
                  >
                    <Send className="h-3.5 w-3.5 text-[#2563EB]" />
                    Kirim Pengajuan
                  </button>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Sheet: Input Lembur Tim (Hanya Atasan / HR) */}
          <AnimatePresence>
            {showOtSheet && canInputOvertime && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-50 flex items-end bg-[#0F172A]/45 backdrop-blur-xs"
              >
                <motion.form
                  onSubmit={handleSubmitOvertime}
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  className="w-full space-y-3 rounded-t-3xl bg-white p-5 shadow-2xl"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0F172A]">Input Lembur Tim (Atasan / HR)</h3>
                    <button
                      type="button"
                      onClick={() => setShowOtSheet(false)}
                      className="rounded-lg p-1 text-[#78716C]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <MobileSelect
                    value={otForm.employee_id}
                    onChange={(val) => setOtForm({ ...otForm, employee_id: val })}
                    className="w-full"
                    options={teamEmployees.map((empItem) => ({
                      value: String(empItem.id),
                      label: `${empItem.name} (${empItem.nik} • ${empItem.department})`,
                    }))}
                  />
                  <MobileDatePicker
                    value={otForm.date}
                    onChange={(val) => setOtForm({ ...otForm, date: val })}
                    className="w-full"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[10px] text-[#78716C]">Jam Mulai</label>
                      <input
                        type="time"
                        value={otForm.start_time}
                        onChange={(e) => setOtForm({ ...otForm, start_time: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#78716C]">Jam Selesai</label>
                      <input
                        type="time"
                        value={otForm.end_time}
                        onChange={(e) => setOtForm({ ...otForm, end_time: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <textarea
                    required
                    rows={3}
                    placeholder="Uraian pekerjaan lembur dari atasan..."
                    value={otForm.task_description}
                    onChange={(e) => setOtForm({ ...otForm, task_description: e.target.value })}
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs outline-none"
                  />
                  <button
                    type="submit"
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0F172A] py-3 text-xs font-bold text-white"
                  >
                    <Clock className="h-3.5 w-3.5 text-[#2563EB]" />
                    Simpan Data Lembur Tim
                  </button>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Sheet: Absen GPS & Foto */}
          <AnimatePresence>
            {showGpsClockModal && activeEmp && bundle?.workLocation && (
              <MobileGpsClockModal
                employee={activeEmp}
                workLocation={bundle.workLocation}
                actionType={!hasOpenShift && !rec?.clock_in ? 'IN' : 'OUT'}
                onClose={() => setShowGpsClockModal(false)}
                onSuccess={(msg, motivation) => {
                  setShowGpsClockModal(false);
                  showNotice(true, motivation ? `${msg} — “${motivation}”` : msg);
                  void refreshBundle();
                }}
              />
            )}
          </AnimatePresence>
        </>
      )}
    </MobileShell>
  );
}
