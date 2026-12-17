import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  BarChart3,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  Clock,
  CloudDownload,
  Database,
  Download,
  Edit3,
  FileCheck2,
  GitBranch,
  LayoutGrid,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Monitor,
  Plus,
  RefreshCw,
  ScanFace,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Timer,
  Trash2,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  type AppSettings,
  type AttendanceMode,
  type AttendanceRecord,
  type DashboardData,
  type Employee,
  type HolidayItem,
  type LeaveRequest,
  type OvertimeLog,
  type Shift,
  type ShiftRule,
  type SystemRole,
  type WorkLocation,
  formatDurationMinutes,
  formatIndonesianDate,
  getInitials,
  setOptimisticData,
  useFastQuery,
} from '@absensi/shared';
import { BrandMark } from '../components/BrandMark';
import { RingMetric } from '../components/RingMetric';
import { FaceEnrollModal } from '../components/FaceEnrollModal';
import { FaceCheckModal } from '../components/FaceCheckModal';
import { VoiceSettingsCard } from '../components/VoiceSettingsCard';
import { MonthlyRecapTab } from '../components/MonthlyRecapTab';
import { EmployeeSelect } from '../components/EmployeeSelect';
import { TestingPanel } from '../components/TestingPanel';
import { InteractiveMapPicker } from '../components/InteractiveMapPicker';

type PortalTab =
  | 'overview'
  | 'attendance'
  | 'monthly'
  | 'overtime'
  | 'employees'
  | 'approvals'
  | 'settings'
  | 'testing';

interface PortalPageProps {
  sseConnected: boolean;
  onSwitchToTerminal: () => void;
  initialTab?: PortalTab;
  currentUser: Employee;
  onLogout: () => void;
}

export default function PortalPage({
  sseConnected,
  onSwitchToTerminal,
  initialTab = 'overview',
  currentUser,
  onLogout,
}: PortalPageProps) {
  const isSuperAdmin = currentUser.system_role === 'SUPER_ADMIN';
  const [showTestingTab, setShowTestingTab] = useState(
    () => initialTab === 'testing' && currentUser.system_role === 'SUPER_ADMIN'
  );
  const [tab, setTab] = useState<PortalTab>(
    initialTab === 'testing' && currentUser.system_role !== 'SUPER_ADMIN' ? 'overview' : initialTab
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Masa Absen & Filters
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [reqFilter, setReqFilter] = useState<'ALL' | 'pending' | 'approved' | 'rejected'>('ALL');
  const [otFilter, setOtFilter] = useState<'ALL' | 'pending' | 'approved' | 'rejected'>('ALL');
  const [empSearch, setEmpSearch] = useState('');

  // Modals
  const [editingAtt, setEditingAtt] = useState<AttendanceRecord | null>(null);
  const [faceCheckAttId, setFaceCheckAttId] = useState<number | null>(null);
  const [enrollEmp, setEnrollEmp] = useState<Employee | null>(null);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({
    employee_id: 1,
    date: new Date().toISOString().slice(0, 10),
    clock_in: '08:30:00',
    clock_out: '17:30:00',
    status: 'Hadir',
    work_mode: 'WFO',
    notes: 'Input manual HR',
  });

  const [showAddEmp, setShowAddEmp] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [deletingEmp, setDeletingEmp] = useState<Employee | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [newEmp, setNewEmp] = useState({
    nik: '',
    name: '',
    email: '',
    department: 'Teknologi & Sistem',
    role: '',
    gender: 'L' as 'L' | 'P',
    pin: '1234',
    shift_id: 1,
    attendance_mode: 'TERMINAL_FACE' as AttendanceMode,
    location_id: 1,
    system_role: 'USER' as SystemRole,
    phone: '',
    leave_quota: 12,
  });

  const [showAddShift, setShowAddShift] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [newShift, setNewShift] = useState<{
    name: string;
    code: string;
    start_time: string;
    end_time: string;
    grace_minutes: number;
    is_flexible: boolean;
    required_work_minutes: number;
    work_days: number;
    work_days_mask: string;
    holiday_work: boolean;
    rules: ShiftRule[];
  }>({
    name: '',
    code: '',
    start_time: '08:00',
    end_time: '17:00',
    grace_minutes: 15,
    is_flexible: false,
    required_work_minutes: 540,
    work_days: 5,
    work_days_mask: '1,2,3,4,5',
    holiday_work: false,
    rules: [
      {
        days: [1, 2, 3, 4, 5],
        is_flexible: false,
        start_time: '08:00',
        end_time: '17:00',
        grace_minutes: 15,
        duration_minutes: 540,
      },
    ],
  });

  const calcRuleDurationMins = (startTime: string, endTime: string) => {
    const [sh, sm] = (startTime || '08:00').split(':').map(Number);
    const [eh, em] = (endTime || '17:00').split(':').map(Number);
    if (Number.isNaN(sh) || Number.isNaN(eh)) return 480;
    let diff = eh * 60 + em - (sh * 60 + sm);
    if (diff <= 0) diff += 1440;
    return Math.max(30, diff);
  };

  const WEEKDAY_OPTIONS = [
    { d: 1, label: 'Sen' },
    { d: 2, label: 'Sel' },
    { d: 3, label: 'Rab' },
    { d: 4, label: 'Kam' },
    { d: 5, label: 'Jum' },
    { d: 6, label: 'Sab' },
    { d: 0, label: 'Mng' },
  ] as const;

  const formatDaysBadge = (days: number[]) => {
    const set = new Set(days);
    const active = WEEKDAY_OPTIONS.filter((w) => set.has(w.d));
    if (active.length === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return 'Sen–Jum';
    if (active.length === 6 && [1, 2, 3, 4, 5, 6].every((d) => set.has(d))) return 'Sen–Sab';
    if (active.length === 7) return 'Setiap Hari';
    return active.map((w) => w.label).join(', ');
  };

  const parseMaskSet = (mask?: string, fallbackDays = 5) => {
    if (mask && mask.trim()) {
      const nums = mask
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
      if (nums.length > 0) return new Set(nums);
    }
    return new Set(fallbackDays === 6 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]);
  };

  const formatMaskSummary = (mask?: string, fallbackDays = 5) => {
    const set = parseMaskSet(mask, fallbackDays);
    const active = WEEKDAY_OPTIONS.filter((w) => set.has(w.d));
    if (active.length === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return 'Sen–Jum';
    if (active.length === 6 && [1, 2, 3, 4, 5, 6].every((d) => set.has(d))) return 'Sen–Sab';
    if (active.length === 7) return 'Setiap Hari';
    return active.map((w) => w.label).join(', ');
  };

  const formatShiftDur = (mins = 480) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}j ${m}m` : `${h} jam`;
  };

  const [toast, setToast] = useState<string | null>(null);

  const { data: dashboard, refresh: refreshDash } = useFastQuery<DashboardData>(
    'dashboard:today',
    '/api/dashboard'
  );

  const attUrl = useMemo(() => {
    const p = new URLSearchParams();
    if (startDate) p.set('start_date', startDate);
    if (endDate) p.set('end_date', endDate);
    if (statusFilter !== 'ALL') p.set('status', statusFilter);
    if (deptFilter !== 'ALL') p.set('department', deptFilter);
    if (search.trim()) p.set('search', search.trim());
    p.set('limit', '200');
    return `/api/attendance?${p.toString()}`;
  }, [startDate, endDate, statusFilter, deptFilter, search]);

  const { data: attendanceList = [], refresh: refreshAtt } = useFastQuery<AttendanceRecord[]>(
    `att:${startDate || 'all'}:${endDate || 'all'}:${statusFilter}:${deptFilter}:${search}`,
    attUrl
  );

  const { data: overtimeList = [], refresh: refreshOt } = useFastQuery<OvertimeLog[]>(
    'ot:all',
    '/api/overtime'
  );

  const { data: employees = [], refresh: refreshEmps } = useFastQuery<Employee[]>(
    'emp:all',
    '/api/employees'
  );

  const { data: requests = [], refresh: refreshReqs } = useFastQuery<LeaveRequest[]>(
    'req:all',
    '/api/requests'
  );

  const { data: shifts = [], refresh: refreshShifts } = useFastQuery<Shift[]>(
    'shifts:all',
    '/api/shifts'
  );

  const { data: settings, refresh: refreshSettings } = useFastQuery<AppSettings>(
    'settings:api',
    '/api/settings'
  );

  const { data: holidays = [], refresh: refreshHolidays } = useFastQuery<HolidayItem[]>(
    'holidays:all',
    '/api/holidays'
  );
  const { data: locations = [], refresh: refreshLocations } = useFastQuery<WorkLocation[]>(
    'locations:all',
    '/api/locations'
  );
  const [newHoliday, setNewHoliday] = useState({ date: '', name: '' });
  const [showLocModal, setShowLocModal] = useState(false);
  const [locForm, setLocForm] = useState<{
    id?: number;
    name: string;
    address: string;
    lat: string;
    lng: string;
    radius_meters: number;
  }>({ name: '', address: '', lat: '', lng: '', radius_meters: 150 });
  const [mapsQuery, setMapsQuery] = useState('');
  const [mapsResolving, setMapsResolving] = useState(false);

  const [updateStatus, setUpdateStatus] = useState<{
    commit?: string;
    message?: string;
    date?: string;
    branch?: string;
    remoteUrl?: string;
    updatesAvailableCount?: number;
    pendingCommits?: Array<{ hash: string; message: string; date: string }>;
    remoteError?: string | null;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [runningUpdate, setRunningUpdate] = useState(false);
  const [updateLogs, setUpdateLogs] = useState<string[]>([]);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const [settingsDraft, setSettingsDraft] = useState<Partial<AppSettings>>({});

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 3000);
  };

  const fetchSystemUpdateStatus = async (checkRemote = false) => {
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const res = await fetch(`/api/system/update-status${checkRemote ? '?checkRemote=1' : ''}`);
      const data = await res.json();
      if (res.ok) {
        setUpdateStatus(data);
        if (checkRemote) {
          if (data.remoteError) {
            setUpdateError(data.remoteError);
          } else if (data.updatesAvailableCount > 0) {
            showToast(`Tersedia ${data.updatesAvailableCount} pembaruan baru di GitHub`);
          } else {
            showToast('Sistem sudah memakai versi terbaru');
          }
        }
      }
    } catch {
      setUpdateError('Gagal menghubungi server untuk mengecek versi');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleRunSystemUpdate = async () => {
    setRunningUpdate(true);
    setUpdateError(null);
    setUpdateLogs([]);
    try {
      const res = await fetch('/api/system/update', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setUpdateError(data.error || 'Update sistem gagal');
        if (Array.isArray(data.steps)) setUpdateLogs(data.steps);
        return;
      }
      if (Array.isArray(data.steps)) setUpdateLogs(data.steps);
      if (data.restarting) {
        showToast('Backend diperbarui — server restart otomatis (±3 detik)...');
        setTimeout(() => {
          const waitHealth = async () => {
            for (let i = 0; i < 15; i++) {
              try {
                const h = await fetch('/health');
                if (h.ok) {
                  window.location.reload();
                  return;
                }
              } catch {
                // still restarting
              }
              await new Promise((r) => setTimeout(r, 1000));
            }
            window.location.reload();
          };
          void waitHealth();
        }, 1200);
      } else {
        showToast(
          data.updated
            ? `Sistem diperbarui ke versi ${data.commit}`
            : 'Sistem sudah versi terbaru'
        );
        void fetchSystemUpdateStatus(false);
      }
    } catch {
      setUpdateError('Koneksi terputus saat menjalankan update');
    } finally {
      setRunningUpdate(false);
    }
  };

  useEffect(() => {
    if (tab === 'settings' && isSuperAdmin && !updateStatus) {
      void fetchSystemUpdateStatus(false);
    }
  }, [tab, isSuperAdmin]);

  const handleDownloadBackup = async () => {
    try {
      const res = await fetch('/api/system/backup');
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showToast(d.error || 'Gagal mengunduh backup database');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `absensi-pkg-backup-${new Date().toISOString().slice(0, 10)}.db`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('File backup database (.db) diunduh');
    } catch {
      showToast('Gagal mengunduh backup database');
    }
  };

  const handleExportAttendanceCsv = async () => {
    try {
      const res = await fetch(`/api/attendance/export?start_date=${startDate}&end_date=${endDate}`);
      if (!res.ok) {
        showToast('Gagal mengekspor data absensi');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rekap-absensi-${startDate || 'semua'}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      showToast('Gagal mengekspor CSV');
    }
  };

  const applyMasaPreset = (preset: 'today' | '7d' | '30d' | 'all') => {
    const today = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      const s = fmt(today);
      setStartDate(s);
      setEndDate(s);
    } else if (preset === '7d') {
      const prev = new Date(Date.now() - 6 * 86400000);
      setStartDate(fmt(prev));
      setEndDate(fmt(today));
    } else {
      const prev = new Date(Date.now() - 29 * 86400000);
      setStartDate(fmt(prev));
      setEndDate(fmt(today));
    }
  };

  const departments = useMemo(() => {
    const s = new Set(employees.map((e) => e.department));
    return ['ALL', ...Array.from(s)];
  }, [employees]);

  const filteredRequests = useMemo(() => {
    if (reqFilter === 'ALL') return requests;
    return requests.filter((r) => r.status === reqFilter);
  }, [requests, reqFilter]);

  const filteredOvertime = useMemo(() => {
    if (otFilter === 'ALL') return overtimeList;
    return overtimeList.filter((o) => o.status === otFilter);
  }, [overtimeList, otFilter]);

  const handleSaveAttendance = async () => {
    if (!editingAtt) return;
    const res = await fetch(`/api/attendance/${editingAtt.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clock_in: editingAtt.clock_in,
        clock_out: editingAtt.clock_out,
        status: editingAtt.status,
        work_mode: editingAtt.work_mode,
        notes: editingAtt.notes,
      }),
    });
    if (res.ok) {
      setEditingAtt(null);
      showToast('Data kehadiran diperbarui & tersinkron ke Aplikasi Karyawan');
      void refreshAtt();
      void refreshDash();
    }
  };

  const handleManualEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/attendance/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(manualForm),
    });
    if (res.ok) {
      setShowManualModal(false);
      showToast('Kehadiran manual dicatat & dikirim ke Aplikasi Karyawan');
      void refreshAtt();
      void refreshDash();
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newEmp),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Gagal menambah karyawan');
      return;
    }
    setShowAddEmp(false);
    setNewEmp({
      nik: '',
      name: '',
      email: '',
      department: 'Teknologi & Sistem',
      role: '',
      gender: 'L',
      pin: '1234',
      shift_id: 1,
      attendance_mode: 'TERMINAL_FACE',
      location_id: 1,
      system_role: 'USER',
      phone: '',
      leave_quota: 12,
    });
    showToast('Karyawan baru berhasil didaftarkan');
    void refreshEmps();
    void refreshDash();
  };

  const handleUpdateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp) return;
    const res = await fetch(`/api/employees/${editingEmp.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: editingEmp.name,
        email: editingEmp.email || '',
        department: editingEmp.department,
        role: editingEmp.role,
        pin: editingEmp.pin,
        gender: editingEmp.gender,
        shift_id: editingEmp.shift_id,
        attendance_mode: editingEmp.attendance_mode || 'TERMINAL_FACE',
        location_id: editingEmp.location_id ?? 1,
        system_role: isSuperAdmin ? (editingEmp.system_role || 'USER') : undefined,
        phone: editingEmp.phone,
        leave_quota: editingEmp.leave_quota,
        status: editingEmp.status,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Gagal memperbarui data karyawan');
      return;
    }
    setEditingEmp(null);
    showToast('Data karyawan diperbarui');
    void refreshEmps();
    void refreshDash();
  };

  const handleDeleteEmployee = async () => {
    if (!deletingEmp) return;
    setDeletingBusy(true);
    try {
      const res = await fetch(`/api/employees/${deletingEmp.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Gagal menghapus karyawan');
        return;
      }
      showToast(`Karyawan ${deletingEmp.name} dihapus`);
      setDeletingEmp(null);
      void refreshEmps();
      void refreshAtt();
      void refreshOt();
      void refreshReqs();
      void refreshDash();
    } finally {
      setDeletingBusy(false);
    }
  };

  const handlePatchEmployeeAccess = async (
    emp: Employee,
    patch: { attendance_mode?: AttendanceMode; location_id?: number; system_role?: SystemRole }
  ) => {
    setOptimisticData<Employee[]>('emp:all', (prev = []) =>
      prev.map((item) => (item.id === emp.id ? { ...item, ...patch } : item))
    );
    const res = await fetch(`/api/employees/${emp.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showToast(data.error || 'Gagal memperbarui akses karyawan');
      void refreshEmps();
      return;
    }
    showToast(`Pengaturan akun ${emp.name} diperbarui`);
    void refreshEmps();
  };

  const handleResolveMaps = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? mapsQuery).trim();
    if (!q) {
      showToast('Paste link Google Maps atau koordinat terlebih dahulu');
      return;
    }
    setMapsResolving(true);
    try {
      const res = await fetch('/api/locations/resolve-gmaps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Gagal membaca link/koordinat Google Maps');
        return;
      }
      const list = Array.isArray(data.results) ? data.results : [];
      if (list.length > 0) {
        const picked = list[0];
        setLocForm((f) => ({
          ...f,
          name: f.name.trim() ? f.name : picked.name,
          address: picked.address || f.address,
          lat: Number(picked.lat).toFixed(6),
          lng: Number(picked.lng).toFixed(6),
        }));
        setMapsQuery('');
        showToast(`Koordinat Google Maps "${picked.name}" berhasil diambil`);
      } else {
        showToast('Titik koordinat tidak ditemukan pada link tersebut');
      }
    } catch {
      showToast('Koneksi gagal saat membaca link Maps');
    } finally {
      setMapsResolving(false);
    }
  };

  const handleMapCoordsPick = async (pickedLat: number, pickedLng: number) => {
    setLocForm((f) => ({
      ...f,
      lat: pickedLat.toFixed(6),
      lng: pickedLng.toFixed(6),
    }));
    try {
      const res = await fetch('/api/locations/resolve-gmaps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: `${pickedLat.toFixed(6)}, ${pickedLng.toFixed(6)}` }),
      });
      if (!res.ok) return;
      const data = await res.json();
      const first = Array.isArray(data.results) ? data.results[0] : null;
      if (first) {
        setLocForm((f) => ({
          ...f,
          name: f.name.trim() ? f.name : first.name,
          address: first.address || f.address,
        }));
      }
    } catch {
      // keep manual entry if offline
    }
  };

  const handleCaptureBrowserGps = () => {
    if (!navigator.geolocation) {
      showToast('Browser tidak mendukung geolocation');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocForm((f) => ({
          ...f,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        }));
        showToast(`Koordinat GPS diambil (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => showToast('Gagal membaca GPS perangkat (cek izin lokasi browser)'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleToggleTerminalAdmin = async (emp: Employee) => {
    const nextVal = !emp.is_terminal_admin;
    setOptimisticData<Employee[]>('emp:all', (prev = []) =>
      prev.map((item) => (item.id === emp.id ? { ...item, is_terminal_admin: nextVal } : item))
    );
    await fetch(`/api/employees/${emp.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_terminal_admin: nextVal }),
    });
    showToast(
      nextVal
        ? `${emp.name} diberi akses verifikasi admin Terminal`
        : `Akses admin Terminal ${emp.name} dicabut`
    );
    void refreshEmps();
  };

  const handleReviewRequest = async (reqId: number, status: 'approved' | 'rejected') => {
    setOptimisticData<LeaveRequest[]>('req:all', (prev = []) =>
      prev.map((r) => (r.id === reqId ? { ...r, status, reviewed_by: 'HR Admin' } : r))
    );
    await fetch(`/api/requests/${reqId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, reviewed_by: 'HR Admin' }),
    });
    showToast(status === 'approved' ? 'Pengajuan disetujui' : 'Pengajuan ditolak');
    void refreshReqs();
    void refreshDash();
  };

  const handleReviewOvertime = async (otId: number, status: 'approved' | 'rejected') => {
    setOptimisticData<OvertimeLog[]>('ot:all', (prev = []) =>
      prev.map((o) => (o.id === otId ? { ...o, status, reviewed_by: 'HR Admin' } : o))
    );
    await fetch(`/api/overtime/${otId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, reviewed_by: 'HR Admin' }),
    });
    showToast(status === 'approved' ? 'Lemburan disetujui' : 'Lemburan ditolak');
    void refreshOt();
    void refreshDash();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...settings, ...settingsDraft };
    await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    showToast('Pengaturan kantor & masa absen tersimpan');
    void refreshSettings();
  };

  const handleCreateShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const validRules = newShift.rules.filter((r) => r.days.length > 0);
    if (validRules.length === 0) {
      showToast('Centang minimal 1 hari kerja');
      return;
    }
    const res = await fetch('/api/shifts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...newShift, rules: validRules }),
    });
    if (res.ok) {
      setShowAddShift(false);
      setNewShift({
        name: '',
        code: '',
        start_time: '08:00',
        end_time: '17:00',
        grace_minutes: 15,
        is_flexible: false,
        required_work_minutes: 540,
        work_days: 5,
        work_days_mask: '1,2,3,4,5',
        holiday_work: false,
        rules: [
          {
            days: [1, 2, 3, 4, 5],
            is_flexible: false,
            start_time: '08:00',
            end_time: '17:00',
            grace_minutes: 15,
            duration_minutes: 540,
          },
        ],
      });
      showToast('Jadwal shift baru ditambahkan');
      void refreshShifts();
      void refreshEmps();
    }
  };

  const renderShiftConfigControls = <
    T extends {
      start_time: string;
      end_time: string;
      grace_minutes: number;
      is_flexible?: boolean;
      required_work_minutes?: number;
      work_days?: number;
      work_days_mask?: string;
      holiday_work?: boolean;
      rules?: ShiftRule[];
    },
  >(
    draft: T,
    setDraft: (next: T) => void
  ) => {
    const rules: ShiftRule[] =
      draft.rules && draft.rules.length > 0
        ? draft.rules
        : [
            {
              days: Array.from(parseMaskSet(draft.work_days_mask, draft.work_days ?? 5)),
              is_flexible: Boolean(draft.is_flexible),
              start_time: draft.start_time || '08:30',
              end_time: draft.end_time || '17:30',
              grace_minutes: Number(draft.grace_minutes ?? 15),
              duration_minutes: Boolean(draft.is_flexible)
                ? Number(draft.required_work_minutes ?? 480)
                : calcRuleDurationMins(draft.start_time || '08:30', draft.end_time || '17:30'),
            },
          ];

    const syncRules = (nextRules: ShiftRule[]) => {
      const allDays = nextRules.flatMap((r) => r.days);
      const primary = nextRules.find((r) => r.days.length > 0) || nextRules[0];
      setDraft({
        ...draft,
        rules: nextRules,
        work_days_mask: allDays.join(','),
        work_days: allDays.length || 5,
        is_flexible: Boolean(primary?.is_flexible),
        start_time: primary?.start_time || '08:30',
        end_time: primary?.end_time || '17:30',
        grace_minutes: Number(primary?.grace_minutes ?? 15),
        required_work_minutes: Number(primary?.duration_minutes ?? 480),
      });
    };

    const usedElsewhere = (ruleIdx: number) => {
      const s = new Set<number>();
      rules.forEach((r, idx) => {
        if (idx !== ruleIdx) r.days.forEach((d) => s.add(d));
      });
      return s;
    };

    const allAssignedDays = new Set(rules.flatMap((r) => r.days));

    const updateRule = (idx: number, patch: Partial<ShiftRule>) => {
      const next = rules.map((r, i) => {
        if (i !== idx) return r;
        const merged = { ...r, ...patch };
        if (!merged.is_flexible && (patch.start_time !== undefined || patch.end_time !== undefined || patch.is_flexible === false)) {
          merged.duration_minutes = calcRuleDurationMins(merged.start_time, merged.end_time);
        }
        return merged;
      });
      syncRules(next);
    };

    const toggleRuleDay = (idx: number, dayNum: number) => {
      if (usedElsewhere(idx).has(dayNum)) return;
      const cur = new Set(rules[idx].days);
      if (cur.has(dayNum)) cur.delete(dayNum);
      else cur.add(dayNum);
      const ordered = WEEKDAY_OPTIONS.map((w) => w.d).filter((d) => cur.has(d));
      updateRule(idx, { days: ordered });
    };

    const addRule = () => {
      syncRules([
        ...rules,
        {
          days: [],
          is_flexible: false,
          start_time: '08:00',
          end_time: '13:00',
          grace_minutes: 15,
          duration_minutes: 300,
        },
      ]);
    };

    const removeRule = (idx: number) => {
      if (rules.length <= 1) return;
      syncRules(rules.filter((_, i) => i !== idx));
    };

    return (
      <div className="space-y-3">
        {rules.map((rule, idx) => {
          const lockedSet = usedElsewhere(idx);
          const hasDays = rule.days.length > 0;
          return (
            <div
              key={idx}
              className="space-y-2.5 rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#1F1629]">
                  Aturan #{idx + 1}{' '}
                  {hasDays && (
                    <span className="font-normal text-[#78716C]">
                      ({formatDaysBadge(rule.days)})
                    </span>
                  )}
                </span>
                {rules.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeRule(idx)}
                    className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3 w-3" />
                    Hapus
                  </button>
                )}
              </div>

              {/* Checkbox Hari (Hari yang sudah dicentang di aturan lain terkunci) */}
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAY_OPTIONS.map((w) => {
                  const checked = rule.days.includes(w.d);
                  const locked = lockedSet.has(w.d);
                  return (
                    <label
                      key={w.d}
                      title={
                        locked
                          ? `${w.label} sudah dipakai di aturan lain`
                          : `Pilih hari ${w.label}`
                      }
                      className={`flex select-none flex-col items-center justify-center gap-0.5 rounded-xl border py-1.5 text-[10px] font-bold transition ${
                        locked
                          ? 'cursor-not-allowed border-[#EFECE4] bg-[#EFECE4]/60 text-[#B8B2A6] opacity-55'
                          : checked
                            ? 'cursor-pointer border-[#1F1629] bg-[#1F1629] text-white'
                            : 'cursor-pointer border-[#E6E1D6] bg-white text-[#57534E] hover:border-[#1F1629]/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={locked}
                        onChange={() => toggleRuleDay(idx, w.d)}
                        className="sr-only"
                      />
                      <span>{w.label}</span>
                      <span
                        className={`flex h-3 w-3 items-center justify-center rounded-[3px] border text-[8px] ${
                          locked
                            ? 'border-[#C8C2B8] bg-[#E6E1D6]'
                            : checked
                              ? 'border-white bg-[#E26D2A] text-white'
                              : 'border-[#D6D3D1] bg-white'
                        }`}
                      >
                        {checked && <Check className="h-2.5 w-2.5" />}
                      </span>
                    </label>
                  );
                })}
              </div>

              {/* Pengaturan jam kerja muncul otomatis begitu minimal 1 hari dicentang */}
              {hasDays ? (
                <div className="space-y-2 border-t border-[#E6E1D6] pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#EFECE4] p-0.5">
                      <button
                        type="button"
                        onClick={() => updateRule(idx, { is_flexible: false })}
                        className={`rounded-md px-2.5 py-1 text-[10px] font-bold ${
                          !rule.is_flexible ? 'bg-[#1F1629] text-white' : 'text-[#57534E]'
                        }`}
                      >
                        Jam Tetap
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRule(idx, { is_flexible: true })}
                        className={`rounded-md px-2.5 py-1 text-[10px] font-bold ${
                          rule.is_flexible ? 'bg-[#E26D2A] text-white' : 'text-[#57534E]'
                        }`}
                      >
                        Fleksibel
                      </button>
                    </div>
                    <span className="font-mono-num rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-[#1F1629] ring-1 ring-[#E6E1D6]">
                      Durasi: {formatShiftDur(rule.duration_minutes)}
                    </span>
                  </div>

                  {rule.is_flexible ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-[#78716C]">Target Jam</label>
                        <input
                          type="number"
                          min={1}
                          max={23}
                          value={Math.floor((rule.duration_minutes || 480) / 60)}
                          onChange={(e) => {
                            const h = Math.max(1, Number(e.target.value) || 0);
                            const m = (rule.duration_minutes || 480) % 60;
                            updateRule(idx, { duration_minutes: h * 60 + m });
                          }}
                          className="font-mono-num mt-0.5 w-full rounded-xl border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-[#1C1917]"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#78716C]">Menit</label>
                        <input
                          type="number"
                          min={0}
                          max={59}
                          value={(rule.duration_minutes || 480) % 60}
                          onChange={(e) => {
                            const h = Math.floor((rule.duration_minutes || 480) / 60);
                            const m = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                            updateRule(idx, { duration_minutes: h * 60 + m });
                          }}
                          className="font-mono-num mt-0.5 w-full rounded-xl border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-[#1C1917]"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] text-[#78716C]">Masuk</label>
                        <input
                          type="time"
                          value={rule.start_time}
                          onChange={(e) => updateRule(idx, { start_time: e.target.value })}
                          className="mt-0.5 w-full rounded-xl border border-[#E6E1D6] bg-white px-2 py-1.5 text-[#1C1917]"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#78716C]">Pulang</label>
                        <input
                          type="time"
                          value={rule.end_time}
                          onChange={(e) => updateRule(idx, { end_time: e.target.value })}
                          className="mt-0.5 w-full rounded-xl border border-[#E6E1D6] bg-white px-2 py-1.5 text-[#1C1917]"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#78716C]">Tol. (m)</label>
                        <input
                          type="number"
                          value={rule.grace_minutes}
                          onChange={(e) =>
                            updateRule(idx, { grace_minutes: Number(e.target.value) })
                          }
                          className="font-mono-num mt-0.5 w-full rounded-xl border border-[#E6E1D6] bg-white px-2 py-1.5 text-[#1C1917]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#D6D3D1] bg-white/60 px-3 py-2 text-center text-[10px] text-[#78716C]">
                  Centang hari di atas untuk memunculkan pengaturan jam kerja.
                </div>
              )}
            </div>
          );
        })}

        {allAssignedDays.size < 7 && (
          <button
            type="button"
            onClick={addRule}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#1F1629]/30 bg-white py-2 text-[11px] font-bold text-[#1F1629] hover:bg-[#FAF9F6]"
          >
            <Plus className="h-3.5 w-3.5 text-[#E26D2A]" />
            Tambah Aturan Hari (mis. Sabtu Setengah Hari)
          </button>
        )}

        {/* Checkbox Tanggal Merah */}
        <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] px-3 py-2.5">
          <div>
            <div className="text-[11px] font-bold text-[#1F1629]">Tanggal Merah Tetap Masuk</div>
            <div className="text-[10px] text-[#78716C]">
              {draft.holiday_work
                ? 'Masuk kerja meski tanggal merah nasional'
                : 'Libur mengikuti daftar tanggal merah nasional'}
            </div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(draft.holiday_work)}
            onChange={(e) => setDraft({ ...draft, holiday_work: e.target.checked })}
            className="h-4 w-4 accent-[#E26D2A]"
          />
        </label>
      </div>
    );
  };

  const handleUpdateShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingShift) return;
    const res = await fetch(`/api/shifts/${editingShift.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingShift),
    });
    if (res.ok) {
      setEditingShift(null);
      showToast('Jadwal shift diperbarui');
      void refreshShifts();
      void refreshEmps();
    }
  };

  const navItems: Array<{ id: PortalTab; label: string; icon: typeof LayoutGrid; badge?: number }> = [
    { id: 'overview', label: 'Ringkasan', icon: LayoutGrid },
    { id: 'attendance', label: 'Masa & Data Absen', icon: Calendar },
    { id: 'monthly', label: 'Rekap Bulanan', icon: BarChart3 },
    { id: 'overtime', label: 'Data Lemburan', icon: Timer, badge: dashboard?.kpi.pendingOvertime || 0 },
    { id: 'approvals', label: 'Cuti & Izin', icon: FileCheck2, badge: dashboard?.kpi.pendingRequests || 0 },
    { id: 'employees', label: 'Karyawan & Wajah', icon: Users },
    { id: 'settings', label: 'Shift & Pengaturan', icon: Settings },
    ...(isSuperAdmin && showTestingTab
      ? [{ id: 'testing' as PortalTab, label: 'Testing (Sementara)', icon: Wrench }]
      : []),
  ];

  const kpi = dashboard?.kpi;
  const currentNav = navItems.find((n) => n.id === tab);

  return (
    <div className="flex min-h-screen bg-[#F5F3EE] text-[#1C1917]">
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 rounded-2xl border border-[#1F1629]/15 bg-[#1F1629] px-4 py-3 text-xs font-medium text-[#F5F3EE] shadow-xl"
          >
            <CheckCircle2 className="h-4 w-4 text-[#E26D2A]" />
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-[#1F1629]/40 lg:hidden"
        />
      )}

      {/* Left Editorial Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-[#E6E1D6] bg-white transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center gap-3 border-b border-[#EFECE4] px-5 py-5">
          <BrandMark className="h-9 w-9 shrink-0" />
          <div className="min-w-0">
            <div className="truncate text-sm font-extrabold tracking-tight text-[#1F1629]">
              PKG HR
            </div>
            <div className="truncate text-[11px] font-medium text-[#78716C]">
              {settings?.company_name || 'PKG'}
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3.5">
          <div className="px-3 pb-1.5 pt-2 text-[10px] font-bold uppercase tracking-widest text-[#A8A29E]">
            Operasional HR
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`relative flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition ${
                  active ? 'text-white' : 'text-[#57534E] hover:bg-[#F5F3EE] hover:text-[#1C1917]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="portal-sidebar-pill"
                    className="absolute inset-0 rounded-xl bg-[#1F1629]"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-[#E26D2A]' : 'text-[#78716C]'}`} />
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`relative z-10 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      active ? 'bg-[#E26D2A] text-white' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-[#EFECE4] p-3.5">
          <button
            onClick={onSwitchToTerminal}
            className="flex w-full items-center justify-between rounded-xl bg-[#F5F3EE] px-3.5 py-2.5 text-xs font-bold text-[#1F1629] transition hover:bg-[#EAE5DB]"
          >
            <span className="flex items-center gap-2">
              <Monitor className="h-4 w-4 text-[#E26D2A]" />
              Terminal Wajah Kiosk
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[#78716C]" />
          </button>

          <a
            href={
              typeof window !== 'undefined' && window.location.port === '5173'
                ? `${window.location.protocol}//${window.location.hostname}:5174`
                : '/mobile/'
            }
            target="_blank"
            rel="noreferrer"
            className="flex w-full items-center justify-between rounded-xl border border-[#E6E1D6] bg-white px-3.5 py-2 text-xs font-semibold text-[#57534E] transition hover:bg-[#FAF9F6]"
          >
            <span className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-[#78716C]" />
              Aplikasi Karyawan
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[#A8A29E]" />
          </a>

          <div className="flex items-center justify-between rounded-xl bg-[#FAF9F6] px-3 py-2 ring-1 ring-[#EFECE4]">
            <div className="min-w-0">
              <div className="truncate text-[11px] font-bold text-[#1F1629]">{currentUser.name}</div>
              <div className="font-mono-num truncate text-[10px] text-[#78716C]">
                {currentUser.nik} • {currentUser.system_role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin HR'}
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Keluar / Kunci Portal"
              className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#E6E1D6] bg-[#F5F3EE]/90 px-4 py-4 backdrop-blur-md sm:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl border border-[#E6E1D6] bg-white p-2 text-[#57534E] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#1F1629]">
                {currentNav?.label}
              </h1>
              <p className="text-xs text-[#78716C]">
                {new Date().toLocaleDateString('id-ID', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 rounded-full border border-[#E6E1D6] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] sm:flex">
              <span
                className={`h-2 w-2 rounded-full ${
                  sseConnected ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
              />
              {sseConnected ? 'Sinkronisasi Real-Time' : 'Mode Lokal'}
            </div>
            <button
              onClick={onSwitchToTerminal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F1629] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#312340]"
            >
              <ScanFace className="h-4 w-4 text-[#E26D2A]" />
              <span className="hidden sm:inline">Buka Terminal Wajah</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8">
          <AnimatePresence mode="wait">
            {/* OVERVIEW: ASYMMETRIC BENTO GRID */}
            {tab === 'overview' && (
              <motion.div
                key="overview"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                {/* Top Bento Row */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Hero Plum Attendance Card */}
                  <div className="flex flex-col justify-between rounded-3xl bg-[#1F1629] p-6 text-[#F5F3EE] lg:col-span-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-widest text-[#E26D2A]">
                          Ringkasan Hari Ini
                        </span>
                        <h2 className="font-serif-display mt-1 text-3xl leading-tight text-white">
                          Kehadiran & Biometrik Tim
                        </h2>
                      </div>
                      <RingMetric
                        value={kpi?.attendanceRate ?? 0}
                        size={78}
                        strokeWidth={6}
                        color="#E26D2A"
                        trackColor="rgba(255,255,255,0.12)"
                        label={`${kpi?.attendanceRate ?? 0}%`}
                        sublabel="Hadir"
                      />
                    </div>

                    <div className="mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-4">
                      <div>
                        <div className="font-mono-num text-xl font-bold text-white">
                          {kpi?.presentCount ?? 0}/{kpi?.totalEmployees ?? 0}
                        </div>
                        <div className="text-[11px] text-white/60">Masuk Kerja</div>
                      </div>
                      <div>
                        <div className="font-mono-num text-xl font-bold text-emerald-400">
                          {kpi?.onTimeCount ?? 0}
                        </div>
                        <div className="text-[11px] text-white/60">Tepat Waktu</div>
                      </div>
                      <div>
                        <div className="font-mono-num text-xl font-bold text-amber-400">
                          {kpi?.lateCount ?? 0}
                        </div>
                        <div className="text-[11px] text-white/60">Terlambat</div>
                      </div>
                    </div>
                  </div>

                  {/* Secondary Modular Bento Cards */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-7">
                    <div className="flex flex-col justify-between rounded-3xl border border-[#E6E1D6] bg-white p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#78716C]">Biometrik Wajah</span>
                        <ScanFace className="h-4 w-4 text-[#E26D2A]" />
                      </div>
                      <div className="my-3">
                        <div className="font-mono-num text-3xl font-extrabold text-[#1C1917]">
                          {kpi?.faceEnrolledCount ?? 0}
                          <span className="text-base font-medium text-[#A8A29E]">
                            /{kpi?.totalEmployees ?? 0}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#78716C]">Karyawan terdaftar wajah</p>
                      </div>
                      <button
                        onClick={() => setTab('employees')}
                        className="text-left text-xs font-bold text-[#1F1629] hover:text-[#E26D2A]"
                      >
                        Daftarkan wajah →
                      </button>
                    </div>

                    <div className="flex flex-col justify-between rounded-3xl border border-[#E6E1D6] bg-white p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#78716C]">Antrean Lemburan</span>
                        <Timer className="h-4 w-4 text-[#E26D2A]" />
                      </div>
                      <div className="my-3">
                        <div className="font-mono-num text-3xl font-extrabold text-[#1C1917]">
                          {kpi?.pendingOvertime ?? 0}
                        </div>
                        <p className="mt-1 text-xs text-[#78716C]">Menunggu persetujuan HR</p>
                      </div>
                      <button
                        onClick={() => setTab('overtime')}
                        className="text-left text-xs font-bold text-[#1F1629] hover:text-[#E26D2A]"
                      >
                        Proses lemburan →
                      </button>
                    </div>

                    <div className="flex flex-col justify-between rounded-3xl border border-[#E6E1D6] bg-white p-5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#78716C]">Cuti & Izin</span>
                        <FileCheck2 className="h-4 w-4 text-[#E26D2A]" />
                      </div>
                      <div className="my-3">
                        <div className="font-mono-num text-3xl font-extrabold text-[#1C1917]">
                          {kpi?.pendingRequests ?? 0}
                        </div>
                        <p className="mt-1 text-xs text-[#78716C]">Permohonan aktif</p>
                      </div>
                      <button
                        onClick={() => setTab('approvals')}
                        className="text-left text-xs font-bold text-[#1F1629] hover:text-[#E26D2A]"
                      >
                        Tinjau izin/cuti →
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bottom Bento: Trend + Live Check-ins */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <div className="rounded-3xl border border-[#E6E1D6] bg-white p-6 lg:col-span-7">
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#1F1629]">
                          Grafik Kehadiran 7 Hari Kerja
                        </h3>
                        <p className="text-xs text-[#78716C]">
                          Proporsi tepat waktu vs terlambat harian
                        </p>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-[#57534E]">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-xs bg-[#1F1629]" /> Tepat Waktu
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-xs bg-[#E26D2A]" /> Terlambat
                        </span>
                      </div>
                    </div>

                    <div className="flex h-48 items-end justify-between gap-3 border-b border-[#EFECE4] pb-3">
                      {(dashboard?.trend || []).map((day) => {
                        const maxVal = Math.max(kpi?.totalEmployees || 8, 8);
                        const onTimeH = Math.round((day.on_time / maxVal) * 145);
                        const lateH = Math.round((day.late / maxVal) * 145);
                        return (
                          <div key={day.date} className="flex flex-1 flex-col items-center gap-2">
                            <span className="font-mono-num text-[11px] font-semibold text-[#57534E]">
                              {day.total}
                            </span>
                            <div className="flex w-full max-w-[38px] flex-col-reverse overflow-hidden rounded-lg bg-[#F5F3EE]">
                              <motion.div
                                initial={{ height: 0 }}
                                animate={{ height: onTimeH }}
                                transition={{ duration: 0.4 }}
                                className="w-full bg-[#1F1629]"
                              />
                              <motion.div
                                initial={{ height: 0 }}
                                animate={{ height: lateH }}
                                transition={{ duration: 0.4, delay: 0.08 }}
                                className="w-full bg-[#E26D2A]"
                              />
                            </div>
                            <span className="font-mono-num text-[11px] text-[#78716C]">
                              {day.date.slice(5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {(dashboard?.departments || []).map((d) => {
                        const pct = d.total > 0 ? Math.round((d.present / d.total) * 100) : 0;
                        return (
                          <div
                            key={d.department}
                            className="rounded-2xl bg-[#FAF9F6] p-3.5 ring-1 ring-[#EFECE4]"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-[#1C1917]">{d.department}</span>
                              <span className="font-mono-num text-[#78716C]">
                                {d.present}/{d.total}
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E6E1D6]">
                              <div
                                className="h-full rounded-full bg-[#E26D2A] transition-all duration-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Live Activity Feed */}
                  <div className="rounded-3xl border border-[#E6E1D6] bg-white p-6 lg:col-span-5">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-[#1F1629]">Aktivitas Masuk & Pulang</h3>
                        <p className="text-xs text-[#78716C]">
                          Otomatis tersinkron dengan Aplikasi Karyawan
                        </p>
                      </div>
                      <button
                        onClick={() => void refreshDash()}
                        className="rounded-xl border border-[#E6E1D6] p-2 text-[#57534E] hover:bg-[#F5F3EE]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="max-h-[380px] divide-y divide-[#EFECE4] overflow-y-auto pr-1">
                      {(dashboard?.recentFeed || []).map((rec) => (
                        <div
                          key={`${rec.id}-${rec.clock_out || rec.clock_in}`}
                          className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {rec.selfie_in ? (
                              <img
                                src={rec.selfie_in}
                                alt={rec.name}
                                className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-[#E6E1D6]"
                              />
                            ) : (
                              <div
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                                style={{ backgroundColor: rec.avatar_color || '#1F1629' }}
                              >
                                {getInitials(rec.name || 'K')}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-[#1C1917]">
                                {rec.name}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#78716C]">
                                <span>{rec.work_mode}</span>
                                <span>•</span>
                                <span>
                                  {rec.face_confidence
                                    ? `Wajah ${rec.face_confidence}%`
                                    : rec.method_in}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <div className="font-mono-num text-xs font-bold text-[#1F1629]">
                              {rec.clock_out ? `Pulang ${rec.clock_out}` : `Masuk ${rec.clock_in}`}
                            </div>
                            <span
                              className={`mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                rec.status === 'Terlambat'
                                  ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                              }`}
                            >
                              {rec.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* MASA & DATA ABSEN */}
            {tab === 'attendance' && (
              <motion.div
                key="attendance"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="rounded-3xl border border-[#E6E1D6] bg-white"
              >
                {/* Masa Absen Preset + Custom Range */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#1F1629]">Masa Absen:</span>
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
                        onClick={() => applyMasaPreset(p.id)}
                        className="rounded-lg border border-[#E6E1D6] bg-[#FAF9F6] px-2.5 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#EFECE4]"
                      >
                        {p.label}
                      </button>
                    ))}
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="rounded-lg border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-xs text-[#1C1917]"
                    />
                    <span className="text-xs text-[#A8A29E]">s/d</span>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="rounded-lg border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-xs text-[#1C1917]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A8A29E]" />
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Cari nama/NIK..."
                        className="rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] py-1.5 pl-8 pr-3 text-xs text-[#1C1917] outline-none focus:border-[#1F1629]"
                      />
                    </div>
                    <select
                      value={deptFilter}
                      onChange={(e) => setDeptFilter(e.target.value)}
                      className="rounded-xl border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-xs text-[#1C1917]"
                    >
                      {departments.map((d) => (
                        <option key={d} value={d}>
                          {d === 'ALL' ? 'Semua Dept' : d}
                        </option>
                      ))}
                    </select>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="rounded-xl border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-xs text-[#1C1917]"
                    >
                      <option value="ALL">Semua Status</option>
                      <option value="Hadir">Hadir</option>
                      <option value="Terlambat">Terlambat</option>
                    </select>
                    <button
                      onClick={() => setShowManualModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E1D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F3EE]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Input Manual
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportAttendanceCsv()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F1629] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#312340]"
                    >
                      <Download className="h-3.5 w-3.5 text-[#E26D2A]" />
                      Export CSV
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#EFECE4] bg-[#FAF9F6] text-[#78716C]">
                      <tr>
                        <th className="px-5 py-3.5 font-semibold">Tanggal</th>
                        <th className="px-5 py-3.5 font-semibold">Karyawan</th>
                        <th className="px-5 py-3.5 font-semibold">Verifikasi Wajah / Metode</th>
                        <th className="px-5 py-3.5 font-semibold">Masuk</th>
                        <th className="px-5 py-3.5 font-semibold">Pulang</th>
                        <th className="px-5 py-3.5 font-semibold">Durasi</th>
                        <th className="px-5 py-3.5 font-semibold">Status</th>
                        <th className="px-5 py-3.5 text-right font-semibold">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE4]">
                      {attendanceList.map((row) => (
                        <tr key={row.id} className="hover:bg-[#FAF9F6]">
                          <td className="font-mono-num whitespace-nowrap px-5 py-3.5 text-[#57534E]">
                            {formatIndonesianDate(row.date)}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2.5">
                              {row.selfie_in ? (
                                <img
                                  src={row.selfie_in}
                                  alt={row.name}
                                  className="h-8 w-8 rounded-full object-cover ring-1 ring-[#E6E1D6]"
                                />
                              ) : (
                                <div
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                                  style={{ backgroundColor: row.avatar_color || '#1F1629' }}
                                >
                                  {getInitials(row.name || 'K')}
                                </div>
                              )}
                              <div>
                                <div className="font-bold text-[#1C1917]">{row.name}</div>
                                <div className="font-mono-num text-[11px] text-[#78716C]">
                                  {row.nik} • {row.department}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-md bg-[#F5F3EE] px-2 py-0.5 font-semibold text-[#1F1629]">
                                {row.work_mode}
                              </span>
                              {row.face_confidence ? (
                                <span className="font-mono-num rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                  Wajah {row.face_confidence}%
                                </span>
                              ) : row.method_in === 'MOBILE_GPS_PHOTO' ? (
                                <span className="font-mono-num rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                                  GPS Foto ({row.distance_meters ?? 0}m)
                                </span>
                              ) : null}
                            </div>
                            <div className="font-mono-num mt-0.5 text-[10px] text-[#A8A29E]">
                              {row.gps_guard_status === 'VERIFIED_GPS'
                                ? `${row.location_in || 'GPS'} • Anti-Fake OK`
                                : row.method_in || '-'}
                            </div>
                          </td>
                          <td className="font-mono-num px-5 py-3.5 font-bold text-[#1C1917]">
                            {row.clock_in || '-'}
                          </td>
                          <td className="font-mono-num px-5 py-3.5 font-semibold text-[#57534E]">
                            {row.clock_out || '-'}
                          </td>
                          <td className="font-mono-num px-5 py-3.5 text-[#57534E]">
                            {formatDurationMinutes(row.work_minutes)}
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                row.status === 'Terlambat'
                                  ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                              }`}
                            >
                              {row.status}
                              {row.late_minutes > 0 ? ` (${row.late_minutes}m)` : ''}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => setFaceCheckAttId(row.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E6E1D6] bg-[#FAF9F6] px-2.5 py-1.5 text-[11px] font-semibold text-[#1F1629] hover:bg-[#EFECE4]"
                              >
                                <ScanFace className="h-3 w-3 text-[#E26D2A]" />
                                Cek Wajah
                              </button>
                              <button
                                onClick={() => setEditingAtt({ ...row })}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1C1917] hover:bg-[#F5F3EE]"
                              >
                                <Edit3 className="h-3 w-3" />
                                Koreksi
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {/* REKAP BULANAN SIAP PAYROLL */}
            {tab === 'monthly' && (
              <motion.div
                key="monthly"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <MonthlyRecapTab
                  departments={departments.filter((d) => d !== 'ALL')}
                  onToast={showToast}
                />
              </motion.div>
            )}

            {/* DATA LEMBURAN */}
            {tab === 'overtime' && (
              <motion.div
                key="overtime"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {(
                      [
                        { id: 'ALL', label: 'Semua Lemburan' },
                        { id: 'pending', label: 'Menunggu' },
                        { id: 'approved', label: 'Disetujui' },
                        { id: 'rejected', label: 'Ditolak' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setOtFilter(f.id)}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                          otFilter === f.id
                            ? 'bg-[#1F1629] text-white'
                            : 'border border-[#E6E1D6] bg-white text-[#57534E] hover:bg-[#FAF9F6]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-[#78716C]">
                    Semua persetujuan lemburan langsung masuk ke Aplikasi Karyawan.
                  </p>
                </div>

                <div className="space-y-3">
                  {filteredOvertime.map((ot) => (
                    <div
                      key={ot.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#E6E1D6] bg-white p-5"
                    >
                      <div className="flex items-start gap-3.5">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: ot.avatar_color || '#1F1629' }}
                        >
                          {getInitials(ot.name || 'K')}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#1C1917]">{ot.name}</span>
                            <span className="font-mono-num text-xs text-[#78716C]">({ot.nik})</span>
                            <span className="rounded-md bg-[#F5F3EE] px-2 py-0.5 font-mono-num text-[11px] font-semibold text-[#1F1629]">
                              {ot.date} • {ot.start_time}–{ot.end_time || 'Berjalan'}
                            </span>
                            <span className="rounded-md bg-amber-50 px-2 py-0.5 font-mono-num text-[11px] font-bold text-amber-800">
                              {formatDurationMinutes(ot.duration_minutes)}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-[#57534E]">{ot.task_description}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {ot.status === 'pending' ? (
                          <>
                            <button
                              onClick={() => void handleReviewOvertime(ot.id, 'rejected')}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <X className="h-3.5 w-3.5" />
                              Tolak
                            </button>
                            <button
                              onClick={() => void handleReviewOvertime(ot.id, 'approved')}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#1F1629] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#312340]"
                            >
                              <Check className="h-3.5 w-3.5 text-[#E26D2A]" />
                              Setujui Lembur
                            </button>
                          </>
                        ) : (
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${
                              ot.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                                : 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                            }`}
                          >
                            {ot.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* APPROVAL CUTI & IZIN */}
            {tab === 'approvals' && (
              <motion.div
                key="approvals"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-4"
              >
                <div className="flex items-center gap-2">
                  {(
                    [
                      { id: 'ALL', label: 'Semua' },
                      { id: 'pending', label: 'Menunggu' },
                      { id: 'approved', label: 'Disetujui' },
                      { id: 'rejected', label: 'Ditolak' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setReqFilter(f.id)}
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                        reqFilter === f.id
                          ? 'bg-[#1F1629] text-white'
                          : 'border border-[#E6E1D6] bg-white text-[#57534E]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-3">
                  {filteredRequests.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#E6E1D6] bg-white p-5"
                    >
                      <div className="flex items-start gap-3.5">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: r.avatar_color || '#1F1629' }}
                        >
                          {getInitials(r.name || 'K')}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#1C1917]">{r.name}</span>
                            <span className="font-mono-num text-xs text-[#78716C]">({r.nik})</span>
                            <span className="rounded-md bg-[#F5F3EE] px-2 py-0.5 text-[11px] font-bold text-[#1F1629]">
                              {r.type} • {r.days_count || 1} hari
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[#57534E]">{r.reason}</p>
                          <p className="font-mono-num mt-1.5 text-[11px] text-[#A8A29E]">
                            {r.start_date} s/d {r.end_date}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {r.status === 'pending' ? (
                          <>
                            <button
                              onClick={() => void handleReviewRequest(r.id, 'rejected')}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
                            >
                              <X className="h-3.5 w-3.5" />
                              Tolak
                            </button>
                            <button
                              onClick={() => void handleReviewRequest(r.id, 'approved')}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#1F1629] px-3.5 py-2 text-xs font-semibold text-white"
                            >
                              <Check className="h-3.5 w-3.5 text-[#E26D2A]" />
                              Setujui
                            </button>
                          </>
                        ) : (
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${
                              r.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                                : 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                            }`}
                          >
                            {r.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* KARYAWAN & BIOMETRIK WAJAH (TABEL) */}
            {tab === 'employees' && (
              <motion.div
                key="employees"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="rounded-3xl border border-[#E6E1D6] bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] p-5">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A8A29E]" />
                    <input
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                      placeholder="Cari nama, NIK, atau departemen..."
                      className="w-64 rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] py-2 pl-8 pr-3 text-xs text-[#1C1917] outline-none focus:border-[#1F1629]"
                    />
                  </div>

                  <button
                    onClick={() => setShowAddEmp(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F1629] px-4 py-2 text-xs font-semibold text-white hover:bg-[#312340]"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-[#E26D2A]" />
                    Tambah Karyawan
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#EFECE4] bg-[#FAF9F6] text-[#78716C] whitespace-nowrap">
                      <tr>
                        <th className="px-4 py-3.5 font-semibold">Karyawan</th>
                        <th className="px-4 py-3.5 font-semibold">Departemen &amp; Jabatan</th>
                        <th className="px-4 py-3.5 font-semibold">Shift &amp; Cuti</th>
                        <th className="px-4 py-3.5 font-semibold">Metode &amp; Tempat Absen</th>
                        <th className="px-4 py-3.5 font-semibold">Role Akses</th>
                        <th className="px-4 py-3.5 font-semibold">Wajah</th>
                        <th className="px-4 py-3.5 font-semibold">Admin Terminal</th>
                        <th className="px-4 py-3.5 text-right font-semibold">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE4]">
                      {employees
                        .filter((emp) => {
                          const q = empSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            emp.name.toLowerCase().includes(q) ||
                            emp.nik.toLowerCase().includes(q) ||
                            emp.department.toLowerCase().includes(q)
                          );
                        })
                        .map((emp) => (
                          <tr key={emp.id} className="hover:bg-[#FAF9F6]">
                            <td className="px-4 py-3.5">
                              <div className="flex items-center gap-3">
                                <div className="relative shrink-0">
                                  {emp.face_photo ? (
                                    <img
                                      src={emp.face_photo}
                                      alt={emp.name}
                                      className="h-9 w-9 rounded-full object-cover ring-1 ring-[#E6E1D6]"
                                    />
                                  ) : (
                                    <div
                                      className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold text-white"
                                      style={{ backgroundColor: emp.avatar_color }}
                                    >
                                      {getInitials(emp.name)}
                                    </div>
                                  )}
                                  {emp.face_enrolled && (
                                    <span
                                      title="Wajah Terdaftar"
                                      className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-white shadow-xs"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                    </span>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 whitespace-nowrap font-bold text-[#1C1917]">
                                    <span>{emp.name}</span>
                                    {emp.face_enrolled && (
                                      <CheckCircle2
                                        className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                                        aria-label="Wajah Terdaftar"
                                      />
                                    )}
                                  </div>
                                  <div className="font-mono-num whitespace-nowrap text-[11px] text-[#78716C]">
                                    {emp.nik}{emp.email ? ` • ${emp.email}` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <div className="font-semibold text-[#1C1917]">{emp.role}</div>
                              <div className="text-[11px] text-[#78716C]">{emp.department}</div>
                            </td>

                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 font-medium text-[#1C1917]">
                                <span>{emp.shift_name}</span>
                                {emp.is_flexible && (
                                  <span className="rounded bg-[#E26D2A]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#B85015]">
                                    Fleksibel
                                  </span>
                                )}
                                <span className="rounded bg-[#F5F3EE] px-1.5 py-0.5 text-[10px] font-semibold text-[#57534E]">
                                  {formatMaskSummary(emp.work_days_mask, emp.work_days)}
                                </span>
                              </div>
                              <div className="font-mono-num text-[11px] text-[#78716C]">
                                {emp.is_flexible
                                  ? `Durasi ${formatShiftDur(emp.required_work_minutes)}`
                                  : `${emp.start_time}–${emp.end_time} (${formatShiftDur(emp.required_work_minutes)})`}{' '}
                                • {emp.holiday_work ? 'Tgl Merah Masuk' : 'Tgl Merah Libur'}
                              </div>
                            </td>

                            <td className="px-4 py-3.5">
                              <div className="w-[144px] space-y-1.5">
                                <select
                                  value={emp.attendance_mode || 'TERMINAL_FACE'}
                                  onChange={(e) =>
                                    void handlePatchEmployeeAccess(emp, {
                                      attendance_mode: e.target.value as AttendanceMode,
                                    })
                                  }
                                  className={`h-8 w-full rounded-lg border px-2 text-[11px] font-bold ${
                                    emp.attendance_mode === 'MOBILE_GPS'
                                      ? 'border-sky-200 bg-sky-50 text-sky-900'
                                      : emp.attendance_mode === 'BOTH'
                                        ? 'border-[#E26D2A]/40 bg-amber-50 text-[#9A3412]'
                                        : 'border-[#E6E1D6] bg-white text-[#1F1629]'
                                  }`}
                                >
                                  <option value="TERMINAL_FACE">Terminal Wajah</option>
                                  <option value="MOBILE_GPS">GPS & Foto (HP)</option>
                                  <option value="BOTH">Terminal + GPS HP</option>
                                </select>
                                {(emp.attendance_mode === 'MOBILE_GPS' ||
                                  emp.attendance_mode === 'BOTH') && (
                                  <select
                                    value={emp.location_id ?? 1}
                                    onChange={(e) =>
                                      void handlePatchEmployeeAccess(emp, {
                                        location_id: Number(e.target.value),
                                      })
                                    }
                                    className="h-7 w-full rounded-lg border border-[#E6E1D6] bg-[#FAF9F6] px-2 text-[10px] font-semibold text-[#57534E]"
                                  >
                                    {locations.map((l) => (
                                      <option key={l.id} value={l.id}>
                                        {l.name} ({l.radius_meters}m)
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            </td>

                            <td className="px-4 py-3.5">
                              {isSuperAdmin && emp.nik !== 'A001' ? (
                                <select
                                  value={emp.system_role || 'USER'}
                                  onChange={(e) =>
                                    void handlePatchEmployeeAccess(emp, {
                                      system_role: e.target.value as SystemRole,
                                    })
                                  }
                                  className={`h-8 w-[124px] rounded-lg border px-2 text-[11px] font-bold ${
                                    emp.system_role === 'SUPER_ADMIN'
                                      ? 'border-[#1F1629] bg-[#1F1629] text-white'
                                      : emp.system_role === 'HR_ADMIN'
                                        ? 'border-[#E26D2A]/40 bg-amber-50 text-[#9A3412]'
                                        : 'border-[#E6E1D6] bg-white text-[#57534E]'
                                  }`}
                                >
                                  <option value="USER">Karyawan</option>
                                  <option value="HR_ADMIN">Admin HR</option>
                                  <option value="SUPER_ADMIN">Super Admin</option>
                                </select>
                              ) : (
                                <span
                                  className={`inline-flex h-8 w-[124px] items-center justify-center whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold ${
                                    emp.system_role === 'SUPER_ADMIN'
                                      ? 'bg-[#1F1629] text-white'
                                      : emp.system_role === 'HR_ADMIN'
                                        ? 'bg-amber-50 text-[#9A3412] ring-1 ring-[#E26D2A]/30'
                                        : 'bg-[#F5F3EE] text-[#57534E]'
                                  }`}
                                >
                                  {emp.system_role === 'SUPER_ADMIN'
                                    ? 'Super Admin'
                                    : emp.system_role === 'HR_ADMIN'
                                      ? 'Admin HR'
                                      : 'Karyawan'}
                                </span>
                              )}
                            </td>

                            <td className="px-4 py-3.5 whitespace-nowrap">
                              {emp.face_enrolled ? (
                                <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                  Terdaftar
                                </span>
                              ) : (
                                <span className="inline-flex h-8 items-center rounded-lg bg-[#F5F3EE] px-2.5 text-[11px] font-semibold text-[#78716C]">
                                  Belum Rekam
                                </span>
                              )}
                            </td>

                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <label className="inline-flex cursor-pointer items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={Boolean(emp.is_terminal_admin)}
                                  onChange={() => void handleToggleTerminalAdmin(emp)}
                                  className="h-3.5 w-3.5 accent-[#1F1629]"
                                />
                                <span className="flex items-center gap-1 text-[11px] font-semibold text-[#57534E]">
                                  <ShieldCheck
                                    className={`h-3.5 w-3.5 ${
                                      emp.is_terminal_admin ? 'text-[#E26D2A]' : 'text-[#A8A29E]'
                                    }`}
                                  />
                                  {emp.is_terminal_admin ? 'Aktif' : 'Tidak'}
                                </span>
                              </label>
                            </td>

                            <td className="px-4 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => setEnrollEmp(emp)}
                                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-[#F5F3EE] px-2.5 text-[11px] font-bold text-[#1F1629] hover:bg-[#EAE5DB]"
                                >
                                  <ScanFace className="h-3.5 w-3.5 text-[#E26D2A]" />
                                  {emp.face_enrolled ? 'Perbarui' : 'Daftar Wajah'}
                                </button>
                                <button
                                  onClick={() => setEditingEmp({ ...emp })}
                                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-[#E6E1D6] bg-white px-2.5 text-[11px] font-semibold text-[#57534E] hover:bg-[#FAF9F6]"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  Edit
                                </button>
                                {emp.nik !== 'A001' ? (
                                  <button
                                    onClick={() => setDeletingEmp(emp)}
                                    title="Hapus Karyawan"
                                    className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Hapus
                                  </button>
                                ) : (
                                  <span className="inline-flex h-8 w-[64px] items-center justify-center rounded-lg bg-[#FAF9F6] text-[10px] font-semibold text-[#A8A29E]">
                                    Utama
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {/* SETTINGS & SHIFTS */}
            {tab === 'settings' && (
              <motion.div
                key="settings"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="grid grid-cols-1 gap-6 lg:grid-cols-12"
              >
                <div className="space-y-6 lg:col-span-6">
                  <form
                    onSubmit={handleSaveSettings}
                    className="space-y-4 rounded-3xl border border-[#E6E1D6] bg-white p-6"
                  >
                  <div className="flex items-center gap-2 border-b border-[#EFECE4] pb-3">
                    <MapPin className="h-4 w-4 text-[#E26D2A]" />
                    <h2 className="text-sm font-bold text-[#1F1629]">
                      Kunci Jam Absen Terminal & Pengaturan Kantor
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-[#57534E]">Nama Perusahaan</label>
                      <input
                        value={settingsDraft.company_name ?? settings?.company_name ?? ''}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, company_name: e.target.value }))
                        }
                        className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-xs text-[#1C1917]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#57534E]">Lokasi Terminal</label>
                      <input
                        value={settingsDraft.office_name ?? settings?.office_name ?? ''}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, office_name: e.target.value }))
                        }
                        className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-xs text-[#1C1917]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] px-4 py-3">
                        <div>
                          <div className="text-xs font-bold text-[#1F1629]">
                            Kunci Jam Pulang Sesuai Shift Karyawan
                          </div>
                          <div className="text-[11px] text-[#78716C]">
                            Scan masuk tidak dibatasi; scan pulang mengikuti jam selesai shift masing-masing karyawan.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={(settingsDraft.lock_checkout_to_shift ?? settings?.lock_checkout_to_shift ?? 'true') !== 'false'}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({
                              ...s,
                              lock_checkout_to_shift: e.target.checked ? 'true' : 'false',
                            }))
                          }
                          className="h-4 w-4 accent-[#1F1629]"
                        />
                      </label>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-[#57534E]">
                        Jeda Minimal Scan Masuk ke Pulang (menit)
                      </label>
                      <input
                        type="number"
                        value={settingsDraft.min_scan_gap_minutes ?? settings?.min_scan_gap_minutes ?? '30'}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, min_scan_gap_minutes: e.target.value }))
                        }
                        className="font-mono-num mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-xs text-[#1C1917]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-[#57534E]">
                        Standar Hari Kerja Kantor
                      </label>
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        {(
                          [
                            { val: '5', title: '5 Hari Kerja', sub: 'Senin – Jumat' },
                            { val: '6', title: '6 Hari Kerja', sub: 'Senin – Sabtu' },
                          ] as const
                        ).map((opt) => {
                          const cur =
                            settingsDraft.work_days_per_week ??
                            settings?.work_days_per_week ??
                            '5';
                          const active = cur === opt.val;
                          return (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() =>
                                setSettingsDraft((s) => ({ ...s, work_days_per_week: opt.val }))
                              }
                              className={`rounded-xl border px-3 py-2 text-left transition ${
                                active
                                  ? 'border-[#1F1629] bg-[#1F1629] text-white'
                                  : 'border-[#E6E1D6] bg-[#FAF9F6] text-[#57534E]'
                              }`}
                            >
                              <div className="text-xs font-bold">{opt.title}</div>
                              <div
                                className={`text-[10px] ${
                                  active ? 'text-white/75' : 'text-[#78716C]'
                                }`}
                              >
                                {opt.sub}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="rounded-xl bg-[#1F1629] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#312340]"
                  >
                    Simpan Pengaturan
                  </button>
                </form>

                  {/* Manajemen Tempat & Radius Lokasi GPS */}
                  <div className="space-y-4 rounded-3xl border border-[#E6E1D6] bg-white p-6">
                    <div className="flex items-center justify-between border-b border-[#EFECE4] pb-3">
                      <div className="flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-[#E26D2A]" />
                        <h2 className="text-sm font-bold text-[#1F1629]">
                          Tempat & Radius Absensi GPS
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setLocForm({
                            name: '',
                            address: '',
                            lat: String(locations[0]?.lat ?? -6.2297),
                            lng: String(locations[0]?.lng ?? 106.8295),
                            radius_meters: 150,
                          });
                          setMapsQuery('');
                          setShowLocModal(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E6E1D6] px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F3EE]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Tambah Lokasi
                      </button>
                    </div>

                    <div className="space-y-2">
                      {locations.map((loc) => (
                        <div
                          key={loc.id}
                          className="flex items-center justify-between gap-2 rounded-2xl bg-[#FAF9F6] px-3.5 py-2.5 text-xs ring-1 ring-[#EFECE4]"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[#1C1917]">{loc.name}</div>
                            <div className="font-mono-num text-[10px] text-[#78716C]">
                              {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)} • Radius{' '}
                              <b className="text-[#E26D2A]">{loc.radius_meters}m</b>
                              {loc.address ? ` • ${loc.address}` : ''}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setLocForm({
                                  id: loc.id,
                                  name: loc.name,
                                  address: loc.address || '',
                                  lat: String(loc.lat),
                                  lng: String(loc.lng),
                                  radius_meters: loc.radius_meters,
                                });
                                setMapsQuery('');
                                setShowLocModal(true);
                              }}
                              className="rounded-lg border border-[#E6E1D6] bg-white p-1.5 text-[#57534E] hover:bg-[#F5F3EE]"
                              title="Edit Lokasi"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            {loc.id !== 1 && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await fetch(`/api/locations/${loc.id}`, { method: 'DELETE' });
                                  showToast(`Lokasi ${loc.name} dihapus`);
                                  void refreshLocations();
                                  void refreshEmps();
                                }}
                                className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                                title="Hapus Lokasi"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-4 rounded-3xl border border-[#E6E1D6] bg-white p-6 lg:col-span-6">
                  <div className="flex items-center justify-between border-b border-[#EFECE4] pb-3">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-[#E26D2A]" />
                      <h2 className="text-sm font-bold text-[#1F1629]">Jadwal Shift Kerja</h2>
                    </div>
                    <button
                      onClick={() => setShowAddShift(true)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E6E1D6] px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F5F3EE]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Shift
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {shifts.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-2xl bg-[#FAF9F6] px-4 py-3 text-xs ring-1 ring-[#EFECE4]"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#1C1917]">
                            <span>{s.name}</span>
                            <span className="font-mono-num text-[#78716C]">({s.code})</span>
                            {s.is_flexible && (
                              <span className="rounded-md bg-[#E26D2A]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#B85015]">
                                Fleksibel
                              </span>
                            )}
                            <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#57534E] ring-1 ring-[#E6E1D6]">
                              {formatMaskSummary(s.work_days_mask, s.work_days)}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                s.holiday_work
                                  ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                              }`}
                            >
                              {s.holiday_work ? 'Tgl Merah Masuk' : 'Tgl Merah Libur'}
                            </span>
                          </div>
                          <div className="mt-1 space-y-0.5 text-[11px] text-[#78716C]">
                            {s.rules && s.rules.length > 0 ? (
                              s.rules.map((r, rIdx) => (
                                <div key={rIdx} className="font-mono-num">
                                  <span className="font-semibold text-[#1F1629]">
                                    {formatDaysBadge(r.days)}:
                                  </span>{' '}
                                  {r.is_flexible
                                    ? `Fleksibel ${formatShiftDur(r.duration_minutes)}`
                                    : `${r.start_time}–${r.end_time} (${formatShiftDur(r.duration_minutes)})`}
                                </div>
                              ))
                            ) : s.is_flexible ? (
                              <div>Bebas jam masuk • Wajib {formatShiftDur(s.required_work_minutes)}/hari</div>
                            ) : (
                              <div>Jam tetap • Durasi {formatShiftDur(s.required_work_minutes)} • Tol. {s.grace_minutes}m</div>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <div className="font-mono-num rounded-lg bg-white px-2.5 py-1 font-bold text-[#1F1629] ring-1 ring-[#E6E1D6]">
                            {s.rules && s.rules.length > 1
                              ? `${s.rules.length} aturan`
                              : s.is_flexible
                                ? `${formatShiftDur(s.required_work_minutes)}`
                                : `${s.start_time} – ${s.end_time}`}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingShift({
                                ...s,
                                is_flexible: Boolean(s.is_flexible),
                                required_work_minutes: s.required_work_minutes ?? 480,
                                work_days: (s.work_days ?? 5) === 6 ? 6 : 5,
                                work_days_mask:
                                  s.work_days_mask ||
                                  ((s.work_days ?? 5) === 6 ? '1,2,3,4,5,6' : '1,2,3,4,5'),
                                holiday_work: Boolean(s.holiday_work),
                                rules: s.rules && s.rules.length > 0 ? s.rules : undefined,
                              })
                            }
                            className="rounded-lg border border-[#E6E1D6] bg-white p-1.5 text-[#57534E] hover:bg-[#F5F3EE]"
                            title="Edit Shift"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Daftar Tanggal Merah */}
                  <div className="border-t border-[#EFECE4] pt-4">
                    <div className="mb-2 flex items-center gap-2">
                      <CalendarOff className="h-4 w-4 text-rose-600" />
                      <h3 className="text-xs font-bold text-[#1F1629]">
                        Daftar Tanggal Merah & Hari Libur
                      </h3>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {holidays.map((h) => (
                        <span
                          key={h.date}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-800"
                        >
                          <span className="font-mono-num">{h.date}</span>
                          <span>• {h.name}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await fetch(`/api/holidays/${h.date}`, { method: 'DELETE' });
                              showToast(`Tanggal merah ${h.date} dihapus`);
                              void refreshHolidays();
                            }}
                            className="text-rose-500 hover:text-rose-800"
                            title="Hapus"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <input
                        type="date"
                        value={newHoliday.date}
                        onChange={(e) => setNewHoliday({ ...newHoliday, date: e.target.value })}
                        className="rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#1C1917]"
                      />
                      <input
                        placeholder="Nama hari libur (mis. Libur Nasional)"
                        value={newHoliday.name}
                        onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })}
                        className="min-w-[180px] flex-1 rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-3 py-1.5 text-xs text-[#1C1917]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!newHoliday.date || !newHoliday.name.trim()) return;
                          await fetch('/api/holidays', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(newHoliday),
                          });
                          setNewHoliday({ date: '', name: '' });
                          showToast('Tanggal merah ditambahkan');
                          void refreshHolidays();
                        }}
                        className="rounded-xl bg-[#1F1629] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        + Tambah Libur
                      </button>
                    </div>
                  </div>

                  <VoiceSettingsCard onToast={showToast} />

                  {/* Khusus Super Admin: Backup Database, Toggle Testing, & Pembaruan Sistem */}
                  {isSuperAdmin && (
                    <>
                      <div className="border-t border-[#EFECE4] pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Database className="h-4 w-4 text-[#E26D2A]" />
                            <div>
                              <h3 className="text-xs font-bold text-[#1F1629]">
                                Backup Database &amp; Alat Pengembang
                              </h3>
                              <p className="text-[10px] text-[#78716C]">
                                Unduh snapshot SQLite (.db) atau tampilkan menu Testing sementara
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDownloadBackup()}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#1F1629] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#312340]"
                            >
                              <Download className="h-3.5 w-3.5 text-[#E26D2A]" />
                              Backup Database (.db)
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowTestingTab((v) => !v)}
                              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${
                                showTestingTab
                                  ? 'border-[#E26D2A] bg-amber-50 text-[#9A3412]'
                                  : 'border-[#E6E1D6] bg-[#FAF9F6] text-[#57534E]'
                              }`}
                            >
                              <Wrench className="h-3 w-3" />
                              {showTestingTab ? 'Sembunyikan Testing' : 'Tampilkan Menu Testing'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Pembaruan Sistem via GitHub */}
                  <div className="border-t border-[#EFECE4] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <GitBranch className="h-4 w-4 text-[#E26D2A]" />
                        <div>
                          <h3 className="text-xs font-bold text-[#1F1629]">
                            Pembaruan Sistem &amp; Auto-Sync GitHub
                          </h3>
                          <p className="text-[10px] text-[#78716C]">
                            Tarik commit, rebuild, &amp; restart otomatis Docker saat ada perubahan
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-2.5 py-1.5 text-[11px] font-bold text-[#1F1629]">
                          <input
                            type="checkbox"
                            checked={(settingsDraft.auto_update_enabled ?? settings?.auto_update_enabled ?? 'true') === 'true'}
                            onChange={async (e) => {
                              const val = e.target.checked ? 'true' : 'false';
                              setSettingsDraft((s) => ({ ...s, auto_update_enabled: val }));
                              await fetch('/api/settings', {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ auto_update_enabled: val }),
                              });
                              showToast(
                                e.target.checked
                                  ? 'Auto-update otomatis GitHub (tiap 2 mnt) aktif'
                                  : 'Auto-update otomatis dimatikan'
                              );
                              void refreshSettings();
                            }}
                            className="h-3.5 w-3.5 accent-[#E26D2A]"
                          />
                          Auto-Sync (2m)
                        </label>
                        <button
                          type="button"
                          disabled={checkingUpdate || runningUpdate}
                          onClick={() => void fetchSystemUpdateStatus(true)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-2.5 py-1.5 text-[11px] font-bold text-[#1F1629] hover:bg-[#EFECE4] disabled:opacity-60"
                        >
                          <RefreshCw className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
                          Cek Update
                        </button>
                        <button
                          type="button"
                          disabled={runningUpdate}
                          onClick={() => void handleRunSystemUpdate()}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#1F1629] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#312340] disabled:opacity-60"
                        >
                          {runningUpdate ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E26D2A]" />
                          ) : (
                            <CloudDownload className="h-3.5 w-3.5 text-[#E26D2A]" />
                          )}
                          {runningUpdate ? 'Mengupdate...' : 'Update Sistem'}
                        </button>
                      </div>
                    </div>

                    {updateStatus && (
                      <div className="mt-2.5 rounded-2xl bg-[#FAF9F6] p-3 text-[11px] ring-1 ring-[#EFECE4]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#1C1917]">
                            Versi Saat Ini:{' '}
                            <code className="font-mono-num rounded bg-white px-1.5 py-0.5 font-bold text-[#E26D2A] ring-1 ring-[#E6E1D6]">
                              {updateStatus.branch || 'main'} @ {updateStatus.commit || '-'}
                            </code>
                          </span>
                          {updateStatus.updatesAvailableCount ? (
                            <span className="rounded-full bg-[#E26D2A] px-2 py-0.5 text-[10px] font-bold text-white">
                              {updateStatus.updatesAvailableCount} update tersedia
                            </span>
                          ) : null}
                        </div>
                        {updateStatus.message && (
                          <div className="mt-1 truncate text-[10px] text-[#78716C]">
                            Commit terakhir: {updateStatus.message}
                          </div>
                        )}
                        {updateStatus.pendingCommits && updateStatus.pendingCommits.length > 0 && (
                          <div className="mt-2 space-y-1 border-t border-[#E6E1D6] pt-2">
                            {updateStatus.pendingCommits.map((c) => (
                              <div key={c.hash} className="font-mono-num text-[10px] text-[#1F1629]">
                                • <b>{c.hash}</b>: {c.message}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {updateError && (
                      <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800">
                        {updateError}
                      </div>
                    )}

                    {updateLogs.length > 0 && (
                      <div className="mt-2 space-y-1 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-[10px] font-medium text-emerald-900">
                        {updateLogs.map((line, i) => (
                          <div key={i} className="font-mono-num">
                            ✓ {line}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                    </>
                  )}
                </div>
              </motion.div>
            )}

            {/* TESTING (SEMENTARA) */}
            {tab === 'testing' && isSuperAdmin && (
              <motion.div
                key="testing"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <TestingPanel
                  settings={settings}
                  onToast={showToast}
                  onRefreshAll={() => {
                    void refreshAtt();
                    void refreshDash();
                    void refreshSettings();
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* FACE CHECK AUDIT MODAL */}
      <AnimatePresence>
        {faceCheckAttId !== null && (
          <FaceCheckModal
            attendanceId={faceCheckAttId}
            onClose={() => setFaceCheckAttId(null)}
          />
        )}
      </AnimatePresence>

      {/* FACE ENROLL MODAL */}
      <AnimatePresence>
        {enrollEmp && (
          <FaceEnrollModal
            employee={enrollEmp}
            onClose={() => setEnrollEmp(null)}
            onSaved={() => {
              setEnrollEmp(null);
              showToast('Wajah biometrik berhasil didaftarkan');
              void refreshEmps();
              void refreshDash();
            }}
          />
        )}
      </AnimatePresence>

      {/* MODAL: Koreksi Absensi */}
      <AnimatePresence>
        {editingAtt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/45 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md rounded-3xl border border-[#E6E1D6] bg-white p-6 shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#1F1629]">Koreksi Data Kehadiran</h3>
              <p className="text-xs text-[#78716C]">
                {editingAtt.name} ({editingAtt.nik}) • {editingAtt.date}
              </p>

              <div className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#57534E]">Jam Masuk</label>
                    <input
                      value={editingAtt.clock_in || ''}
                      onChange={(e) => setEditingAtt({ ...editingAtt, clock_in: e.target.value })}
                      className="font-mono-num mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#57534E]">Jam Pulang</label>
                    <input
                      value={editingAtt.clock_out || ''}
                      onChange={(e) => setEditingAtt({ ...editingAtt, clock_out: e.target.value })}
                      className="font-mono-num mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#57534E]">Status</label>
                    <select
                      value={editingAtt.status}
                      onChange={(e) =>
                        setEditingAtt({
                          ...editingAtt,
                          status: e.target.value as AttendanceRecord['status'],
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                    >
                      <option value="Hadir">Hadir</option>
                      <option value="Terlambat">Terlambat</option>
                      <option value="Izin">Izin</option>
                      <option value="Cuti">Cuti</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold text-[#57534E]">Mode Kerja</label>
                    <select
                      value={editingAtt.work_mode}
                      onChange={(e) =>
                        setEditingAtt({
                          ...editingAtt,
                          work_mode: e.target.value as AttendanceRecord['work_mode'],
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                    >
                      <option value="WFO">WFO</option>
                      <option value="WFH">WFH</option>
                      <option value="DINAS">DINAS</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-[#57534E]">Catatan HR</label>
                  <input
                    value={editingAtt.notes || ''}
                    onChange={(e) => setEditingAtt({ ...editingAtt, notes: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                  />
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <button
                  onClick={() => setEditingAtt(null)}
                  className="rounded-xl border border-[#E6E1D6] px-4 py-2 text-xs font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  onClick={() => void handleSaveAttendance()}
                  className="rounded-xl bg-[#1F1629] px-4 py-2 text-xs font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Input Manual */}
      <AnimatePresence>
        {showManualModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleManualEntry}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-[#E6E1D6] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#1F1629]">Input Kehadiran Manual</h3>
              <EmployeeSelect
                employees={employees}
                value={manualForm.employee_id}
                onChange={(id) => setManualForm({ ...manualForm, employee_id: id })}
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="date"
                  value={manualForm.date}
                  onChange={(e) => setManualForm({ ...manualForm, date: e.target.value })}
                  className="rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
                <select
                  value={manualForm.status}
                  onChange={(e) => setManualForm({ ...manualForm, status: e.target.value })}
                  className="rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                >
                  <option value="Hadir">Hadir</option>
                  <option value="Terlambat">Terlambat</option>
                  <option value="Izin">Izin</option>
                  <option value="Cuti">Cuti</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={manualForm.clock_in}
                  onChange={(e) => setManualForm({ ...manualForm, clock_in: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
                <input
                  value={manualForm.clock_out}
                  onChange={(e) => setManualForm({ ...manualForm, clock_out: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="rounded-xl border border-[#E6E1D6] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1F1629] px-4 py-2 font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Tambah Karyawan */}
      <AnimatePresence>
        {showAddEmp && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleCreateEmployee}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-[#E6E1D6] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#1F1629]">Tambah Karyawan Baru</h3>
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="NIK (mis. PKG-009)"
                  value={newEmp.nik}
                  onChange={(e) => setNewEmp({ ...newEmp, nik: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
                <input
                  required
                  placeholder="PIN (4 digit)"
                  value={newEmp.pin}
                  onChange={(e) => setNewEmp({ ...newEmp, pin: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <input
                required
                placeholder="Nama Lengkap"
                value={newEmp.name}
                onChange={(e) => setNewEmp({ ...newEmp, name: e.target.value })}
                className="w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
              />
              <input
                type="email"
                placeholder="Email Perusahaan (opsional)"
                value={newEmp.email}
                onChange={(e) => setNewEmp({ ...newEmp, email: e.target.value })}
                className="w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Departemen"
                  value={newEmp.department}
                  onChange={(e) => setNewEmp({ ...newEmp, department: e.target.value })}
                  className="rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
                <input
                  required
                  placeholder="Jabatan"
                  value={newEmp.role}
                  onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value })}
                  className="rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewEmp({ ...newEmp, gender: 'L' })}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    newEmp.gender === 'L'
                      ? 'border-[#1F1629] bg-[#1F1629] text-white'
                      : 'border-[#E6E1D6] bg-[#FAF9F6] text-[#57534E]'
                  }`}
                >
                  Laki-laki (Mas • Jempol)
                </button>
                <button
                  type="button"
                  onClick={() => setNewEmp({ ...newEmp, gender: 'P' })}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    newEmp.gender === 'P'
                      ? 'border-[#1F1629] bg-[#1F1629] text-white'
                      : 'border-[#E6E1D6] bg-[#FAF9F6] text-[#57534E]'
                  }`}
                >
                  Perempuan (Mbak • 2 Jari)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-[#57534E]">Metode Absen</label>
                  <select
                    value={newEmp.attendance_mode}
                    onChange={(e) =>
                      setNewEmp({ ...newEmp, attendance_mode: e.target.value as AttendanceMode })
                    }
                    className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  >
                    <option value="TERMINAL_FACE">Terminal Wajah</option>
                    <option value="MOBILE_GPS">GPS & Foto (HP)</option>
                    <option value="BOTH">Terminal + GPS HP</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-[#57534E]">Tempat / Lokasi</label>
                  <select
                    value={newEmp.location_id}
                    onChange={(e) => setNewEmp({ ...newEmp, location_id: Number(e.target.value) })}
                    className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.radius_meters}m)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {isSuperAdmin && (
                <div>
                  <label className="text-[10px] font-semibold text-[#57534E]">Role Akses Sistem</label>
                  <select
                    value={newEmp.system_role}
                    onChange={(e) => setNewEmp({ ...newEmp, system_role: e.target.value as SystemRole })}
                    className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  >
                    <option value="USER">Karyawan (Hanya Mobile &amp; Absen)</option>
                    <option value="HR_ADMIN">Admin HR (Bisa buka Portal HR &amp; Mobile)</option>
                    <option value="SUPER_ADMIN">Super Admin (Akses Penuh)</option>
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddEmp(false)}
                  className="rounded-xl border border-[#E6E1D6] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1F1629] px-4 py-2 font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Edit Karyawan */}
      <AnimatePresence>
        {editingEmp && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleUpdateEmployee}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-[#E6E1D6] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#1F1629]">Edit Karyawan</h3>
              <p className="font-mono-num text-[#78716C]">{editingEmp.nik}</p>
              <input
                required
                value={editingEmp.name}
                onChange={(e) => setEditingEmp({ ...editingEmp, name: e.target.value })}
                className="w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
              />
              <input
                type="email"
                placeholder="Email Perusahaan (opsional)"
                value={editingEmp.email || ''}
                onChange={(e) => setEditingEmp({ ...editingEmp, email: e.target.value })}
                className="w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  value={editingEmp.department}
                  onChange={(e) => setEditingEmp({ ...editingEmp, department: e.target.value })}
                  className="rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
                <input
                  required
                  value={editingEmp.role}
                  onChange={(e) => setEditingEmp({ ...editingEmp, role: e.target.value })}
                  className="rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={editingEmp.shift_id}
                  onChange={(e) =>
                    setEditingEmp({ ...editingEmp, shift_id: Number(e.target.value) })
                  }
                  className="rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                >
                  {shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.is_flexible
                        ? `${s.name} (Fleksibel ${formatShiftDur(s.required_work_minutes)})`
                        : `${s.name} (${s.start_time}–${s.end_time})`}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={editingEmp.leave_quota ?? 12}
                  onChange={(e) =>
                    setEditingEmp({ ...editingEmp, leave_quota: Number(e.target.value) })
                  }
                  placeholder="Kuota Cuti"
                  className="font-mono-num rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEmp({ ...editingEmp, gender: 'L' })}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    (editingEmp.gender || 'L') === 'L'
                      ? 'border-[#1F1629] bg-[#1F1629] text-white'
                      : 'border-[#E6E1D6] bg-[#FAF9F6] text-[#57534E]'
                  }`}
                >
                  Laki-laki (Mas • Jempol)
                </button>
                <button
                  type="button"
                  onClick={() => setEditingEmp({ ...editingEmp, gender: 'P' })}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    editingEmp.gender === 'P'
                      ? 'border-[#1F1629] bg-[#1F1629] text-white'
                      : 'border-[#E6E1D6] bg-[#FAF9F6] text-[#57534E]'
                  }`}
                >
                  Perempuan (Mbak • 2 Jari)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-[#57534E]">Metode Absen</label>
                  <select
                    value={editingEmp.attendance_mode || 'TERMINAL_FACE'}
                    onChange={(e) =>
                      setEditingEmp({
                        ...editingEmp,
                        attendance_mode: e.target.value as AttendanceMode,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  >
                    <option value="TERMINAL_FACE">Terminal Wajah</option>
                    <option value="MOBILE_GPS">GPS & Foto (HP)</option>
                    <option value="BOTH">Terminal + GPS HP</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-[#57534E]">Tempat / Lokasi</label>
                  <select
                    value={editingEmp.location_id ?? 1}
                    onChange={(e) =>
                      setEditingEmp({ ...editingEmp, location_id: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.radius_meters}m)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {isSuperAdmin && editingEmp.nik !== 'A001' && (
                <div>
                  <label className="text-[10px] font-semibold text-[#57534E]">Role Akses Sistem</label>
                  <select
                    value={editingEmp.system_role || 'USER'}
                    onChange={(e) =>
                      setEditingEmp({ ...editingEmp, system_role: e.target.value as SystemRole })
                    }
                    className="mt-1 w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  >
                    <option value="USER">Karyawan (Hanya Mobile &amp; Absen)</option>
                    <option value="HR_ADMIN">Admin HR (Bisa buka Portal HR &amp; Mobile)</option>
                    <option value="SUPER_ADMIN">Super Admin (Akses Penuh)</option>
                  </select>
                </div>
              )}
              <div>
                <label className="text-[10px] font-semibold text-[#57534E]">Reset PIN (opsional)</label>
                <input
                  value={editingEmp.pin || ''}
                  onChange={(e) => setEditingEmp({ ...editingEmp, pin: e.target.value })}
                  placeholder="Biarkan atau ubah PIN (4-12 digit)"
                  className="font-mono-num mt-1 w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingEmp(null)}
                  className="rounded-xl border border-[#E6E1D6] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1F1629] px-4 py-2 font-semibold text-white"
                >
                  Simpan Perubahan
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Konfirmasi Hapus Karyawan */}
      <AnimatePresence>
        {deletingEmp && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/45 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-sm space-y-3 rounded-3xl border border-[#E6E1D6] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#1F1629]">Hapus Karyawan?</h3>
              <p className="leading-relaxed text-[#57534E]">
                Anda akan menghapus <b className="text-[#1C1917]">{deletingEmp.name}</b> ({deletingEmp.nik}).
                Seluruh data absensi, lemburan, cuti/izin, serta wajah terdaftar miliknya juga akan dihapus permanen.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deletingBusy}
                  onClick={() => setDeletingEmp(null)}
                  className="rounded-xl border border-[#E6E1D6] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingBusy}
                  onClick={() => void handleDeleteEmployee()}
                  className="rounded-xl bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {deletingBusy ? 'Menghapus...' : 'Ya, Hapus Permanen'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Edit Shift */}
      <AnimatePresence>
        {editingShift && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleUpdateShift}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-3xl border border-[#E6E1D6] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#1F1629]">Edit Mode & Jadwal Kerja</h3>
              <input
                required
                placeholder="Nama Shift / Mode"
                value={editingShift.name}
                onChange={(e) => setEditingShift({ ...editingShift, name: e.target.value })}
                className="w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
              />
              {renderShiftConfigControls(editingShift, (next) => setEditingShift(next))}
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingShift(null)}
                  className="rounded-xl border border-[#E6E1D6] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1F1629] px-4 py-2 font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Tambah Shift */}
      <AnimatePresence>
        {showAddShift && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleCreateShift}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-3xl border border-[#E6E1D6] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#1F1629]">Tambah Mode / Jadwal Kerja</h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  placeholder="Nama Shift"
                  value={newShift.name}
                  onChange={(e) => setNewShift({ ...newShift, name: e.target.value })}
                  className="col-span-2 rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
                <input
                  required
                  placeholder="Kode (SHIFT)"
                  value={newShift.code}
                  onChange={(e) => setNewShift({ ...newShift, code: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                />
              </div>
              {renderShiftConfigControls(newShift, (next) => setNewShift(next))}
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddShift(false)}
                  className="rounded-xl border border-[#E6E1D6] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1F1629] px-4 py-2 font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Tambah / Edit Lokasi GPS */}
      <AnimatePresence>
        {showLocModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/50 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!locForm.name.trim() || !locForm.lat || !locForm.lng) {
                  showToast('Isi nama tempat, latitude, dan longitude');
                  return;
                }
                const payload = {
                  name: locForm.name,
                  address: locForm.address,
                  lat: Number(locForm.lat),
                  lng: Number(locForm.lng),
                  radius_meters: Number(locForm.radius_meters || 150),
                };
                const url = locForm.id ? `/api/locations/${locForm.id}` : '/api/locations';
                const res = await fetch(url, {
                  method: locForm.id ? 'PATCH' : 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                });
                if (res.ok) {
                  setShowLocModal(false);
                  setLocForm({ name: '', address: '', lat: '', lng: '', radius_meters: 150 });
                  showToast(locForm.id ? 'Lokasi GPS diperbarui' : 'Lokasi GPS baru ditambahkan');
                  void refreshLocations();
                  void refreshEmps();
                }
              }}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="max-h-[92vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-3xl border border-[#E6E1D6] bg-white p-6 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-[#1F1629]">
                    {locForm.id ? 'Edit Lokasi GPS' : 'Tambah Lokasi GPS Baru'}
                  </h3>
                  <p className="text-[11px] text-[#78716C]">
                    Klik peta atau gunakan tombol Lokasi Saya untuk menaruh titik pin
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLocModal(false)}
                  className="rounded-xl p-1.5 text-[#78716C] hover:bg-[#F5F3EE]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <InteractiveMapPicker
                lat={
                  locForm.lat && !Number.isNaN(Number(locForm.lat))
                    ? Number(locForm.lat)
                    : (locations[0]?.lat ?? -6.2297)
                }
                lng={
                  locForm.lng && !Number.isNaN(Number(locForm.lng))
                    ? Number(locForm.lng)
                    : (locations[0]?.lng ?? 106.8295)
                }
                radiusMeters={Number(locForm.radius_meters || 150)}
                onChangeCoords={(plat, plng) => void handleMapCoordsPick(plat, plng)}
                onStatus={showToast}
              />

              <div className="rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] p-2.5">
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-bold text-[#57534E]">
                  <span>Paste Link Google Maps / Koordinat (opsional):</span>
                  <button
                    type="button"
                    onClick={handleCaptureBrowserGps}
                    className="text-[#E26D2A] hover:underline"
                  >
                    Ambil GPS Perangkat
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    placeholder="https://maps.app.goo.gl/... atau -6.229712, 106.829512"
                    value={mapsQuery}
                    onChange={(e) => setMapsQuery(e.target.value)}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text').trim();
                      if (/^https?:\/\//i.test(pasted) || /^-?\d+\.\d+\s*[,\s]\s*-?\d+\.\d+$/.test(pasted)) {
                        setTimeout(() => void handleResolveMaps(pasted), 20);
                      }
                    }}
                    className="font-mono-num min-w-0 flex-1 rounded-xl border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-[11px] text-[#1C1917] outline-none"
                  />
                  <button
                    type="button"
                    disabled={mapsResolving}
                    onClick={() => void handleResolveMaps()}
                    className="shrink-0 rounded-xl bg-[#E26D2A] px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    {mapsResolving ? 'Mengambil...' : 'Ambil Titik'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10px] font-bold text-[#57534E]">
                    Nama Tempat
                  </label>
                  <input
                    required
                    placeholder="mis. Kantor Pusat / Gudang Bekasi"
                    value={locForm.name}
                    onChange={(e) => setLocForm({ ...locForm, name: e.target.value })}
                    className="w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold text-[#57534E]">
                    Alamat Singkat
                  </label>
                  <input
                    placeholder="Otomatis dari peta / ketik manual"
                    value={locForm.address}
                    onChange={(e) => setLocForm({ ...locForm, address: e.target.value })}
                    className="w-full rounded-xl border border-[#E6E1D6] px-3 py-2 text-[#1C1917]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] text-[#78716C]">Latitude</label>
                  <input
                    required
                    value={locForm.lat}
                    onChange={(e) => setLocForm({ ...locForm, lat: e.target.value })}
                    className="font-mono-num w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-[#78716C]">Longitude</label>
                  <input
                    required
                    value={locForm.lng}
                    onChange={(e) => setLocForm({ ...locForm, lng: e.target.value })}
                    className="font-mono-num w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-[#78716C]">Radius (meter)</label>
                  <input
                    type="number"
                    min={20}
                    max={10000}
                    required
                    value={locForm.radius_meters}
                    onChange={(e) =>
                      setLocForm({ ...locForm, radius_meters: Number(e.target.value) })
                    }
                    className="font-mono-num w-full rounded-xl border border-[#E6E1D6] px-2.5 py-2 text-[#1C1917]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLocModal(false)}
                  className="rounded-xl border border-[#E6E1D6] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1F1629] px-4 py-2 font-semibold text-white"
                >
                  {locForm.id ? 'Simpan Perubahan' : 'Simpan Lokasi'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
