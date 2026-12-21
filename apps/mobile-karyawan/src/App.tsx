import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeftRight,
  Banknote,
  Calendar,
  CalendarPlus,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileText,
  History,
  Home,
  KeyRound,
  LogOut,
  MapPin,
  Megaphone,
  Pin,
  Plus,
  RefreshCw,
  ScanFace,
  Send,
  ShieldCheck,
  Timer,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  type Employee,
  type EmployeeBundle,
  type Payslip,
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
import { DigitalIdCardModal } from './components/DigitalIdCardModal';
import { MobileDatePicker, MobileDateRangePicker, MobileSelect } from './components/MobileControls';

type MobileTab = 'home' | 'history' | 'overtime' | 'leave' | 'payslip' | 'profile';
type MasaFilter = '30d' | '60d' | 'all';

function formatRp(n: number) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(n || 0));
}

function downloadPayslipHtml(slip: Payslip) {
  const tunjHadir = slip.transport_pay + slip.meal_pay + slip.incentive_pay + slip.other_allowance_pay;
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Slip Gaji ${slip.name} (${slip.month})</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:24px}.card{max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px}h1{margin:0;font-size:20px}p{margin:4px 0;color:#475569;font-size:13px}.row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px}.total{display:flex;justify-content:space-between;padding-top:14px;font-size:16px;font-weight:800;color:#15803d}.btn{margin-top:16px;width:100%;padding:10px;border:0;border-radius:10px;background:#2563eb;color:#fff;font-weight:700;cursor:pointer}@media print{.btn{display:none}}</style></head><body><div class="card"><h1>SLIP GAJI KARYAWAN — PKG</h1><p>Periode: ${slip.month} • Jenis: ${slip.payroll_type}</p><hr style="border:0;border-top:1px solid #e2e8f0;margin:12px 0"><div class="row"><span>Nama / NIK</span><b>${slip.name || ''} (${slip.nik || ''})</b></div><div class="row"><span>Departemen / Jabatan</span><b>${slip.department || ''} • ${slip.role || ''}</b></div><div class="row"><span>Kehadiran / Alpa / Sisa Cuti</span><b>${slip.present_days} hr hadir • ${slip.alpha_days} alpa • Sisa cuti: ${slip.leave_balance_after} hr</b></div><div class="row"><span>Gaji Dasar</span><b>${formatRp(slip.base_pay)}</b></div><div class="row"><span>Tunjangan Transport (${slip.present_days} hr)</span><b>${formatRp(slip.transport_pay)}</b></div><div class="row"><span>Uang Makan (${slip.present_days} hr)</span><b>${formatRp(slip.meal_pay)}</b></div><div class="row"><span>Insentif (${slip.present_days} hr)</span><b>${formatRp(slip.incentive_pay)}</b></div><div class="row"><span>Tunjangan Lain</span><b>${formatRp(slip.other_allowance_pay)}</b></div><div class="row"><span>Total Tunjangan</span><b>${formatRp(tunjHadir)}</b></div><div class="row"><span>Lembur (${(slip.approved_overtime_minutes / 60).toFixed(1)} jam)</span><b>${formatRp(slip.overtime_pay)}</b></div><div class="row"><span>Potongan</span><b>-${formatRp(slip.deduction_pay)}</b></div><div class="total"><span>TOTAL DITERIMA</span><span>${formatRp(slip.total_pay)}</span></div>${slip.notes ? `<p style="margin-top:10px">Catatan: ${slip.notes}</p>` : ''}<p style="margin-top:12px;font-size:11px;color:#64748b">Diterbitkan oleh: ${slip.published_by || 'Portal PKG'}</p><button class="btn" onclick="window.print()">Cetak / Simpan sebagai PDF</button></div></body></html>`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Slip-Gaji-${slip.nik || slip.employee_id}-${slip.month}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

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
    date: new Date().toISOString().slice(0, 10),
    start_time: '18:00',
    end_time: '20:30',
    task_description: '',
    mode: 'uniform' as 'uniform' | 'per_person',
    selectedIds: [] as number[],
    perPerson: {} as Record<number, { start_time: string; end_time: string }>,
  });
  const [selectedSlip, setSelectedSlip] = useState<Payslip | null>(null);
  const [showIdCard, setShowIdCard] = useState(false);
  const [showPinForm, setShowPinForm] = useState(false);
  const [refreshSpinning, setRefreshSpinning] = useState(false);

  const handleManualRefreshBundle = async () => {
    setRefreshSpinning(true);
    await Promise.all([refreshBundle(), new Promise((r) => setTimeout(r, 600))]);
    setRefreshSpinning(false);
  };
  const [leaveSubTab, setLeaveSubTab] = useState<'leave' | 'swap'>('leave');
  const [showSwapSheet, setShowSwapSheet] = useState(false);
  const [swapForm, setSwapForm] = useState({
    target_employee_id: '',
    swap_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    reason: '',
  });

  const { connected } = useRealtimeEvents('');

  useEffect(() => {
    if (!employee) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [employee]);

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
    showNotice(true, 'Pengajuan dikirim ke Atasan Langsung & Portal');
    void refreshBundle();
  };

  const activeJobLevel = bundle?.employee?.job_level || employee?.job_level || 'KARYAWAN';
  const canInputOvertime = Boolean(
    bundle?.subordinatesCount ||
    employee?.has_subordinates ||
    activeJobLevel === 'PIMPINAN_DEPT' ||
    activeJobLevel === 'DIREKTUR_OPS' ||
    activeJobLevel === 'DIREKTUR_UTAMA' ||
    employee?.is_super_admin
  );

  const { data: fetchedTeamEmployees = [] } = useFastQuery<
    Array<{ id: number; nik: string; name: string; department: string; role: string; is_overtime_eligible?: boolean }>
  >(
    canInputOvertime && employee ? `ot:team-emps:${employee.id}` : null,
    canInputOvertime && employee ? '/api/overtime/team-employees' : null
  );
  const teamEmployees = useMemo(() => {
    const raw =
      bundle?.teamEmployees && bundle.teamEmployees.length > 0
        ? bundle.teamEmployees
        : fetchedTeamEmployees;
    return raw.filter((t) => t.is_overtime_eligible !== false);
  }, [bundle?.teamEmployees, fetchedTeamEmployees]);

  const { data: teamOvertimeLogs = [], refresh: refreshTeamOt } = useFastQuery<EmployeeBundle['overtimeLogs']>(
    canInputOvertime && employee ? `ot:team-logs:${employee.id}` : null,
    canInputOvertime && employee ? '/api/overtime' : null
  );

  const handleSubmitOvertime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee || !canInputOvertime || !otForm.task_description.trim()) return;
    if (otForm.selectedIds.length === 0) {
      showNotice(false, 'Centang minimal 1 karyawan lembur');
      return;
    }
    const items = otForm.selectedIds.map((empId) => {
      const custom = otForm.perPerson[empId];
      return {
        employee_id: empId,
        date: otForm.date,
        start_time: otForm.mode === 'per_person' && custom?.start_time ? custom.start_time : otForm.start_time,
        end_time: otForm.mode === 'per_person' && custom?.end_time ? custom.end_time : otForm.end_time,
        task_description: otForm.task_description.trim(),
      };
    });
    const res = await fetch('/api/overtime/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showNotice(false, data.error || 'Gagal menyimpan data lembur');
      return;
    }
    setShowOtSheet(false);
    setOtForm((f) => ({ ...f, task_description: '', selectedIds: [] }));
    showNotice(true, `${data.count || items.length} data lembur tim langsung disetujui`);
    void refreshBundle();
    void refreshTeamOt();
  };

  const handleReviewTeamRequest = async (reqId: number, status: 'approved' | 'rejected') => {
    const res = await fetch(`/api/requests/${reqId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showNotice(false, data.error || 'Gagal memproses pengajuan');
      return;
    }
    showNotice(true, data.message || (status === 'approved' ? 'Pengajuan bawahan disetujui' : 'Pengajuan bawahan ditolak'));
    void refreshBundle();
  };

  const handleCreateShiftSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapForm.target_employee_id) {
      showNotice(false, 'Pilih lawan shift terlebih dahulu.');
      return;
    }
    const res = await fetch('/api/shift-swaps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target_employee_id: Number(swapForm.target_employee_id),
        swap_date: swapForm.swap_date,
        reason: swapForm.reason,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showNotice(false, data.error || 'Gagal mengajukan tukar shift');
      return;
    }
    setShowSwapSheet(false);
    setSwapForm((f) => ({ ...f, reason: '' }));
    showNotice(true, 'Pengajuan tukar shift terkirim — menunggu persetujuan lawan shift.');
    void refreshBundle();
  };

  const handleShiftSwapAction = async (
    swapId: number,
    action: 'target_accept' | 'target_reject' | 'approve' | 'reject'
  ) => {
    const res = await fetch(`/api/shift-swaps/${swapId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showNotice(false, data.error || 'Gagal memproses tukar shift');
      return;
    }
    showNotice(true, data.message || 'Status tukar shift diperbarui.');
    void refreshBundle();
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

  const activeShiftStart = useMemo(() => {
    if (rec?.clock_in && !rec?.clock_out) return { date: rec.date, clock_in: rec.clock_in };
    if (openLock && !openLock.is_locked_20h) return { date: openLock.date, clock_in: openLock.clock_in };
    return null;
  }, [rec?.clock_in, rec?.clock_out, rec?.date, openLock]);

  const shiftTargetPct = useMemo(() => {
    if (rec?.clock_in && rec?.clock_out) return 100;
    if (!activeShiftStart) return 0;
    const inMs = Date.parse(`${activeShiftStart.date}T${activeShiftStart.clock_in.slice(0, 8)}`);
    const elapsed = Number.isNaN(inMs) ? 0 : Math.max(0, Math.floor((now.getTime() - inMs) / 60000));
    const targetDur = Math.max(30, Number(todayRule?.duration_minutes || 480));
    return Math.min(100, Math.round((elapsed / targetDur) * 100));
  }, [rec?.clock_in, rec?.clock_out, activeShiftStart, now, todayRule?.duration_minutes]);

  const flexCheckoutLabel = useMemo(() => {
    if (!todayRule?.is_flexible) return `Pulang ≥ ${todayRule?.end_time || employee?.end_time || '17:30'}`;
    const req = Math.max(30, Number(todayRule.duration_minutes || 480));
    const clockInRef = activeShiftStart?.clock_in || rec?.clock_in;
    if (!clockInRef) {
      const h = Math.floor(req / 60);
      const m = req % 60;
      return `Wajib ${m > 0 ? `${h}j ${m}m` : `${h} jam`}`;
    }
    const [ih, im] = clockInRef.slice(0, 5).split(':').map(Number);
    const target = (ih * 60 + im + req) % 1440;
    return `Pulang ≥ ${String(Math.floor(target / 60)).padStart(2, '0')}:${String(target % 60).padStart(2, '0')}`;
  }, [todayRule, employee?.end_time, activeShiftStart?.clock_in, rec?.clock_in]);

  const pendingTeamReqCount = (bundle?.teamRequests || []).filter((r) => r.status === 'pending').length;

  const navItems: Array<{ id: MobileTab; label: string; icon: typeof Home; badge?: number }> = [
    { id: 'home', label: 'Beranda', icon: Home },
    { id: 'history', label: 'Absensi', icon: History },
    { id: 'overtime', label: 'Lembur', icon: Timer },
    { id: 'leave', label: 'Cuti/Izin', icon: FileText, badge: pendingTeamReqCount || undefined },
    { id: 'payslip', label: 'Slip Gaji', icon: Banknote },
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
                className={`absolute inset-x-4 top-2 z-40 flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold shadow-lg ${banner.ok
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

                  {/* Papan Pengumuman Internal Perusahaan */}
                  {(bundle?.announcements || []).length > 0 && (
                    <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0F172A]">
                          <Megaphone className="h-3.5 w-3.5 text-blue-600" />
                          Papan Pengumuman PKG
                        </div>
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                          {bundle!.announcements!.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {bundle!.announcements!.slice(0, 3).map((ann) => {
                          const catCls =
                            ann.category === 'PENTING'
                              ? 'bg-rose-50 text-rose-700'
                              : ann.category === 'LIBUR'
                                ? 'bg-amber-50 text-amber-800'
                                : ann.category === 'PAYROLL'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-blue-50 text-blue-700';
                          return (
                            <div key={ann.id} className="rounded-xl bg-slate-50 px-3 py-2.5">
                              <div className="flex items-center gap-1.5">
                                {ann.is_pinned && <Pin className="h-3 w-3 shrink-0 text-[#0F172A]" />}
                                <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${catCls}`}>
                                  {ann.category}
                                </span>
                                <span className="truncate text-xs font-bold text-[#0F172A]">{ann.title}</span>
                              </div>
                              <p className="mt-1 whitespace-pre-line text-[11px] leading-relaxed text-slate-600">
                                {ann.content}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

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
                    <motion.button
                      whileTap={{ scale: 0.9 }}
                      onClick={() => void handleManualRefreshBundle()}
                      className="rounded-xl border border-[#E2E8F0] bg-white p-2 text-[#57534E]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${refreshSpinning ? 'animate-spin text-blue-600' : ''}`} />
                    </motion.button>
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
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${masaFilter === m.id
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
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${item.status === 'Terlambat'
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
                            selectedIds: f.selectedIds.length > 0 ? f.selectedIds : (teamEmployees[0] ? [teamEmployees[0].id] : []),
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
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${ot.status === 'approved'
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
                    <h2 className="font-serif-display text-2xl text-[#0F172A]">
                      {leaveSubTab === 'leave' ? 'Cuti & Izin' : 'Tukar Shift'}
                    </h2>
                    {leaveSubTab === 'leave' ? (
                      <button
                        onClick={() => setShowLeaveSheet(true)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-bold text-white"
                      >
                        <CalendarPlus className="h-3.5 w-3.5 text-[#2563EB]" />
                        Ajukan Baru
                      </button>
                    ) : (
                      <button
                        onClick={() => setShowSwapSheet(true)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-bold text-white"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5 text-[#2563EB]" />
                        Ajukan Tukar
                      </button>
                    )}
                  </div>

                  {/* Sub-tab Switcher: Cuti/Izin vs Tukar Shift */}
                  <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setLeaveSubTab('leave')}
                      className={`rounded-xl py-2 text-xs font-bold transition ${leaveSubTab === 'leave' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-slate-500'
                        }`}
                    >
                      Cuti &amp; Izin
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeaveSubTab('swap')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${leaveSubTab === 'swap' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-slate-500'
                        }`}
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      Tukar Shift
                      {((bundle?.shiftSwaps || []).filter(
                        (s) => s.target_employee_id === employee.id && s.status === 'pending_target'
                      ).length +
                        (bundle?.teamShiftSwaps || []).filter(
                          (s) => s.status === 'pending_supervisor' || s.status === 'pending_hr'
                        ).length) > 0 && (
                          <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                            {(bundle?.shiftSwaps || []).filter(
                              (s) => s.target_employee_id === employee.id && s.status === 'pending_target'
                            ).length +
                              (bundle?.teamShiftSwaps || []).filter(
                                (s) => s.status === 'pending_supervisor' || s.status === 'pending_hr'
                              ).length}
                          </span>
                        )}
                    </button>
                  </div>

                  {leaveSubTab === 'swap' ? (
                    <div className="space-y-3">
                      {/* Persetujuan Tukar Shift Tim (Khusus Atasan) */}
                      {(bundle?.teamShiftSwaps?.length || 0) > 0 && (
                        <div className="space-y-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5">
                          <div className="text-xs font-bold text-indigo-900">
                            Persetujuan Tukar Shift Tim (Atasan)
                          </div>
                          {(bundle?.teamShiftSwaps || []).map((sw) => (
                            <div key={sw.id} className="rounded-xl bg-white p-3 ring-1 ring-indigo-100">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono-num text-[11px] font-bold text-[#0F172A]">
                                  {sw.swap_date}
                                </span>
                                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                                  {sw.status === 'pending_supervisor'
                                    ? 'Menunggu Atasan'
                                    : sw.status === 'pending_hr'
                                      ? 'Menunggu HR'
                                      : sw.status === 'approved'
                                        ? 'Disetujui Final'
                                        : sw.status === 'rejected'
                                          ? 'Ditolak'
                                          : 'Menunggu Lawan Shift'}
                                </span>
                              </div>
                              <div className="mt-1 text-xs font-bold text-slate-800">
                                {sw.requester_name} ↔ {sw.target_name}
                              </div>
                              <div className="text-[11px] text-slate-600">
                                {sw.requester_shift_name} ({sw.requester_shift_time}) ⇄ {sw.target_shift_name} ({sw.target_shift_time})
                              </div>
                              {sw.reason && <div className="mt-0.5 text-[11px] text-slate-500">{sw.reason}</div>}
                              {(sw.status === 'pending_supervisor' || sw.status === 'pending_hr') && (
                                <div className="mt-2 flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleShiftSwapAction(sw.id, 'reject')}
                                    className="flex-1 rounded-lg border border-rose-200 bg-rose-50 py-1.5 text-[11px] font-bold text-rose-700"
                                  >
                                    Tolak
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleShiftSwapAction(sw.id, 'approve')}
                                    className="flex-1 rounded-lg bg-indigo-600 py-1.5 text-[11px] font-bold text-white"
                                  >
                                    Setujui
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Daftar Tukar Shift Pribadi / Ajakan Masuk */}
                      {(bundle?.shiftSwaps || []).length === 0 ? (
                        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center text-xs text-slate-500">
                          Belum ada riwayat tukar shift. Tekan <b>Ajukan Tukar</b> untuk bertukar jadwal dengan lawan shift Anda.
                        </div>
                      ) : (
                        (bundle?.shiftSwaps || []).map((sw) => {
                          const isIncoming = sw.target_employee_id === employee.id && sw.status === 'pending_target';
                          return (
                            <div key={sw.id} className="rounded-2xl border border-[#E2E8F0] bg-white p-4 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono-num rounded-lg bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                                  {sw.swap_date}
                                </span>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${sw.status === 'approved'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : sw.status === 'rejected'
                                      ? 'bg-rose-50 text-rose-700'
                                      : 'bg-amber-50 text-amber-800'
                                    }`}
                                >
                                  {sw.status === 'pending_target'
                                    ? 'Menunggu Rekan'
                                    : sw.status === 'pending_supervisor'
                                      ? 'Menunggu Atasan'
                                      : sw.status === 'pending_hr'
                                        ? 'Menunggu HR'
                                        : sw.status === 'approved'
                                          ? 'Disetujui'
                                          : 'Ditolak'}
                                </span>
                              </div>
                              <div className="text-xs font-bold text-[#0F172A]">
                                {sw.requester_id === employee.id
                                  ? `Anda → ${sw.target_name} (${sw.target_nik})`
                                  : `Ajakan dari ${sw.requester_name} (${sw.requester_nik})`}
                              </div>
                              <div className="text-[11px] text-slate-600">
                                {sw.requester_shift_name} ({sw.requester_shift_time}) ⇄ {sw.target_shift_name} ({sw.target_shift_time})
                              </div>
                              {sw.reason && <p className="text-[11px] text-slate-500">{sw.reason}</p>}
                              {isIncoming && (
                                <div className="mt-2 flex gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleShiftSwapAction(sw.id, 'target_reject')}
                                    className="flex-1 rounded-xl border border-rose-200 bg-rose-50 py-2 text-xs font-bold text-rose-700"
                                  >
                                    Tolak Ajakan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleShiftSwapAction(sw.id, 'target_accept')}
                                    className="flex-1 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white"
                                  >
                                    Setuju Tukar
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  ) : (
                    <>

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

                      {/* Persetujuan Cuti/Izin/Sakit Bawahan (khusus Atasan) */}
                      {canInputOvertime && (bundle?.teamRequests?.length || 0) > 0 && (
                        <div className="space-y-2 rounded-2xl border border-blue-200 bg-blue-50/70 p-3.5">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-900">
                              <Users className="h-3.5 w-3.5 text-blue-600" />
                              Persetujuan Bawahan ({pendingTeamReqCount} menunggu)
                            </span>
                          </div>
                          <div className="space-y-2">
                            {(bundle?.teamRequests || []).slice(0, 12).map((tr) => (
                              <div key={tr.id} className="rounded-xl bg-white p-3 ring-1 ring-blue-100">
                                <div className="flex items-center justify-between gap-2">
                                  <div>
                                    <div className="text-xs font-bold text-[#0F172A]">
                                      {tr.name} <span className="font-mono-num text-[10px] text-slate-400">({tr.nik})</span>
                                    </div>
                                    <div className="font-mono-num text-[10px] text-slate-500">
                                      {tr.type} • {tr.start_date} s/d {tr.end_date} ({tr.days_count || 1} hr)
                                    </div>
                                  </div>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tr.status === 'approved'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : tr.status === 'rejected'
                                        ? 'bg-rose-50 text-rose-700'
                                        : 'bg-amber-50 text-amber-800'
                                      }`}
                                  >
                                    {tr.status === 'approved' ? 'Disetujui' : tr.status === 'rejected' ? 'Ditolak' : 'Menunggu'}
                                  </span>
                                </div>
                                <p className="mt-1 text-[11px] text-slate-600">{tr.reason}</p>
                                {tr.status === 'pending' && (
                                  <div className="mt-2 flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => void handleReviewTeamRequest(tr.id, 'rejected')}
                                      className="flex-1 rounded-lg border border-rose-200 bg-rose-50 py-1.5 text-[11px] font-bold text-rose-700"
                                    >
                                      Tolak
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleReviewTeamRequest(tr.id, 'approved')}
                                      className="flex-1 rounded-lg bg-blue-600 py-1.5 text-[11px] font-bold text-white"
                                    >
                                      Setujui
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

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
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${r.status === 'approved'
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
                                    : r.approval_stage === 'SUPERVISOR'
                                      ? 'Menunggu Atasan'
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
                    </>
                  )}
                </motion.div>
              )}

              {/* SLIP GAJI */}
              {tab === 'payslip' && (
                <motion.div
                  key="payslip"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-3.5"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-serif-display text-2xl text-[#0F172A]">Slip Gaji</h2>
                    <motion.button
                      whileTap={{ scale: 0.9 }}
                      type="button"
                      onClick={() => void handleManualRefreshBundle()}
                      className="rounded-xl border border-[#E2E8F0] bg-white p-2 text-[#57534E]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${refreshSpinning ? 'animate-spin text-blue-600' : ''}`} />
                    </motion.button>
                  </div>

                  {(bundle?.payslips || []).length === 0 ? (
                    <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center text-xs text-[#78716C]">
                      Belum ada slip gaji yang diterbitkan untuk akun Anda.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {(bundle?.payslips || []).map((sl) => {
                        const isOpen = selectedSlip?.id === sl.id;
                        const tunj = sl.transport_pay + sl.meal_pay + sl.incentive_pay + sl.other_allowance_pay;
                        return (
                          <div key={sl.id} className="rounded-2xl border border-[#E2E8F0] bg-white p-4">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="font-mono-num text-xs font-bold text-[#0F172A]">
                                  Periode {sl.month}
                                </div>
                                <div className="text-[10px] text-[#78716C]">
                                  {sl.payroll_type === 'HARIAN' ? 'Harian' : 'Bulanan'} • Hadir {sl.present_days} hr
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="font-mono-num text-sm font-extrabold text-emerald-700">
                                  {formatRp(sl.total_pay)}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedSlip(isOpen ? null : sl)}
                                  className="text-[10px] font-bold text-blue-600"
                                >
                                  {isOpen ? 'Tutup Rincian' : 'Lihat Rincian'}
                                </button>
                              </div>
                            </div>

                            {isOpen && (
                              <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-[11px]">
                                <div className="flex justify-between">
                                  <span className="text-slate-500">Gaji Dasar</span>
                                  <span className="font-mono-num font-semibold">{formatRp(sl.base_pay)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-500">Tunjangan ({sl.present_days} hr hadir)</span>
                                  <span className="font-mono-num font-semibold">{formatRp(tunj)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-500">
                                    Lembur ({(sl.approved_overtime_minutes / 60).toFixed(1)} jam)
                                  </span>
                                  <span className="font-mono-num font-semibold text-blue-700">
                                    {formatRp(sl.overtime_pay)}
                                  </span>
                                </div>
                                {sl.deduction_pay > 0 && (
                                  <div className="flex justify-between text-rose-600">
                                    <span>Potongan</span>
                                    <span className="font-mono-num font-semibold">-{formatRp(sl.deduction_pay)}</span>
                                  </div>
                                )}
                                <div className="flex justify-between">
                                  <span className="text-slate-500">Alpa / Sisa Cuti</span>
                                  <span className="font-mono-num font-semibold">
                                    {sl.alpha_days} alpa / {sl.leave_balance_after} hr
                                  </span>
                                </div>
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => downloadPayslipHtml(sl)}
                              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2 text-xs font-bold text-white hover:bg-blue-700"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download Slip Gaji
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              )}

              {/* PROFIL (RINGKAS + TOMBOL ID CARD DIGITAL) */}
              {tab === 'profile' && (
                <motion.div
                  key="profile"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-3.5"
                >
                  <div className="rounded-3xl bg-[#0F172A] p-5 text-white">
                    <div className="flex items-center gap-3.5">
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
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-bold">{employee.name}</h3>
                        <p className="truncate text-xs text-white/75">{employee.role}</p>
                        <p className="font-mono-num text-[11px] text-[#60A5FA]">
                          {employee.nik} • {employee.department}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-white/[0.08] p-3 text-center">
                      <div>
                        <div className="text-[10px] text-white/60">Shift Aktif</div>
                        <div className="mt-0.5 truncate text-xs font-bold">
                          {employee.is_flexible ? 'Fleksibel' : `${employee.start_time}–${employee.end_time}`}
                        </div>
                      </div>
                      <div className="border-x border-white/10">
                        <div className="text-[10px] text-white/60">Sisa Cuti</div>
                        <div className="font-mono-num mt-0.5 text-xs font-bold text-emerald-400">
                          {summary?.leaveRemaining ?? employee.leave_quota ?? 12} hr
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-white/60">Wajah</div>
                        <div className={`mt-0.5 text-xs font-bold ${activeEmp?.face_enrolled ? 'text-emerald-400' : 'text-amber-300'}`}>
                          {activeEmp?.face_enrolled ? 'Terdaftar' : 'Belum'}
                        </div>
                      </div>
                    </div>

                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      onClick={() => setShowIdCard(true)}
                      className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#2563EB] py-3 text-xs font-bold text-white shadow-md hover:bg-[#1D4ED8]"
                    >
                      <CreditCard className="h-4 w-4" />
                      ID Card Digital
                    </motion.button>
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

                  {/* Ubah PIN Pribadi (Ringkas / Collapsible) */}
                  <div className="rounded-3xl border border-[#E2E8F0] bg-white p-4">
                    <button
                      type="button"
                      onClick={() => setShowPinForm((v) => !v)}
                      className="flex w-full items-center justify-between text-xs font-bold text-[#0F172A]"
                    >
                      <span className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4 text-[#2563EB]" />
                        Ubah PIN Pribadi
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400">
                        {showPinForm ? 'Tutup' : 'Buka'}
                      </span>
                    </button>
                    {showPinForm && (
                      <form onSubmit={handleChangePin} className="mt-3 space-y-2.5">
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
                    )}
                  </div>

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
                  className={`relative flex flex-1 flex-col items-center gap-1 py-1 transition ${active ? 'text-[#0F172A]' : 'text-[#A8A29E]'
                    }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-[#2563EB] stroke-[2.4]' : 'stroke-[1.9]'}`}
                  />
                  <span className={`text-[10px] ${active ? 'font-bold' : 'font-medium'}`}>
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute right-2 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
                      {item.badge}
                    </span>
                  )}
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
                  <MobileDateRangePicker
                    startDate={leaveForm.start_date}
                    endDate={leaveForm.end_date}
                    onChange={(s, e) => setLeaveForm({ ...leaveForm, start_date: s, end_date: e })}
                  />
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

          {/* Bottom Sheet: Input Lembur Tim Multi-Karyawan (Auto-Approved Atasan) */}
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
                  className="max-h-[88dvh] w-full space-y-3 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F172A]">Input Lembur Tim (Langsung Disetujui)</h3>
                      <p className="text-[10px] text-slate-500">Pilih 1 atau lebih anggota tim &amp; atur jam lembur.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowOtSheet(false)}
                      className="rounded-lg p-1 text-[#78716C]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <MobileDatePicker
                    value={otForm.date}
                    onChange={(val) => setOtForm({ ...otForm, date: val })}
                    className="w-full"
                  />

                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setOtForm({ ...otForm, mode: 'uniform' })}
                      className={`rounded-lg py-1.5 transition ${otForm.mode === 'uniform' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500'
                        }`}
                    >
                      Jam Sama Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setOtForm({ ...otForm, mode: 'per_person' })}
                      className={`rounded-lg py-1.5 transition ${otForm.mode === 'per_person' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500'
                        }`}
                    >
                      Atur Jam Per Orang
                    </button>
                  </div>

                  {otForm.mode === 'uniform' && (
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
                  )}

                  <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5">
                    <div className="flex items-center justify-between px-1 text-[10px] font-bold text-slate-600">
                      <span>Pilih Karyawan ({otForm.selectedIds.length} dipilih)</span>
                      <button
                        type="button"
                        onClick={() =>
                          setOtForm((f) => ({
                            ...f,
                            selectedIds:
                              f.selectedIds.length === teamEmployees.length ? [] : teamEmployees.map((t) => t.id),
                          }))
                        }
                        className="text-blue-600"
                      >
                        {otForm.selectedIds.length === teamEmployees.length ? 'Batal Semua' : 'Pilih Semua'}
                      </button>
                    </div>
                    <div className="max-h-40 space-y-1.5 overflow-y-auto">
                      {teamEmployees.map((empItem) => {
                        const checked = otForm.selectedIds.includes(empItem.id);
                        const custom = otForm.perPerson[empItem.id] || {
                          start_time: otForm.start_time,
                          end_time: otForm.end_time,
                        };
                        return (
                          <div key={empItem.id} className="rounded-xl bg-white p-2 ring-1 ring-slate-200/70">
                            <button
                              type="button"
                              onClick={() =>
                                setOtForm((f) => ({
                                  ...f,
                                  selectedIds: checked
                                    ? f.selectedIds.filter((id) => id !== empItem.id)
                                    : [...f.selectedIds, empItem.id],
                                }))
                              }
                              className="flex w-full items-center justify-between text-left text-xs"
                            >
                              <span className="font-semibold text-[#0F172A]">
                                {empItem.name}{' '}
                                <span className="font-mono-num text-[10px] text-slate-400">({empItem.nik})</span>
                              </span>
                              <span
                                className={`flex h-4 w-4 items-center justify-center rounded ${checked ? 'bg-blue-600 text-white' : 'border border-slate-300 bg-white'
                                  }`}
                              >
                                {checked && <Check className="h-3 w-3" />}
                              </span>
                            </button>
                            {checked && otForm.mode === 'per_person' && (
                              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2">
                                <input
                                  type="time"
                                  value={custom.start_time}
                                  onChange={(e) =>
                                    setOtForm((f) => ({
                                      ...f,
                                      perPerson: {
                                        ...f.perPerson,
                                        [empItem.id]: { ...custom, start_time: e.target.value },
                                      },
                                    }))
                                  }
                                  className="rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                                />
                                <input
                                  type="time"
                                  value={custom.end_time}
                                  onChange={(e) =>
                                    setOtForm((f) => ({
                                      ...f,
                                      perPerson: {
                                        ...f.perPerson,
                                        [empItem.id]: { ...custom, end_time: e.target.value },
                                      },
                                    }))
                                  }
                                  className="rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <textarea
                    required
                    rows={2}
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
                    Simpan &amp; Setujui Lembur Tim
                  </button>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Sheet: Ajukan Tukar Shift */}
          <AnimatePresence>
            {showSwapSheet && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowSwapSheet(false)}
                className="absolute inset-0 z-50 flex items-end bg-[#0F172A]/55 backdrop-blur-xs"
              >
                <motion.form
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={handleCreateShiftSwap}
                  className="max-h-[85%] w-full space-y-3 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0F172A]">Ajukan Tukar Shift</h3>
                    <button type="button" onClick={() => setShowSwapSheet(false)} className="rounded-xl p-1 text-slate-400">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">Tanggal Tukar Shift</label>
                    <MobileDatePicker
                      value={swapForm.swap_date}
                      onChange={(val) => setSwapForm({ ...swapForm, swap_date: val })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">Pilih Lawan Shift</label>
                    <MobileSelect
                      value={swapForm.target_employee_id}
                      onChange={(val) => setSwapForm({ ...swapForm, target_employee_id: val })}
                      placeholder="Pilih Rekan Lawan Shift"
                      options={(bundle?.swapCandidates || [])
                        .filter((c) => c.shift_id !== activeEmp?.shift_id)
                        .map((c) => ({
                          value: String(c.id),
                          label: `${c.name} (${c.nik})`,
                          sublabel: `${c.shift_name} (${c.start_time}–${c.end_time})`,
                        }))}
                    />
                  </div>
                  <textarea
                    required
                    rows={2}
                    placeholder="Alasan tukar shift..."
                    value={swapForm.reason}
                    onChange={(e) => setSwapForm({ ...swapForm, reason: e.target.value })}
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs outline-none focus:border-[#2563EB]"
                  />
                  <button
                    type="submit"
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0F172A] py-3 text-xs font-bold text-white"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[#2563EB]" />
                    Kirim Pengajuan
                  </button>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Modal: ID Card Digital Karyawan */}
          <AnimatePresence>
            {showIdCard && activeEmp && (
              <DigitalIdCardModal
                employee={activeEmp}
                companyName={bundle?.settings?.company_name || 'PKG'}
                onClose={() => setShowIdCard(false)}
              />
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
