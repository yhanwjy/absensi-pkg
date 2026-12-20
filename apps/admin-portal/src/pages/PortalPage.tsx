import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Building2,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  CloudDownload,
  Database,
  Download,
  Edit3,
  FileCheck2,
  FileSpreadsheet,
  GitBranch,
  KeyRound,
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
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Timer,
  Trash2,
  Upload,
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
  type Department,
  type Employee,
  type HolidayItem,
  type JobLevel,
  type LeaveRequest,
  type OvertimeLog,
  type PayrollType,
  type PortalPermissionKey,
  type PortalRoleMode,
  type Shift,
  type ShiftRule,
  type ShiftTab,
  type UnclosedAttendanceRecord,
  type WorkLocation,
  formatDurationMinutes,
  formatIndonesianDate,
  getInitials,
  setKioskKey,
  setOptimisticData,
  useFastQuery,
} from '@absensi/shared';
import { BrandMark } from '../components/BrandMark';
import { RingMetric } from '../components/RingMetric';
import { FaceEnrollModal } from '../components/FaceEnrollModal';
import { FaceCheckModal } from '../components/FaceCheckModal';
import { VoiceSettingsCard } from '../components/VoiceSettingsCard';
import { MonthlyRecapTab } from '../components/MonthlyRecapTab';
import { CustomCheckbox, CustomDatePicker, CustomDateRangePicker, CustomSelect, RowActionMenu } from '../components/CustomControls';
import { ModernTrendChart } from '../components/ModernTrendChart';
import { EmployeeSelect } from '../components/EmployeeSelect';
import { TestingPanel } from '../components/TestingPanel';
import { InteractiveMapPicker } from '../components/InteractiveMapPicker';
import { DepartmentsTab } from '../components/DepartmentsTab';
import { PortalAccessTab } from '../components/PortalAccessTab';
import { PayrollTab } from '../components/PayrollTab';
import { AuditLogTab } from '../components/AuditLogTab';
import { ShiftSwapsTab } from '../components/ShiftSwapsTab';
import { RosterTab } from '../components/RosterTab';
import { TerminalsTab } from '../components/TerminalsTab';

type PortalTab =
  | 'overview'
  | 'attendance'
  | 'unclosed'
  | 'monthly'
  | 'overtime'
  | 'employees'
  | 'departments'
  | 'payroll'
  | 'portal_access'
  | 'approvals'
  | 'shift_swaps'
  | 'shifts'
  | 'locations'
  | 'terminals'
  | 'settings'
  | 'audit_logs'
  | 'testing';

const JOB_LEVEL_LABEL: Record<JobLevel, string> = {
  KARYAWAN: 'Karyawan',
  STAFF: 'Staff',
  PIMPINAN_DEPT: 'Pimpinan Dept',
  DIREKTUR_OPS: 'Direktur Ops',
  DIREKTUR_UTAMA: 'Direktur Utama',
};

interface PortalPageProps {
  sseConnected: boolean;
  onSwitchToTerminal: () => void;
  initialTab?: PortalTab;
  currentUser: Employee;
  activePortalRole: PortalRoleMode;
  onSwitchPortalRole: (role: PortalRoleMode) => void;
  onLogout: () => void;
}

export default function PortalPage({
  sseConnected,
  onSwitchToTerminal,
  initialTab = 'overview',
  currentUser,
  activePortalRole,
  onSwitchPortalRole,
  onLogout,
}: PortalPageProps) {
  const isSuperAdminAccount = Boolean(currentUser.is_super_admin || currentUser.nik === 'A001');
  const hasDualRoles = isSuperAdminAccount && Boolean(currentUser.employee_can_access_portal);
  const isActingAsEmployee = hasDualRoles && activePortalRole === 'EMPLOYEE';
  const isSuperAdmin = isSuperAdminAccount && !isActingAsEmployee;
  const isDirector =
    !isActingAsEmployee &&
    (currentUser.job_level === 'DIREKTUR_UTAMA' || currentUser.job_level === 'DIREKTUR_OPS');
  const canGrantPortal = isSuperAdmin || isDirector;
  const hasPerm = (perm: PortalPermissionKey) => {
    if (isSuperAdmin || isDirector) return true;
    if (isActingAsEmployee) return Boolean(currentUser.employee_portal_permissions?.[perm]);
    return Boolean(currentUser.portal_permissions?.[perm]);
  };
  const [tab, setTab] = useState<PortalTab>(
    initialTab === 'testing' && !isSuperAdmin ? 'overview' : initialTab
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
  const [empPayrollFilter, setEmpPayrollFilter] = useState<'ALL' | PayrollType>('ALL');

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
    department_id: '' as string,
    role: '',
    job_level: 'KARYAWAN' as JobLevel,
    supervisor_id: '' as string,
    gender: 'L' as 'L' | 'P',
    pin: '1234',
    shift_id: 1,
    attendance_mode: 'TERMINAL_FACE' as AttendanceMode,
    location_id: 1,
    payroll_type: 'BULANAN' as PayrollType,
    phone: '',
    leave_quota: 12,
  });

  const [shiftSubTab, setShiftSubTab] = useState<'master' | 'roster'>('master');
  const [activeShiftSlot, setActiveShiftSlot] = useState<number>(1);
  const [showAddShift, setShowAddShift] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [newShift, setNewShift] = useState<{
    name: string;
    code: string;
    category: string;
    short_code: string;
    start_time: string;
    end_time: string;
    grace_minutes: number;
    is_flexible: boolean;
    required_work_minutes: number;
    work_days: number;
    work_days_mask: string;
    holiday_work: boolean;
    rules: ShiftRule[];
    shift_tabs: ShiftTab[];
  }>({
    name: '',
    code: '',
    category: 'Umum',
    short_code: '',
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
    shift_tabs: [
      {
        slot: 1,
        label: 'Shift 1',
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

  const { data: unclosedList = [], refresh: refreshUnclosed } = useFastQuery<UnclosedAttendanceRecord[]>(
    'att:unclosed',
    '/api/attendance/unclosed'
  );
  const [unclosedFilter, setUnclosedFilter] = useState<'ALL' | 'LOCKED_20H' | 'ACTIVE'>('ALL');
  const [resolvingUnclosed, setResolvingUnclosed] = useState<UnclosedAttendanceRecord | null>(null);
  const [resolveForm, setResolveForm] = useState({
    clock_out: '17:30',
    status: 'Hadir' as 'Hadir' | 'Terlambat',
    notes: '',
  });
  const [resolveBusy, setResolveBusy] = useState(false);

  const { data: overtimeList = [], refresh: refreshOt } = useFastQuery<OvertimeLog[]>(
    'ot:all',
    '/api/overtime'
  );
  const [showOtModal, setShowOtModal] = useState(false);
  const [otBusy, setOtBusy] = useState(false);
  const [otForm, setOtForm] = useState({
    employee_id: '',
    date: new Date().toISOString().slice(0, 10),
    start_time: '17:30',
    end_time: '19:30',
    task_description: '',
    status: 'approved' as 'approved' | 'pending',
  });

  const { data: employees = [], refresh: refreshEmps } = useFastQuery<Employee[]>(
    'emp:all',
    '/api/employees'
  );

  const { data: departmentsList = [], refresh: refreshDepts } = useFastQuery<Department[]>(
    'departments:all',
    '/api/departments'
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

  const [kioskKeyVal, setKioskKeyVal] = useState<string>('');
  const [importingEmp, setImportingEmp] = useState(false);
  const [showSwitchRoleModal, setShowSwitchRoleModal] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [spinningDash, setSpinningDash] = useState(false);
  const [spinningUnclosed, setSpinningUnclosed] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [profileMenuOpen]);

  useEffect(() => {
    void fetch('/api/kiosk/key')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.kioskKey) {
          setKioskKeyVal(d.kioskKey);
          setKioskKey(d.kioskKey);
        }
      })
      .catch(() => { });
  }, []);

  const handleExportAttendanceXlsx = async () => {
    try {
      const month = (startDate || new Date().toISOString().slice(0, 7)).slice(0, 7);
      const q = new URLSearchParams({ month });
      if (startDate) q.set('start_date', startDate);
      if (endDate) q.set('end_date', endDate);
      const res = await fetch(`/api/attendance/export-xlsx?${q.toString()}`);
      if (!res.ok) {
        showToast('Gagal mengekspor laporan Excel');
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
      showToast('Laporan Excel (.xlsx) berhasil diunduh!');
    } catch {
      showToast('Gagal mengekspor Excel');
    }
  };

  const handleDownloadImportTemplate = async () => {
    try {
      const res = await fetch('/api/employees/import-template');
      if (!res.ok) {
        showToast('Gagal mengunduh template import');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'template-import-karyawan-pkg.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      showToast('Gagal mengunduh template');
    }
  };

  const handleImportEmployeesFile = async (file: File | null) => {
    if (!file) return;
    setImportingEmp(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/employees/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileBase64: base64 }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Import gagal');
      } else {
        showToast(`Import selesai: ${data.inserted} baru, ${data.updated} diperbarui, ${data.skipped} dilewati.`);
        void refreshEmps();
        void refreshDash();
      }
    } catch {
      showToast('Gagal memproses file import');
    } finally {
      setImportingEmp(false);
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
      body: JSON.stringify({
        ...newEmp,
        department_id: newEmp.department_id ? Number(newEmp.department_id) : undefined,
        supervisor_id: newEmp.supervisor_id ? Number(newEmp.supervisor_id) : null,
      }),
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
      department: departmentsList[0]?.name || 'Teknologi & Sistem',
      department_id: departmentsList[0]?.id ? String(departmentsList[0].id) : '',
      role: '',
      job_level: 'KARYAWAN',
      supervisor_id: departmentsList[0]?.head_employee_id ? String(departmentsList[0].head_employee_id) : '',
      gender: 'L',
      pin: '1234',
      shift_id: 1,
      attendance_mode: 'TERMINAL_FACE',
      location_id: 1,
      payroll_type: 'BULANAN',
      phone: '',
      leave_quota: 12,
    });
    showToast('Karyawan baru berhasil didaftarkan');
    void refreshEmps();
    void refreshDepts();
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
        department_id: editingEmp.department_id ?? undefined,
        role: editingEmp.role,
        job_level: editingEmp.job_level || 'KARYAWAN',
        supervisor_id: editingEmp.supervisor_id ?? null,
        pin: editingEmp.pin,
        gender: editingEmp.gender,
        shift_id: editingEmp.shift_id,
        attendance_mode: editingEmp.attendance_mode || 'TERMINAL_FACE',
        location_id: editingEmp.location_id ?? 1,
        payroll_type: editingEmp.payroll_type === 'HARIAN' ? 'HARIAN' : 'BULANAN',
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
    void refreshDepts();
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
    patch: { attendance_mode?: AttendanceMode; location_id?: number; job_level?: JobLevel; payroll_type?: PayrollType }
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

  const handleToggleOvertimeEligible = async (emp: Employee) => {
    const nextVal = !(emp.is_overtime_eligible !== false);
    setOptimisticData<Employee[]>('emp:all', (prev = []) =>
      prev.map((item) => (item.id === emp.id ? { ...item, is_overtime_eligible: nextVal } : item))
    );
    await fetch(`/api/employees/${emp.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_overtime_eligible: nextVal }),
    });
    showToast(
      nextVal
        ? `${emp.name} masuk daftar berhak lembur (SPL)`
        : `${emp.name} dikeluarkan dari daftar berhak lembur (SPL)`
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
      prev.map((o) => (o.id === otId ? { ...o, status, reviewed_by: currentUser.name || 'HR Admin' } : o))
    );
    await fetch(`/api/overtime/${otId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, reviewed_by: currentUser.name || 'HR Admin' }),
    });
    showToast(status === 'approved' ? 'Lemburan disetujui' : 'Lemburan ditolak');
    void refreshOt();
    void refreshAtt();
    void refreshDash();
  };

  const handleCreateOvertime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otForm.employee_id || !otForm.task_description.trim()) {
      showToast('Pilih karyawan dan isi uraian lembur');
      return;
    }
    setOtBusy(true);
    try {
      const res = await fetch('/api/overtime', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: Number(otForm.employee_id),
          date: otForm.date,
          start_time: otForm.start_time,
          end_time: otForm.end_time,
          task_description: otForm.task_description.trim(),
          status: otForm.status,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Gagal menyimpan data lembur');
        return;
      }
      setShowOtModal(false);
      setOtForm((f) => ({ ...f, task_description: '' }));
      showToast('Data lemburan berhasil dicatat');
      void refreshOt();
      void refreshAtt();
      void refreshDash();
    } finally {
      setOtBusy(false);
    }
  };

  const handleDeleteOvertime = async (otId: number) => {
    const res = await fetch(`/api/overtime/${otId}`, { method: 'DELETE' });
    if (res.ok) {
      showToast('Data lemburan dihapus');
      void refreshOt();
      void refreshAtt();
      void refreshDash();
    }
  };

  const handleResolveUnclosed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingUnclosed) return;
    setResolveBusy(true);
    try {
      const res = await fetch(`/api/attendance/${resolvingUnclosed.id}/resolve-unclosed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(resolveForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Gagal mengonfirmasi jam pulang');
        return;
      }
      showToast(`Jam pulang ${resolvingUnclosed.name} dikonfirmasi & akses absen dibuka`);
      setResolvingUnclosed(null);
      void refreshUnclosed();
      void refreshAtt();
      void refreshDash();
    } finally {
      setResolveBusy(false);
    }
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
        category: 'Umum',
        short_code: '',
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
        shift_tabs: [
          {
            slot: 1,
            label: 'Shift 1',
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
          },
        ],
      });
      setActiveShiftSlot(1);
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
              className="space-y-2.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#0F172A]">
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
                    <button
                      key={w.d}
                      type="button"
                      disabled={locked}
                      onClick={() => !locked && toggleRuleDay(idx, w.d)}
                      title={
                        locked
                          ? `${w.label} sudah dipakai di aturan lain`
                          : `Pilih hari ${w.label}`
                      }
                      className={`flex select-none flex-col items-center justify-center gap-0.5 rounded-xl border py-1.5 text-[10px] font-bold transition ${locked
                        ? 'cursor-not-allowed border-[#E2E8F0] bg-[#E2E8F0]/60 text-[#B8B2A6] opacity-55'
                        : checked
                          ? 'cursor-pointer border-[#0F172A] bg-[#0F172A] text-white'
                          : 'cursor-pointer border-[#E2E8F0] bg-white text-[#57534E] hover:border-[#0F172A]/40'
                        }`}
                    >
                      <span>{w.label}</span>
                      <span
                        className={`flex h-3 w-3 items-center justify-center rounded-[3px] border text-[8px] ${locked
                          ? 'border-[#C8C2B8] bg-[#E2E8F0]'
                          : checked
                            ? 'border-white bg-[#2563EB] text-white'
                            : 'border-[#D6D3D1] bg-white'
                          }`}
                      >
                        {checked && <Check className="h-2.5 w-2.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Pengaturan jam kerja muncul otomatis begitu minimal 1 hari dicentang */}
              {hasDays ? (
                <div className="space-y-2 border-t border-[#E2E8F0] pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#E2E8F0] p-0.5">
                      <button
                        type="button"
                        onClick={() => updateRule(idx, { is_flexible: false })}
                        className={`rounded-md px-2.5 py-1 text-[10px] font-bold ${!rule.is_flexible ? 'bg-[#0F172A] text-white' : 'text-[#57534E]'
                          }`}
                      >
                        Jam Tetap
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRule(idx, { is_flexible: true })}
                        className={`rounded-md px-2.5 py-1 text-[10px] font-bold ${rule.is_flexible ? 'bg-[#2563EB] text-white' : 'text-[#57534E]'
                          }`}
                      >
                        Fleksibel
                      </button>
                    </div>
                    <span className="font-mono-num rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-[#0F172A] ring-1 ring-[#E2E8F0]">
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
                          className="font-mono-num mt-0.5 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[#1C1917]"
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
                          className="font-mono-num mt-0.5 w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[#1C1917]"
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
                          className="mt-0.5 w-full rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5 text-[#1C1917]"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#78716C]">Pulang</label>
                        <input
                          type="time"
                          value={rule.end_time}
                          onChange={(e) => updateRule(idx, { end_time: e.target.value })}
                          className="mt-0.5 w-full rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5 text-[#1C1917]"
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
                          className="font-mono-num mt-0.5 w-full rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5 text-[#1C1917]"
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
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#0F172A]/30 bg-white py-2 text-[11px] font-bold text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <Plus className="h-3.5 w-3.5 text-[#2563EB]" />
            Tambah Aturan Hari (mis. Sabtu Setengah Hari)
          </button>
        )}

        {/* Checkbox Tanggal Merah */}
        <div className="flex items-center justify-between rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5">
          <div>
            <div className="text-[11px] font-bold text-[#0F172A]">Tanggal Merah Tetap Masuk</div>
            <div className="text-[10px] text-[#78716C]">
              {draft.holiday_work
                ? 'Masuk kerja meski tanggal merah nasional'
                : 'Libur mengikuti daftar tanggal merah nasional'}
            </div>
          </div>
          <CustomCheckbox
            checked={Boolean(draft.holiday_work)}
            onChange={(val) => setDraft({ ...draft, holiday_work: val })}
          />
        </div>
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

  const navItems: Array<{
    id: PortalTab;
    label: string;
    icon: typeof LayoutGrid;
    badge?: number;
    section?: string;
  }> = [
      { id: 'overview', label: 'Ringkasan', icon: LayoutGrid, section: 'Operasional' },
      ...(hasPerm('attendance')
        ? [
          { id: 'attendance' as PortalTab, label: 'Masa & Data Absen', icon: Calendar },
          {
            id: 'unclosed' as PortalTab,
            label: 'Belum Absen Pulang',
            icon: AlertTriangle,
            badge:
              dashboard?.kpi.overdueUnclosedCount ||
              unclosedList.filter((u) => u.is_locked_20h).length ||
              0,
          },
          { id: 'monthly' as PortalTab, label: 'Rekap Bulanan', icon: BarChart3 },
        ]
        : []),
      ...(hasPerm('overtime')
        ? [{ id: 'overtime' as PortalTab, label: 'Data Lemburan', icon: Timer, badge: dashboard?.kpi.pendingOvertime || 0 }]
        : []),
      ...(hasPerm('requests')
        ? [
          { id: 'approvals' as PortalTab, label: 'Cuti, Izin & Sakit', icon: FileCheck2, badge: dashboard?.kpi.pendingRequests || 0 },
          { id: 'shift_swaps' as PortalTab, label: 'Tukar Shift', icon: ArrowLeftRight },
        ]
        : []),
      ...(hasPerm('employees')
        ? [
          { id: 'employees' as PortalTab, label: 'Karyawan & Wajah', icon: Users },
          { id: 'departments' as PortalTab, label: 'Master Departemen', icon: Building2 },
        ]
        : []),
      ...(hasPerm('payroll')
        ? [{ id: 'payroll' as PortalTab, label: 'Gaji & Slip Gaji', icon: Banknote, section: 'Penggajian' }]
        : []),
      ...(hasPerm('shifts_locations')
        ? [
          { id: 'shifts' as PortalTab, label: 'Jadwal Shift', icon: Clock, section: 'Konfigurasi' },
          { id: 'locations' as PortalTab, label: 'Lokasi & GPS', icon: MapPin },
          { id: 'terminals' as PortalTab, label: 'Perangkat Terminal', icon: Monitor },
          { id: 'settings' as PortalTab, label: 'Pengaturan', icon: Settings },
        ]
        : []),
      ...(canGrantPortal
        ? [
          {
            id: 'portal_access' as PortalTab,
            label: 'Akses & Role Portal',
            icon: ShieldCheck,
            section: 'Otorisasi',
          },
        ]
        : []),
      ...(isSuperAdmin
        ? [
          { id: 'audit_logs' as PortalTab, label: 'Audit Log Sistem', icon: ShieldAlert, section: 'Super Admin' },
          { id: 'testing' as PortalTab, label: 'Hapus & Atur Absen', icon: Wrench },
        ]
        : []),
    ];

  const kpi = dashboard?.kpi;
  const currentNav = navItems.find((n) => n.id === tab);

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-[#1C1917]">
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed right-4 bottom-20 left-4 z-50 flex items-center gap-2.5 rounded-2xl border border-[#0F172A]/15 bg-[#0F172A] px-4 py-3 text-xs font-medium text-[#F8FAFC] shadow-xl sm:left-auto sm:right-6 lg:bottom-6"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2563EB]" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Desktop Sidebar Only (Hidden completely on Mobile/Tablet) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#E2E8F0] bg-white lg:flex">
        <div className="flex items-center gap-3 border-b border-[#E2E8F0] px-5 py-5">
          <BrandMark className="h-9 w-9 shrink-0" />
          <div className="min-w-0">
            <div className="truncate text-sm font-extrabold tracking-tight text-[#0F172A]">
              PKG HR
            </div>
            <div className="truncate text-[11px] font-medium text-[#78716C]">
              {settings?.company_name || 'PKG'}
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <div key={item.id}>
                {item.section && (
                  <div className="px-3 pb-1.5 pt-3 first:pt-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    {item.section}
                  </div>
                )}
                <button
                  onClick={() => setTab(item.id)}
                  className={`relative flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition ${active ? 'text-white' : 'text-[#57534E] hover:bg-[#F8FAFC] hover:text-[#1C1917]'
                    }`}
                >
                  {active && (
                    <motion.span
                      layoutId="portal-sidebar-pill"
                      className="absolute inset-0 rounded-xl bg-[#0F172A]"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${active ? 'text-[#2563EB]' : 'text-[#78716C]'}`} />
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`relative z-10 rounded-full px-2 py-0.5 text-[11px] font-bold ${active ? 'bg-[#2563EB] text-white' : 'bg-amber-100 text-amber-800'
                        }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#E2E8F0] bg-white/95 px-4 py-3 backdrop-blur-md lg:bg-[#F8FAFC]/90 lg:px-8 lg:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark className="h-8 w-8 shrink-0 lg:hidden" />
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold tracking-tight text-[#0F172A] lg:text-xl">
                {currentNav?.label}
              </h1>
              <p className="hidden text-xs text-[#78716C] sm:block">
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
            <div className="hidden items-center gap-2 rounded-full border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] md:flex">
              <span
                className={`h-2 w-2 rounded-full ${sseConnected ? 'bg-emerald-600' : 'bg-amber-500'
                  }`}
              />
              {sseConnected ? 'Sinkronisasi Real-Time' : 'Mode Lokal'}
            </div>

            {/* Profile Menu Dropdown (Header Kanan) */}
            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="flex items-center gap-2.5 rounded-2xl border border-[#E2E8F0] bg-white py-1.5 pl-1.5 pr-3 text-left shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
              >
                {currentUser.face_photo ? (
                  <img
                    src={currentUser.face_photo}
                    alt={currentUser.name}
                    className="h-8 w-8 rounded-xl object-cover ring-1 ring-slate-200"
                  />
                ) : (
                  <div
                    className="flex h-8 w-8 items-center justify-center rounded-xl text-[11px] font-bold text-white"
                    style={{ backgroundColor: currentUser.avatar_color || '#0F172A' }}
                  >
                    {getInitials(currentUser.name)}
                  </div>
                )}
                <div className="hidden min-w-0 sm:block">
                  <div className="flex items-center gap-1.5">
                    <span className="max-w-[130px] truncate text-xs font-bold text-[#0F172A]">
                      {currentUser.name}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${
                        isSuperAdmin
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {isSuperAdmin ? 'Super User' : JOB_LEVEL_LABEL[currentUser.job_level || 'KARYAWAN']}
                    </span>
                  </div>
                  <div className="font-mono-num text-[10px] text-[#78716C]">{currentUser.nik}</div>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#78716C] transition-transform ${
                    profileMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence>
                {profileMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-60 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-1.5 shadow-xl"
                  >
                    <div className="border-b border-slate-100 px-3 py-2.5">
                      <div className="truncate text-xs font-extrabold text-[#0F172A]">
                        {currentUser.name}
                      </div>
                      <div className="font-mono-num mt-0.5 truncate text-[11px] text-[#64748B]">
                        {currentUser.nik} • {currentUser.role}
                      </div>
                      <div className="truncate text-[10px] text-[#94A3B8]">
                        {currentUser.department}
                      </div>
                    </div>

                    <div className="mt-1 space-y-0.5">
                      {hasDualRoles && (
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            setShowSwitchRoleModal(true);
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold text-[#0F172A] transition hover:bg-slate-50"
                        >
                          <span className="flex items-center gap-2">
                            <ArrowLeftRight className="h-3.5 w-3.5 text-[#2563EB]" />
                            Switch User
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {isSuperAdmin ? 'Super' : 'Karyawan'}
                          </span>
                        </button>
                      )}

                      <a
                        href={
                          typeof window !== 'undefined' && window.location.port === '5173'
                            ? `${window.location.protocol}//${window.location.hostname}:5174`
                            : '/mobile/'
                        }
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-[#475569] transition hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2">
                          <Smartphone className="h-3.5 w-3.5 text-[#64748B]" />
                          Aplikasi Karyawan
                        </span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                      </a>

                      <div className="my-1 border-t border-slate-100" />

                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onLogout();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Keluar
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 pb-24 sm:p-8 lg:pb-8">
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
                  {/* Hero Blue Attendance Card */}
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    whileHover={{ y: -2 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 26 }}
                    className="relative flex flex-col justify-between overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-6 text-white shadow-lg shadow-blue-950/15 lg:col-span-5"
                  >
                    <div className="pointer-events-none absolute -top-12 -right-12 h-40 w-40 rounded-full bg-blue-500/20 blur-2xl" />
                    <div className="relative flex items-start justify-between">
                      <div>
                        <span className="text-[11px] font-bold uppercase tracking-widest text-blue-400">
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
                        color="#3B82F6"
                        trackColor="rgba(255,255,255,0.14)"
                        label={`${kpi?.attendanceRate ?? 0}%`}
                        sublabel="Hadir"
                      />
                    </div>

                    <div className="relative mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-4">
                      <div>
                        <div className="font-mono-num text-xl font-bold text-white">
                          {kpi?.presentCount ?? 0}/{kpi?.totalEmployees ?? 0}
                        </div>
                        <div className="text-[11px] text-slate-300">Masuk Kerja</div>
                      </div>
                      <div>
                        <div className="font-mono-num text-xl font-bold text-sky-400">
                          {kpi?.onTimeCount ?? 0}
                        </div>
                        <div className="text-[11px] text-slate-300">Tepat Waktu</div>
                      </div>
                      <div>
                        <div className="font-mono-num text-xl font-bold text-amber-300">
                          {kpi?.lateCount ?? 0}
                        </div>
                        <div className="text-[11px] text-slate-300">Terlambat</div>
                      </div>
                    </div>
                  </motion.div>

                  {/* Secondary Modular Bento Cards */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-7">
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.04 }}
                      whileHover={{ y: -2 }}
                      className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500">Biometrik Wajah</span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                          <ScanFace className="h-4 w-4" />
                        </span>
                      </div>
                      <div className="my-3">
                        <div className="font-mono-num text-3xl font-extrabold text-slate-900">
                          {kpi?.faceEnrolledCount ?? 0}
                          <span className="text-base font-medium text-slate-400">
                            /{kpi?.totalEmployees ?? 0}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">Terdaftar wajah</p>
                      </div>
                      <button
                        onClick={() => setTab('employees')}
                        className="text-left text-xs font-bold text-blue-600 transition hover:text-blue-700"
                      >
                        Kelola wajah →
                      </button>
                    </motion.div>

                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.08 }}
                      whileHover={{ y: -2 }}
                      className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500">Antrean Lemburan</span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                          <Timer className="h-4 w-4" />
                        </span>
                      </div>
                      <div className="my-3">
                        <div className="font-mono-num text-3xl font-extrabold text-slate-900">
                          {kpi?.pendingOvertime ?? 0}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">Menunggu persetujuan</p>
                      </div>
                      <button
                        onClick={() => setTab('overtime')}
                        className="text-left text-xs font-bold text-blue-600 transition hover:text-blue-700"
                      >
                        Proses lemburan →
                      </button>
                    </motion.div>

                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.12 }}
                      whileHover={{ y: -2 }}
                      className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500">Cuti & Izin</span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                          <FileCheck2 className="h-4 w-4" />
                        </span>
                      </div>
                      <div className="my-3">
                        <div className="font-mono-num text-3xl font-extrabold text-slate-900">
                          {kpi?.pendingRequests ?? 0}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">Permohonan aktif</p>
                      </div>
                      <button
                        onClick={() => setTab('approvals')}
                        className="text-left text-xs font-bold text-blue-600 transition hover:text-blue-700"
                      >
                        Tinjau izin/cuti →
                      </button>
                    </motion.div>
                  </div>
                </div>

                {(kpi?.overdueUnclosedCount || 0) > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-xs">
                    <div className="flex items-center gap-2.5 text-rose-800">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>
                        <b>{kpi?.overdueUnclosedCount} karyawan</b> belum absen pulang lebih dari 20 jam dan saat ini{' '}
                        <b>terkunci dari absen masuk & keluar</b>.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('unclosed')}
                      className="rounded-xl bg-rose-600 px-3.5 py-1.5 font-bold text-white hover:bg-rose-700"
                    >
                      Lihat & Konfirmasi →
                    </button>
                  </div>
                )}

                {/* Bottom Bento: Modern Spline Chart + Live Check-ins */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-7">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          Tren Kehadiran 7 Hari Kerja
                        </h3>
                        <p className="text-xs text-slate-500">
                          Kurva tepat waktu vs total hadir harian
                        </p>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-medium text-slate-600">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Tepat Waktu
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Total Hadir
                        </span>
                      </div>
                    </div>

                    <ModernTrendChart
                      data={dashboard?.trend || []}
                      maxRef={kpi?.totalEmployees || 8}
                    />

                    <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {(dashboard?.departments || []).map((d) => {
                        const pct = d.total > 0 ? Math.round((d.present / d.total) * 100) : 0;
                        return (
                          <div
                            key={d.department}
                            className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-800">{d.department}</span>
                              <span className="font-mono-num text-slate-500">
                                {d.present}/{d.total}
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${pct}%` }}
                                transition={{ duration: 0.6, ease: 'easeOut' }}
                                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Live Activity Feed */}
                  <div className="rounded-3xl border border-[#E2E8F0] bg-white p-6 lg:col-span-5">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-[#0F172A]">Aktivitas Masuk & Pulang</h3>
                        <p className="text-xs text-[#78716C]">
                          Otomatis tersinkron dengan Aplikasi Karyawan
                        </p>
                      </div>
                      <motion.button
                        whileTap={{ scale: 0.92 }}
                        onClick={async () => {
                          setSpinningDash(true);
                          await Promise.all([refreshDash(), new Promise((r) => setTimeout(r, 600))]);
                          setSpinningDash(false);
                        }}
                        className="rounded-xl border border-[#E2E8F0] p-2 text-[#57534E] transition hover:bg-[#F8FAFC]"
                        title="Refresh"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${spinningDash ? 'animate-spin text-blue-600' : ''}`} />
                      </motion.button>
                    </div>

                    <div className="max-h-[380px] divide-y divide-[#E2E8F0] overflow-y-auto pr-1">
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
                                className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-[#E2E8F0]"
                              />
                            ) : (
                              <div
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                                style={{ backgroundColor: rec.avatar_color || '#0F172A' }}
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
                            <div className="font-mono-num text-xs font-bold text-[#0F172A]">
                              {rec.clock_out ? `Pulang ${rec.clock_out}` : `Masuk ${rec.clock_in}`}
                            </div>
                            <span
                              className={`mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${rec.status === 'Terlambat'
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
                className="rounded-3xl border border-[#E2E8F0] bg-white"
              >
                {/* Masa Absen Preset + Custom Range */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] p-5">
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
                        onClick={() => applyMasaPreset(p.id)}
                        className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#E2E8F0]"
                      >
                        {p.label}
                      </button>
                    ))}
                    <CustomDateRangePicker
                      startDate={startDate}
                      endDate={endDate}
                      onChange={(s, e) => {
                        setStartDate(s);
                        setEndDate(e);
                      }}
                      placeholder="Rentang tanggal"
                      className="w-48"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Cari nama/NIK..."
                        className="rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                      />
                    </div>
                    <CustomSelect
                      value={deptFilter}
                      onChange={setDeptFilter}
                      className="w-36"
                      options={departments.map((d) => ({
                        value: d,
                        label: d === 'ALL' ? 'Semua Dept' : d,
                      }))}
                    />
                    <CustomSelect
                      value={statusFilter}
                      onChange={setStatusFilter}
                      className="w-32"
                      options={[
                        { value: 'ALL', label: 'Semua Status' },
                        { value: 'Hadir', label: 'Hadir' },
                        { value: 'Terlambat', label: 'Terlambat' },
                      ]}
                    />
                    <button
                      onClick={() => setShowManualModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F8FAFC]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Input Manual
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportAttendanceCsv()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F8FAFC]"
                    >
                      <Download className="h-3.5 w-3.5 text-[#2563EB]" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportAttendanceXlsx()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Excel
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#78716C]">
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
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {attendanceList.map((row) => (
                        <tr key={row.id} className="hover:bg-[#F8FAFC]">
                          <td className="font-mono-num whitespace-nowrap px-5 py-3.5 text-[#57534E]">
                            {formatIndonesianDate(row.date)}
                          </td>
                          <td className="px-5 py-3.5">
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
                                <div className="font-bold text-[#1C1917]">{row.name}</div>
                                <div className="font-mono-num text-[11px] text-[#78716C]">
                                  {row.nik} • {row.department}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-md bg-[#F8FAFC] px-2 py-0.5 font-semibold text-[#0F172A]">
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
                              className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${row.status === 'Terlambat'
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
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A] hover:bg-[#E2E8F0]"
                              >
                                <ScanFace className="h-3 w-3 text-[#2563EB]" />
                                Cek Wajah
                              </button>
                              <button
                                onClick={() => setEditingAtt({ ...row })}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1C1917] hover:bg-[#F8FAFC]"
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

            {/* BELUM ABSEN PULANG (>20 JAM TERKUNCI) */}
            {tab === 'unclosed' && (
              <motion.div
                key="unclosed"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#E2E8F0] bg-white p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'ALL', label: `Semua (${unclosedList.length})` },
                        {
                          id: 'LOCKED_20H',
                          label: `Terkunci ≥20 Jam (${unclosedList.filter((u) => u.is_locked_20h).length})`,
                        },
                        {
                          id: 'ACTIVE',
                          label: `Aktif <20 Jam (${unclosedList.filter((u) => !u.is_locked_20h).length})`,
                        },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setUnclosedFilter(f.id)}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${unclosedFilter === f.id
                          ? 'bg-[#0F172A] text-white'
                          : 'border border-[#E2E8F0] bg-white text-[#57534E] hover:bg-[#F8FAFC]'
                          }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#78716C]">
                      Karyawan yang lewat 20 jam tidak absen keluar wajib dikonfirmasi Admin.
                    </span>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={async () => {
                        setSpinningUnclosed(true);
                        await Promise.all([refreshUnclosed(), new Promise((r) => setTimeout(r, 600))]);
                        setSpinningUnclosed(false);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition hover:bg-[#E2E8F0]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${spinningUnclosed ? 'animate-spin text-blue-600' : ''}`} />
                      Refresh
                    </motion.button>
                  </div>
                </div>

                <div className="overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#78716C]">
                        <tr>
                          <th className="px-5 py-3.5 font-semibold">Karyawan</th>
                          <th className="px-4 py-3.5 font-semibold">Tanggal & Jam Masuk</th>
                          <th className="px-4 py-3.5 font-semibold">Durasi Berjalan</th>
                          <th className="px-4 py-3.5 font-semibold">Status Akses</th>
                          <th className="px-5 py-3.5 text-right font-semibold">Konfirmasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {unclosedList
                          .filter((u) =>
                            unclosedFilter === 'LOCKED_20H'
                              ? u.is_locked_20h
                              : unclosedFilter === 'ACTIVE'
                                ? !u.is_locked_20h
                                : true
                          )
                          .map((item) => (
                            <tr key={item.id} className={item.is_locked_20h ? 'bg-rose-50/40' : 'hover:bg-[#F8FAFC]'}>
                              <td className="px-5 py-3.5">
                                <div className="flex items-center gap-2.5">
                                  <div
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                                    style={{ backgroundColor: item.avatar_color || '#0F172A' }}
                                  >
                                    {getInitials(item.name || 'K')}
                                  </div>
                                  <div>
                                    <div className="font-bold text-[#0F172A]">{item.name}</div>
                                    <div className="font-mono-num text-[11px] text-[#78716C]">
                                      {item.nik} • {item.department}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="font-mono-num px-4 py-3.5 text-[#1C1917]">
                                <div>{formatIndonesianDate(item.date)}</div>
                                <div className="text-[11px] text-[#78716C]">
                                  Masuk {item.clock_in} • {item.shift_name}
                                </div>
                              </td>
                              <td className="font-mono-num px-4 py-3.5">
                                <div className={`font-bold ${item.is_locked_20h ? 'text-rose-700' : 'text-[#0F172A]'}`}>
                                  {formatDurationMinutes(item.elapsed_minutes)}
                                </div>
                                <div className="text-[10px] text-[#78716C]">
                                  Target: {formatDurationMinutes(item.required_work_minutes)}
                                </div>
                              </td>
                              <td className="px-4 py-3.5">
                                {item.is_locked_20h ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-800 ring-1 ring-rose-300">
                                    <AlertTriangle className="h-3 w-3" />
                                    Terkunci (≥20 Jam)
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                                    Belum Absen Pulang
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResolvingUnclosed(item);
                                    setResolveForm({
                                      clock_out: item.end_time || '17:30',
                                      status: (item.status === 'Terlambat' ? 'Terlambat' : 'Hadir') as 'Hadir' | 'Terlambat',
                                      notes: '',
                                    });
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Konfirmasi Pulang
                                </button>
                              </td>
                            </tr>
                          ))}
                        {unclosedList.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-5 py-10 text-center text-xs text-[#78716C]">
                              Tidak ada karyawan yang belum absen pulang.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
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
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${otFilter === f.id
                          ? 'bg-[#0F172A] text-white'
                          : 'border border-[#E2E8F0] bg-white text-[#57534E] hover:bg-[#F8FAFC]'
                          }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-xs text-[#78716C]">
                      Lembur hanya tercatat dari input Atasan atau HR (tidak diajukan karyawan).
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setOtForm((f) => ({
                          ...f,
                          employee_id: f.employee_id || (employees[0] ? String(employees[0].id) : ''),
                        }));
                        setShowOtModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Input Lembur
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {filteredOvertime.map((ot) => (
                    <div
                      key={ot.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#E2E8F0] bg-white p-5"
                    >
                      <div className="flex items-start gap-3.5">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: ot.avatar_color || '#0F172A' }}
                        >
                          {getInitials(ot.name || 'K')}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#1C1917]">{ot.name}</span>
                            <span className="font-mono-num text-xs text-[#78716C]">({ot.nik})</span>
                            <span className="rounded-md bg-[#F8FAFC] px-2 py-0.5 font-mono-num text-[11px] font-semibold text-[#0F172A]">
                              {ot.date} • {ot.start_time}–{ot.end_time || 'Berjalan'}
                            </span>
                            <span className="rounded-md bg-amber-50 px-2 py-0.5 font-mono-num text-[11px] font-bold text-amber-800">
                              {formatDurationMinutes(ot.duration_minutes)}
                            </span>
                            {ot.submitted_by && (
                              <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                                Input: {ot.submitted_by}
                              </span>
                            )}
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
                              className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E293B]"
                            >
                              <Check className="h-3.5 w-3.5 text-[#2563EB]" />
                              Setujui Lembur
                            </button>
                          </>
                        ) : (
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${ot.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                              : 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                              }`}
                          >
                            {ot.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteOvertime(ot.id)}
                          title="Hapus data lembur"
                          className="rounded-xl border border-slate-200 p-2 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {filteredOvertime.length === 0 && (
                    <div className="rounded-3xl border border-[#E2E8F0] bg-white p-10 text-center text-xs text-[#78716C]">
                      Belum ada data lemburan yang diinput Atasan atau HR.
                    </div>
                  )}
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
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${reqFilter === f.id
                        ? 'bg-[#0F172A] text-white'
                        : 'border border-[#E2E8F0] bg-white text-[#57534E]'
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
                      className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#E2E8F0] bg-white p-5"
                    >
                      <div className="flex items-start gap-3.5">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: r.avatar_color || '#0F172A' }}
                        >
                          {getInitials(r.name || 'K')}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#1C1917]">{r.name}</span>
                            <span className="font-mono-num text-xs text-[#78716C]">({r.nik})</span>
                            <span className="rounded-md bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-bold text-[#0F172A]">
                              {r.type} • {r.days_count || 1} hari
                            </span>
                            {r.status === 'pending' && (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.approval_stage === 'SUPERVISOR'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-blue-100 text-blue-800'
                                  }`}
                              >
                                {r.approval_stage === 'SUPERVISOR'
                                  ? 'Menunggu Atasan'
                                  : 'Menunggu HR'}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-[#57534E]">{r.reason}</p>
                          <p className="font-mono-num mt-1.5 text-[11px] text-[#A8A29E]">
                            {r.start_date} s/d {r.end_date}
                            {r.supervisor_name ? ` • Atasan: ${r.supervisor_name}` : ''}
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
                              className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-white"
                            >
                              <Check className="h-3.5 w-3.5 text-[#2563EB]" />
                              Setujui
                            </button>
                          </>
                        ) : (
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${r.status === 'approved'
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
                className="rounded-3xl border border-[#E2E8F0] bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] p-5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A8A29E]" />
                      <input
                        value={empSearch}
                        onChange={(e) => setEmpSearch(e.target.value)}
                        placeholder="Cari nama, NIK, atau departemen..."
                        className="w-64 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-2 pl-8 pr-3 text-xs text-[#1C1917] outline-none focus:border-[#0F172A]"
                      />
                    </div>
                    <CustomSelect
                      value={empPayrollFilter}
                      onChange={(val) => setEmpPayrollFilter(val as 'ALL' | PayrollType)}
                      className="w-40"
                      options={[
                        { value: 'ALL', label: 'Semua Penggajian' },
                        { value: 'BULANAN', label: 'Bulanan' },
                        { value: 'HARIAN', label: 'Harian' },
                      ]}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDownloadImportTemplate()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#F8FAFC]"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                      Template
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">
                      <Upload className="h-3.5 w-3.5" />
                      {importingEmp ? 'Mengimpor...' : 'Import'}
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        disabled={importingEmp}
                        className="hidden"
                        onChange={(e) => {
                          void handleImportEmployeesFile(e.target.files?.[0] || null);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      onClick={() => setShowAddEmp(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B]"
                    >
                      <UserPlus className="h-3.5 w-3.5 text-[#2563EB]" />
                      Tambah Karyawan
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#78716C]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Karyawan</th>
                        <th className="px-3 py-3 font-semibold">Departemen &amp; Atasan</th>
                        <th className="px-3 py-3 font-semibold">Penggajian</th>
                        <th className="px-3 py-3 font-semibold">Shift &amp; Cuti</th>
                        <th className="px-3 py-3 font-semibold">Metode Absen</th>
                        <th className="px-3 py-3 font-semibold">Level Jabatan</th>
                        <th className="px-3 py-3 font-semibold">Wajah</th>
                        <th className="px-3 py-3 font-semibold">Berhak Lembur</th>
                        <th className="px-3 py-3 font-semibold">Admin Terminal</th>
                        <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {employees
                        .filter((emp) => {
                          if (empPayrollFilter !== 'ALL' && (emp.payroll_type || 'BULANAN') !== empPayrollFilter) {
                            return false;
                          }
                          const q = empSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            emp.name.toLowerCase().includes(q) ||
                            emp.nik.toLowerCase().includes(q) ||
                            emp.department.toLowerCase().includes(q)
                          );
                        })
                        .map((emp) => {
                          const canModifyEmp = isSuperAdmin || emp.nik !== 'A001';
                          return (
                            <tr key={emp.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="relative shrink-0">
                                    {emp.face_photo ? (
                                      <img
                                        src={emp.face_photo}
                                        alt={emp.name}
                                        className="h-9 w-9 rounded-full object-cover ring-1 ring-[#E2E8F0]"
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
                                  <div>
                                    <div className="flex items-center gap-1.5 font-bold text-[#1C1917]">
                                      <span>{emp.name}</span>
                                      {emp.face_enrolled && (
                                        <CheckCircle2
                                          className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                                          aria-label="Wajah Terdaftar"
                                        />
                                      )}
                                    </div>
                                    <div className="font-mono-num text-[11px] text-[#78716C]">
                                      {emp.nik}{emp.email ? ` • ${emp.email}` : ''}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              <td className="px-3 py-3">
                                <div className="font-semibold text-[#1C1917]">{emp.role}</div>
                                <div className="text-[11px] text-[#78716C]">{emp.department}</div>
                                {emp.supervisor_name && (
                                  <div className="text-[10px] text-slate-400">
                                    Atasan: {emp.supervisor_name}
                                  </div>
                                )}
                              </td>

                              <td className="px-3 py-3">
                                <CustomSelect
                                  value={emp.payroll_type === 'HARIAN' ? 'HARIAN' : 'BULANAN'}
                                  disabled={!canModifyEmp}
                                  onChange={(val) =>
                                    void handlePatchEmployeeAccess(emp, {
                                      payroll_type: val as PayrollType,
                                    })
                                  }
                                  className="w-[98px]"
                                  buttonClassName={
                                    emp.payroll_type === 'HARIAN'
                                      ? '!border-amber-200 !bg-amber-50 !text-amber-800 !py-1 !text-[11px]'
                                      : '!border-blue-200 !bg-blue-50 !text-blue-800 !py-1 !text-[11px]'
                                  }
                                  options={[
                                    { value: 'BULANAN', label: 'Bulanan' },
                                    { value: 'HARIAN', label: 'Harian' },
                                  ]}
                                />
                              </td>

                              <td className="px-3 py-3">
                                <div className="flex flex-wrap items-center gap-1 font-medium text-[#1C1917]">
                                  <span>{emp.shift_name}</span>
                                  {emp.is_flexible && (
                                    <span className="rounded bg-[#2563EB]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#1D4ED8]">
                                      Fleksibel
                                    </span>
                                  )}
                                  <span className="rounded bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-semibold text-[#57534E]">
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

                              <td className="px-3 py-3">
                                <div className="w-[118px] space-y-1">
                                  <CustomSelect
                                    value={emp.attendance_mode || 'TERMINAL_FACE'}
                                    disabled={!canModifyEmp}
                                    onChange={(val) =>
                                      void handlePatchEmployeeAccess(emp, {
                                        attendance_mode: val as AttendanceMode,
                                      })
                                    }
                                    buttonClassName={
                                      emp.attendance_mode === 'MOBILE_GPS'
                                        ? '!border-sky-200 !bg-sky-50 !text-sky-900 !py-1 !text-[11px]'
                                        : emp.attendance_mode === 'BOTH'
                                          ? '!border-blue-200 !bg-blue-50 !text-blue-900 !py-1 !text-[11px]'
                                          : '!py-1 !text-[11px]'
                                    }
                                    options={[
                                      { value: 'TERMINAL_FACE', label: 'Terminal' },
                                      { value: 'MOBILE_GPS', label: 'GPS HP' },
                                      { value: 'BOTH', label: 'Terminal + HP' },
                                    ]}
                                  />
                                  {(emp.attendance_mode === 'MOBILE_GPS' ||
                                    emp.attendance_mode === 'BOTH') && (
                                      <CustomSelect
                                        value={String(emp.location_id ?? 1)}
                                        disabled={!canModifyEmp}
                                        onChange={(val) =>
                                          void handlePatchEmployeeAccess(emp, {
                                            location_id: Number(val),
                                          })
                                        }
                                        buttonClassName="!py-0.5 !text-[10px] !bg-slate-50"
                                        options={locations.map((l) => ({
                                          value: String(l.id),
                                          label: `${l.name} (${l.radius_meters}m)`,
                                        }))}
                                      />
                                    )}
                                </div>
                              </td>

                              <td className="px-3 py-3">
                                {canModifyEmp &&
                                  (canGrantPortal ||
                                    (emp.job_level !== 'DIREKTUR_UTAMA' && emp.job_level !== 'DIREKTUR_OPS')) ? (
                                  <CustomSelect
                                    value={emp.job_level || 'KARYAWAN'}
                                    onChange={(val) =>
                                      void handlePatchEmployeeAccess(emp, {
                                        job_level: val as JobLevel,
                                      })
                                    }
                                    className="w-[126px]"
                                    buttonClassName={
                                      emp.job_level === 'DIREKTUR_UTAMA'
                                        ? '!border-slate-900 !bg-slate-900 !text-white !py-1 !text-[11px]'
                                        : emp.job_level === 'DIREKTUR_OPS'
                                          ? '!border-blue-200 !bg-blue-50 !text-blue-800 !py-1 !text-[11px]'
                                          : emp.job_level === 'PIMPINAN_DEPT'
                                            ? '!border-indigo-200 !bg-indigo-50 !text-indigo-800 !py-1 !text-[11px]'
                                            : '!py-1 !text-[11px]'
                                    }
                                    options={
                                      canGrantPortal
                                        ? [
                                          { value: 'KARYAWAN', label: 'Karyawan' },
                                          { value: 'STAFF', label: 'Staff' },
                                          { value: 'PIMPINAN_DEPT', label: 'Pimpinan Dept' },
                                          { value: 'DIREKTUR_OPS', label: 'Direktur Ops' },
                                          { value: 'DIREKTUR_UTAMA', label: 'Direktur Utama' },
                                        ]
                                        : [
                                          { value: 'KARYAWAN', label: 'Karyawan' },
                                          { value: 'STAFF', label: 'Staff' },
                                          { value: 'PIMPINAN_DEPT', label: 'Pimpinan Dept' },
                                        ]
                                    }
                                  />
                                ) : (
                                  <span
                                    className={`inline-flex w-[126px] items-center justify-center whitespace-nowrap rounded-xl px-2 py-1 text-[11px] font-bold ${emp.job_level === 'DIREKTUR_UTAMA'
                                      ? 'bg-slate-900 text-white'
                                      : emp.job_level === 'DIREKTUR_OPS'
                                        ? 'bg-blue-50 text-blue-800 ring-1 ring-blue-200'
                                        : emp.job_level === 'PIMPINAN_DEPT'
                                          ? 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
                                          : 'bg-slate-100 text-slate-600'
                                      }`}
                                  >
                                    {JOB_LEVEL_LABEL[emp.job_level || 'KARYAWAN']}
                                  </span>
                                )}
                              </td>

                              <td className="px-3 py-3 whitespace-nowrap">
                                {emp.face_enrolled ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-200">
                                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                    Terdaftar
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                    Belum Rekam
                                  </span>
                                )}
                              </td>

                              <td className="px-3 py-3 whitespace-nowrap">
                                <CustomCheckbox
                                  size="sm"
                                  disabled={!canModifyEmp}
                                  checked={emp.is_overtime_eligible !== false}
                                  onChange={() => canModifyEmp && void handleToggleOvertimeEligible(emp)}
                                  label={
                                    <span
                                      className={`text-[11px] font-semibold ${
                                        emp.is_overtime_eligible !== false ? 'text-emerald-700' : 'text-slate-400'
                                      }`}
                                    >
                                      {emp.is_overtime_eligible !== false ? 'Ya' : 'Tidak'}
                                    </span>
                                  }
                                />
                              </td>

                              <td className="px-3 py-3 whitespace-nowrap">
                                <CustomCheckbox
                                  size="sm"
                                  disabled={!canModifyEmp}
                                  checked={Boolean(emp.is_terminal_admin)}
                                  onChange={() => canModifyEmp && void handleToggleTerminalAdmin(emp)}
                                  label={
                                    <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                                      <ShieldCheck
                                        className={`h-3.5 w-3.5 ${
                                          emp.is_terminal_admin ? 'text-blue-600' : 'text-slate-400'
                                        }`}
                                      />
                                      {emp.is_terminal_admin ? 'Aktif' : 'Tidak'}
                                    </span>
                                  }
                                />
                              </td>

                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                {canModifyEmp ? (
                                  <RowActionMenu
                                    items={[
                                      {
                                        label: emp.face_enrolled ? 'Perbarui Wajah' : 'Daftar Wajah',
                                        icon: ScanFace,
                                        onClick: () => setEnrollEmp(emp),
                                      },
                                      {
                                        label: 'Edit Karyawan',
                                        icon: Edit3,
                                        onClick: () => setEditingEmp({ ...emp }),
                                      },
                                      ...(emp.nik !== 'A001'
                                        ? [
                                          {
                                            label: 'Hapus Karyawan',
                                            icon: Trash2,
                                            danger: true,
                                            onClick: () => setDeletingEmp(emp),
                                          },
                                        ]
                                        : []),
                                    ]}
                                  />
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-500">
                                    Dilindungi
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {/* JADWAL SHIFT & HARI LIBUR */}
            {tab === 'shifts' && (
              <motion.div
                key="shifts"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-4"
              >
                <div className="inline-flex rounded-2xl border border-[#E2E8F0] bg-white p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setShiftSubTab('master')}
                    className={`rounded-xl px-4 py-1.5 transition ${
                      shiftSubTab === 'master' ? 'bg-[#0F172A] text-white' : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Master Shift
                  </button>
                  <button
                    type="button"
                    onClick={() => setShiftSubTab('roster')}
                    className={`rounded-xl px-4 py-1.5 transition ${
                      shiftSubTab === 'roster' ? 'bg-[#0F172A] text-white' : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Jadwal Shift Bulanan
                  </button>
                </div>

                {shiftSubTab === 'roster' ? (
                  <RosterTab departments={departments} onToast={showToast} />
                ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-4 rounded-3xl border border-[#E2E8F0] bg-white p-6 lg:col-span-7">
                  <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-[#2563EB]" />
                      <h2 className="text-sm font-bold text-[#0F172A]">Jadwal Shift Kerja</h2>
                    </div>
                    <button
                      onClick={() => setShowAddShift(true)}
                      className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Shift
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {shifts.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-2xl bg-[#F8FAFC] px-4 py-3 text-xs ring-1 ring-[#E2E8F0]"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#1C1917]">
                            <span>{s.name}</span>
                            <span className="font-mono-num text-[#78716C]">({s.code})</span>
                            <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                              {s.category || 'Umum'}
                              {(s.shift_tabs?.length || 1) > 1 ? ` • ${s.shift_tabs?.length} Shift` : ''}
                            </span>
                            {s.is_flexible && (
                              <span className="rounded-md bg-[#2563EB]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#1D4ED8]">
                                Fleksibel
                              </span>
                            )}
                            <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#57534E] ring-1 ring-[#E2E8F0]">
                              {formatMaskSummary(s.work_days_mask, s.work_days)}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${s.holiday_work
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
                                  <span className="font-semibold text-[#0F172A]">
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
                          <div className="font-mono-num rounded-lg bg-white px-2.5 py-1 font-bold text-[#0F172A] ring-1 ring-[#E2E8F0]">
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
                            className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#57534E] hover:bg-[#F8FAFC]"
                            title="Edit Shift"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Daftar Tanggal Merah */}
                <div className="space-y-4 rounded-3xl border border-[#E2E8F0] bg-white p-6 lg:col-span-5">
                  <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3">
                    <CalendarOff className="h-4 w-4 text-rose-600" />
                    <h2 className="text-sm font-bold text-[#0F172A]">
                      Tanggal Merah &amp; Hari Libur
                    </h2>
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
                  <div className="space-y-2.5 border-t border-slate-100 pt-3">
                    <CustomDatePicker
                      value={newHoliday.date}
                      onChange={(val) => setNewHoliday({ ...newHoliday, date: val })}
                      placeholder="Pilih tanggal libur"
                      className="w-full"
                    />
                    <input
                      placeholder="Nama hari libur (mis. Libur Nasional)"
                      value={newHoliday.name}
                      onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })}
                      className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#1C1917]"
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
                      className="w-full rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      + Tambah Hari Libur
                    </button>
                  </div>
                </div>
              </div>
                )}
              </motion.div>
            )}

            {/* LOKASI & RADIUS GPS */}
            {tab === 'locations' && (
              <motion.div
                key="locations"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-4 rounded-3xl border border-[#E2E8F0] bg-white p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[#2563EB]" />
                    <h2 className="text-sm font-bold text-[#0F172A]">
                      Tempat &amp; Radius Absensi GPS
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
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Lokasi
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {locations.map((loc) => (
                    <div
                      key={loc.id}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-[#F8FAFC] px-4 py-3.5 text-xs ring-1 ring-[#E2E8F0]"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#1C1917]">{loc.name}</div>
                        <div className="font-mono-num mt-0.5 text-[11px] text-[#78716C]">
                          {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)} • Radius{' '}
                          <b className="text-[#2563EB]">{loc.radius_meters}m</b>
                        </div>
                        {loc.address && (
                          <div className="mt-0.5 truncate text-[11px] text-slate-500">
                            {loc.address}
                          </div>
                        )}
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
                          className="rounded-xl border border-[#E2E8F0] bg-white p-2 text-[#57534E] hover:bg-slate-50"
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
                            className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-rose-600 hover:bg-rose-100"
                            title="Hapus Lokasi"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* PERANGKAT TERMINAL TERPERCAYA */}
            {tab === 'terminals' && hasPerm('shifts_locations') && (
              <motion.div
                key="terminals"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <TerminalsTab locations={locations} onToast={showToast} />
              </motion.div>
            )}

            {/* PENGATURAN UMUM, SUARA, & SUPER ADMIN */}
            {tab === 'settings' && (
              <motion.div
                key="settings"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="grid grid-cols-1 gap-6 lg:grid-cols-12"
              >
                <form
                  onSubmit={handleSaveSettings}
                  className="space-y-4 rounded-3xl border border-[#E2E8F0] bg-white p-6 lg:col-span-6"
                >
                  <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3">
                    <Settings className="h-4 w-4 text-[#2563EB]" />
                    <h2 className="text-sm font-bold text-[#0F172A]">
                      Kebijakan Absensi &amp; Identitas Kantor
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
                        className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs text-[#1C1917]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#57534E]">Lokasi Terminal</label>
                      <input
                        value={settingsDraft.office_name ?? settings?.office_name ?? ''}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, office_name: e.target.value }))
                        }
                        className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs text-[#1C1917]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
                        <div>
                          <div className="text-xs font-bold text-[#0F172A]">
                            Kunci Jam Pulang & Durasi Kerja Shift
                          </div>
                          <div className="text-[11px] text-[#78716C]">
                            Scan pulang terkunci sampai durasi & jam pulang shift karyawan tercapai.
                          </div>
                        </div>
                        <CustomCheckbox
                          checked={(settingsDraft.lock_checkout_to_shift ?? settings?.lock_checkout_to_shift ?? 'true') !== 'false'}
                          onChange={(next) =>
                            setSettingsDraft((s) => ({
                              ...s,
                              lock_checkout_to_shift: next ? 'true' : 'false',
                            }))
                          }
                        />
                      </div>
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
                        className="font-mono-num mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-xs text-[#1C1917]"
                      />
                    </div>
                    <div className="rounded-2xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-[11px] text-blue-800 sm:col-span-2">
                      Hari kerja dan durasi jam mengikuti aturan <b>Jadwal Shift</b> masing-masing karyawan. Batas lupa absen pulang terkunci otomatis setelah <b>20 jam</b>.
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    Simpan Pengaturan
                  </button>
                </form>

                <div className="space-y-4 rounded-3xl border border-[#E2E8F0] bg-white p-6 lg:col-span-6">
                  {/* Keamanan Kiosk & Verifikasi Wajah Mobile */}
                  <div className="rounded-3xl border border-[#E2E8F0] bg-white p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                          <KeyRound className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-[#0F172A]">Kunci Kiosk &amp; Vermuk Mobile</h3>
                          <p className="text-[11px] text-[#78716C]">Aktivasi perangkat Terminal Kiosk.</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-bold text-slate-800">
                          {kioskKeyVal || 'Memuat...'}
                        </code>
                        {kioskKeyVal && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(kioskKeyVal);
                              showToast('Kunci Kiosk disalin ke clipboard');
                            }}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Salin
                          </button>
                        )}
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch('/api/kiosk/rotate-key', { method: 'POST' });
                              const d = await res.json();
                              if (res.ok && d.kioskKey) {
                                setKioskKeyVal(d.kioskKey);
                                setKioskKey(d.kioskKey);
                                showToast('Kunci Kiosk berhasil dirotasi!');
                              }
                            }}
                            className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                          >
                            Rotasi Kunci
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
                      <div>
                        <p className="text-xs font-bold text-slate-800">Wajib Daftar Wajah (Absen Mobile)</p>
                        <p className="text-[11px] text-slate-500">Blokir absen mobile jika wajah belum terdaftar.</p>
                      </div>
                      <CustomCheckbox
                        checked={(settingsDraft.require_mobile_face_enrollment ?? settings?.require_mobile_face_enrollment ?? 'false') === 'true'}
                        onChange={async (next) => {
                          const val = next ? 'true' : 'false';
                          setSettingsDraft((s) => ({ ...s, require_mobile_face_enrollment: val }));
                          await fetch('/api/settings', {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ require_mobile_face_enrollment: val }),
                          });
                          showToast(next ? 'Wajib enroll wajah untuk absen mobile diaktifkan' : 'Mode fleksibel bagi yang belum enroll wajah');
                          void refreshSettings();
                        }}
                      />
                    </div>

                    {settings?.last_update_error && (
                      <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                        <b>Catatan Proteksi Auto-Update (Rollback Terakhir):</b> {settings.last_update_error}
                      </div>
                    )}
                  </div>

                  <VoiceSettingsCard onToast={showToast} />

                  {/* Khusus Super Admin: Backup Database & Pembaruan Sistem */}
                  {isSuperAdmin && (
                    <>
                      <div className="border-t border-[#E2E8F0] pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Database className="h-4 w-4 text-[#2563EB]" />
                            <div>
                              <h3 className="text-xs font-bold text-[#0F172A]">
                                Backup Database SQLite
                              </h3>
                              <p className="text-[10px] text-[#78716C]">
                                Unduh salinan lengkap data absensi &amp; biometrik wajah (.db)
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDownloadBackup()}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1E293B]"
                          >
                            <Download className="h-3.5 w-3.5 text-[#3B82F6]" />
                            Backup Database (.db)
                          </button>
                        </div>
                      </div>

                      <div className="border-t border-[#E2E8F0] pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <GitBranch className="h-4 w-4 text-[#2563EB]" />
                            <div>
                              <h3 className="text-xs font-bold text-[#0F172A]">
                                Pembaruan Sistem &amp; Auto-Sync GitHub
                              </h3>
                              <p className="text-[10px] text-[#78716C]">
                                Tarik commit, rebuild, &amp; restart otomatis Docker saat ada perubahan
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="inline-flex items-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-bold text-[#0F172A]">
                              <CustomCheckbox
                                size="sm"
                                checked={(settingsDraft.auto_update_enabled ?? settings?.auto_update_enabled ?? 'true') === 'true'}
                                onChange={async (next) => {
                                  const val = next ? 'true' : 'false';
                                  setSettingsDraft((s) => ({ ...s, auto_update_enabled: val }));
                                  await fetch('/api/settings', {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ auto_update_enabled: val }),
                                  });
                                  showToast(
                                    next
                                      ? 'Auto-update otomatis GitHub (tiap 2 mnt) aktif'
                                      : 'Auto-update otomatis dimatikan'
                                  );
                                  void refreshSettings();
                                }}
                                label="Auto-Sync (2m)"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={checkingUpdate || runningUpdate}
                              onClick={() => void fetchSystemUpdateStatus(true)}
                              className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-bold text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-60"
                            >
                              <RefreshCw className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
                              Cek Update
                            </button>
                            <button
                              type="button"
                              disabled={runningUpdate}
                              onClick={() => void handleRunSystemUpdate()}
                              className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                            >
                              {runningUpdate ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CloudDownload className="h-3.5 w-3.5" />
                              )}
                              {runningUpdate ? 'Mengupdate...' : 'Update Sistem'}
                            </button>
                          </div>
                        </div>

                        {updateStatus && (
                          <div className="mt-2.5 rounded-2xl bg-[#F8FAFC] p-3 text-[11px] ring-1 ring-[#E2E8F0]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[#1C1917]">
                                Versi Saat Ini:{' '}
                                <code className="font-mono-num rounded bg-white px-1.5 py-0.5 font-bold text-[#2563EB] ring-1 ring-[#E2E8F0]">
                                  {updateStatus.branch || 'main'} @ {updateStatus.commit || '-'}
                                </code>
                              </span>
                              {updateStatus.updatesAvailableCount ? (
                                <span className="rounded-full bg-[#2563EB] px-2 py-0.5 text-[10px] font-bold text-white">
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
                              <div className="mt-2 space-y-1 border-t border-[#E2E8F0] pt-2">
                                {updateStatus.pendingCommits.map((c) => (
                                  <div key={c.hash} className="font-mono-num text-[10px] text-[#0F172A]">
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

            {/* MASTER DEPARTEMEN */}
            {tab === 'departments' && hasPerm('employees') && (
              <motion.div
                key="departments"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <DepartmentsTab
                  departments={departmentsList}
                  employees={employees}
                  onRefresh={() => {
                    void refreshDepts();
                    void refreshEmps();
                  }}
                  onToast={showToast}
                />
              </motion.div>
            )}

            {/* PENGGAJIAN & SLIP GAJI */}
            {tab === 'payroll' && hasPerm('payroll') && (
              <motion.div
                key="payroll"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <PayrollTab onToast={showToast} />
              </motion.div>
            )}

            {/* HAK AKSES & BATASAN PORTAL (DIREKTUR & SUPER USER) */}
            {tab === 'portal_access' && canGrantPortal && (
              <motion.div
                key="portal_access"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <PortalAccessTab onToast={showToast} />
              </motion.div>
            )}

            {/* TUKAR SHIFT */}
            {tab === 'shift_swaps' && hasPerm('requests') && (
              <motion.div
                key="shift_swaps"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <ShiftSwapsTab onToast={showToast} />
              </motion.div>
            )}

            {/* KHUSUS SUPER ADMIN: AUDIT LOG SISTEM */}
            {tab === 'audit_logs' && isSuperAdmin && (
              <motion.div
                key="audit_logs"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <AuditLogTab />
              </motion.div>
            )}

            {/* KHUSUS SUPER ADMIN: HAPUS & ATUR DATA ABSEN (TESTING) */}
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md rounded-3xl border border-[#E2E8F0] bg-white p-6 shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#0F172A]">Koreksi Data Kehadiran</h3>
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
                      className="font-mono-num mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#57534E]">Jam Pulang</label>
                    <input
                      value={editingAtt.clock_out || ''}
                      onChange={(e) => setEditingAtt({ ...editingAtt, clock_out: e.target.value })}
                      className="font-mono-num mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-slate-600">Status</label>
                    <CustomSelect
                      value={editingAtt.status}
                      onChange={(val) =>
                        setEditingAtt({
                          ...editingAtt,
                          status: val as AttendanceRecord['status'],
                        })
                      }
                      className="mt-1 w-full"
                      options={[
                        { value: 'Hadir', label: 'Hadir' },
                        { value: 'Terlambat', label: 'Terlambat' },
                        { value: 'Izin', label: 'Izin' },
                        { value: 'Cuti', label: 'Cuti' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-600">Mode Kerja</label>
                    <CustomSelect
                      value={editingAtt.work_mode}
                      onChange={(val) =>
                        setEditingAtt({
                          ...editingAtt,
                          work_mode: val as AttendanceRecord['work_mode'],
                        })
                      }
                      className="mt-1 w-full"
                      options={[
                        { value: 'WFO', label: 'WFO' },
                        { value: 'WFH', label: 'WFH' },
                        { value: 'DINAS', label: 'DINAS' },
                      ]}
                    />
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-[#57534E]">Catatan HR</label>
                  <input
                    value={editingAtt.notes || ''}
                    onChange={(e) => setEditingAtt({ ...editingAtt, notes: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                  />
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <button
                  onClick={() => setEditingAtt(null)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 text-xs font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  onClick={() => void handleSaveAttendance()}
                  className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white"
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleManualEntry}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#0F172A]">Input Kehadiran Manual</h3>
              <EmployeeSelect
                employees={employees}
                value={manualForm.employee_id}
                onChange={(id) => setManualForm({ ...manualForm, employee_id: id })}
              />
              <div className="grid grid-cols-2 gap-3">
                <CustomDatePicker
                  value={manualForm.date}
                  onChange={(val) => setManualForm({ ...manualForm, date: val })}
                  className="w-full"
                />
                <CustomSelect
                  value={manualForm.status}
                  onChange={(val) => setManualForm({ ...manualForm, status: val })}
                  className="w-full"
                  options={[
                    { value: 'Hadir', label: 'Hadir' },
                    { value: 'Terlambat', label: 'Terlambat' },
                    { value: 'Izin', label: 'Izin' },
                    { value: 'Cuti', label: 'Cuti' },
                  ]}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={manualForm.clock_in}
                  onChange={(e) => setManualForm({ ...manualForm, clock_in: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
                <input
                  value={manualForm.clock_out}
                  onChange={(e) => setManualForm({ ...manualForm, clock_out: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F172A] px-4 py-2 font-semibold text-white"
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleCreateEmployee}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#0F172A]">Tambah Karyawan Baru</h3>
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="NIK (mis. PKG-009)"
                  value={newEmp.nik}
                  onChange={(e) => setNewEmp({ ...newEmp, nik: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
                <input
                  required
                  placeholder="PIN (4 digit)"
                  value={newEmp.pin}
                  onChange={(e) => setNewEmp({ ...newEmp, pin: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <input
                required
                placeholder="Nama Lengkap"
                value={newEmp.name}
                onChange={(e) => setNewEmp({ ...newEmp, name: e.target.value })}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
              />
              <input
                type="email"
                placeholder="Email Perusahaan (opsional)"
                value={newEmp.email}
                onChange={(e) => setNewEmp({ ...newEmp, email: e.target.value })}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Departemen</label>
                  <CustomSelect
                    value={newEmp.department_id || (departmentsList.find((d) => d.name === newEmp.department)?.id ? String(departmentsList.find((d) => d.name === newEmp.department)!.id) : '')}
                    onChange={(val) => {
                      const d = departmentsList.find((x) => String(x.id) === val);
                      setNewEmp({
                        ...newEmp,
                        department_id: val,
                        department: d?.name || newEmp.department,
                        supervisor_id: d?.head_employee_id ? String(d.head_employee_id) : newEmp.supervisor_id,
                      });
                    }}
                    className="mt-1 w-full"
                    options={departmentsList.map((d) => ({ value: String(d.id), label: d.name }))}
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <input
                    required
                    placeholder="Jabatan (mis. Staff Keuangan)"
                    value={newEmp.role}
                    onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value })}
                    className="rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Level Jabatan</label>
                  <CustomSelect
                    value={newEmp.job_level}
                    onChange={(val) => setNewEmp({ ...newEmp, job_level: val as JobLevel })}
                    className="mt-1 w-full"
                    options={
                      canGrantPortal
                        ? [
                          { value: 'KARYAWAN', label: 'Karyawan' },
                          { value: 'STAFF', label: 'Staff' },
                          { value: 'PIMPINAN_DEPT', label: 'Pimpinan Dept / Atasan' },
                          { value: 'DIREKTUR_OPS', label: 'Direktur Operasional' },
                          { value: 'DIREKTUR_UTAMA', label: 'Direktur Utama' },
                        ]
                        : [
                          { value: 'KARYAWAN', label: 'Karyawan' },
                          { value: 'STAFF', label: 'Staff' },
                          { value: 'PIMPINAN_DEPT', label: 'Pimpinan Dept / Atasan' },
                        ]
                    }
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Atasan Langsung</label>
                  <CustomSelect
                    value={newEmp.supervisor_id}
                    onChange={(val) => setNewEmp({ ...newEmp, supervisor_id: val })}
                    className="mt-1 w-full"
                    options={[
                      { value: '', label: '— Tidak Ada / Top Level —' },
                      ...employees.map((sup) => ({
                        value: String(sup.id),
                        label: `${sup.name} (${JOB_LEVEL_LABEL[sup.job_level || 'KARYAWAN']})`,
                      })),
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewEmp({ ...newEmp, gender: 'L' })}
                  className={`rounded-xl border py-2 text-xs font-bold ${newEmp.gender === 'L'
                    ? 'border-[#0F172A] bg-[#0F172A] text-white'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#57534E]'
                    }`}
                >
                  Laki-laki (Mas • Jempol)
                </button>
                <button
                  type="button"
                  onClick={() => setNewEmp({ ...newEmp, gender: 'P' })}
                  className={`rounded-xl border py-2 text-xs font-bold ${newEmp.gender === 'P'
                    ? 'border-[#0F172A] bg-[#0F172A] text-white'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#57534E]'
                    }`}
                >
                  Perempuan (Mbak • 2 Jari)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Metode Absen</label>
                  <CustomSelect
                    value={newEmp.attendance_mode}
                    onChange={(val) =>
                      setNewEmp({ ...newEmp, attendance_mode: val as AttendanceMode })
                    }
                    className="mt-1 w-full"
                    options={[
                      { value: 'TERMINAL_FACE', label: 'Terminal Wajah' },
                      { value: 'MOBILE_GPS', label: 'GPS & Foto (HP)' },
                      { value: 'BOTH', label: 'Terminal + GPS HP' },
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Tempat / Lokasi</label>
                  <CustomSelect
                    value={String(newEmp.location_id)}
                    onChange={(val) => setNewEmp({ ...newEmp, location_id: Number(val) })}
                    className="mt-1 w-full"
                    options={locations.map((l) => ({
                      value: String(l.id),
                      label: `${l.name} (${l.radius_meters}m)`,
                    }))}
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-500">Jenis Penggajian</label>
                <CustomSelect
                  value={newEmp.payroll_type === 'HARIAN' ? 'HARIAN' : 'BULANAN'}
                  onChange={(val) => setNewEmp({ ...newEmp, payroll_type: val as PayrollType })}
                  className="mt-1 w-full"
                  options={[
                    { value: 'BULANAN', label: 'Bulanan' },
                    { value: 'HARIAN', label: 'Harian' },
                  ]}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddEmp(false)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F172A] px-4 py-2 font-semibold text-white"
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleUpdateEmployee}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#0F172A]">Edit Karyawan</h3>
              <p className="font-mono-num text-[#78716C]">{editingEmp.nik}</p>
              <input
                required
                value={editingEmp.name}
                onChange={(e) => setEditingEmp({ ...editingEmp, name: e.target.value })}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
              />
              <input
                type="email"
                placeholder="Email Perusahaan (opsional)"
                value={editingEmp.email || ''}
                onChange={(e) => setEditingEmp({ ...editingEmp, email: e.target.value })}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Departemen</label>
                  <CustomSelect
                    value={
                      editingEmp.department_id
                        ? String(editingEmp.department_id)
                        : departmentsList.find((d) => d.name === editingEmp.department)?.id
                          ? String(departmentsList.find((d) => d.name === editingEmp.department)!.id)
                          : ''
                    }
                    onChange={(val) => {
                      const d = departmentsList.find((x) => String(x.id) === val);
                      setEditingEmp({
                        ...editingEmp,
                        department_id: val ? Number(val) : null,
                        department: d?.name || editingEmp.department,
                      });
                    }}
                    className="mt-1 w-full"
                    options={departmentsList.map((d) => ({ value: String(d.id), label: d.name }))}
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <input
                    required
                    value={editingEmp.role}
                    onChange={(e) => setEditingEmp({ ...editingEmp, role: e.target.value })}
                    className="rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Level Jabatan</label>
                  <CustomSelect
                    value={editingEmp.job_level || 'KARYAWAN'}
                    disabled={!canGrantPortal && (editingEmp.job_level === 'DIREKTUR_UTAMA' || editingEmp.job_level === 'DIREKTUR_OPS')}
                    onChange={(val) => setEditingEmp({ ...editingEmp, job_level: val as JobLevel })}
                    className="mt-1 w-full"
                    options={
                      canGrantPortal
                        ? [
                          { value: 'KARYAWAN', label: 'Karyawan' },
                          { value: 'STAFF', label: 'Staff' },
                          { value: 'PIMPINAN_DEPT', label: 'Pimpinan Dept / Atasan' },
                          { value: 'DIREKTUR_OPS', label: 'Direktur Operasional' },
                          { value: 'DIREKTUR_UTAMA', label: 'Direktur Utama' },
                        ]
                        : [
                          { value: 'KARYAWAN', label: 'Karyawan' },
                          { value: 'STAFF', label: 'Staff' },
                          { value: 'PIMPINAN_DEPT', label: 'Pimpinan Dept / Atasan' },
                        ]
                    }
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Atasan Langsung</label>
                  <CustomSelect
                    value={editingEmp.supervisor_id ? String(editingEmp.supervisor_id) : ''}
                    onChange={(val) =>
                      setEditingEmp({ ...editingEmp, supervisor_id: val ? Number(val) : null })
                    }
                    className="mt-1 w-full"
                    options={[
                      { value: '', label: '— Tidak Ada / Top Level —' },
                      ...employees
                        .filter((sup) => sup.id !== editingEmp.id)
                        .map((sup) => ({
                          value: String(sup.id),
                          label: `${sup.name} (${JOB_LEVEL_LABEL[sup.job_level || 'KARYAWAN']})`,
                        })),
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <CustomSelect
                  value={String(editingEmp.shift_id)}
                  onChange={(val) =>
                    setEditingEmp({ ...editingEmp, shift_id: Number(val) })
                  }
                  className="w-full"
                  options={shifts.map((s) => ({
                    value: String(s.id),
                    label: s.is_flexible
                      ? `${s.name} (Fleksibel ${formatShiftDur(s.required_work_minutes)})`
                      : `${s.name} (${s.start_time}–${s.end_time})`,
                  }))}
                />
                <input
                  type="number"
                  value={editingEmp.leave_quota ?? 12}
                  onChange={(e) =>
                    setEditingEmp({ ...editingEmp, leave_quota: Number(e.target.value) })
                  }
                  placeholder="Kuota Cuti"
                  className="font-mono-num rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEmp({ ...editingEmp, gender: 'L' })}
                  className={`rounded-xl border py-2 text-xs font-bold ${(editingEmp.gender || 'L') === 'L'
                    ? 'border-[#0F172A] bg-[#0F172A] text-white'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#57534E]'
                    }`}
                >
                  Laki-laki (Mas • Jempol)
                </button>
                <button
                  type="button"
                  onClick={() => setEditingEmp({ ...editingEmp, gender: 'P' })}
                  className={`rounded-xl border py-2 text-xs font-bold ${editingEmp.gender === 'P'
                    ? 'border-[#0F172A] bg-[#0F172A] text-white'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#57534E]'
                    }`}
                >
                  Perempuan (Mbak • 2 Jari)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Metode Absen</label>
                  <CustomSelect
                    value={editingEmp.attendance_mode || 'TERMINAL_FACE'}
                    onChange={(val) =>
                      setEditingEmp({
                        ...editingEmp,
                        attendance_mode: val as AttendanceMode,
                      })
                    }
                    className="mt-1 w-full"
                    options={[
                      { value: 'TERMINAL_FACE', label: 'Terminal Wajah' },
                      { value: 'MOBILE_GPS', label: 'GPS & Foto (HP)' },
                      { value: 'BOTH', label: 'Terminal + GPS HP' },
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Tempat / Lokasi</label>
                  <CustomSelect
                    value={String(editingEmp.location_id ?? 1)}
                    onChange={(val) =>
                      setEditingEmp({ ...editingEmp, location_id: Number(val) })
                    }
                    className="mt-1 w-full"
                    options={locations.map((l) => ({
                      value: String(l.id),
                      label: `${l.name} (${l.radius_meters}m)`,
                    }))}
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-semibold text-slate-500">Jenis Penggajian</label>
                <CustomSelect
                  value={editingEmp.payroll_type === 'HARIAN' ? 'HARIAN' : 'BULANAN'}
                  onChange={(val) =>
                    setEditingEmp({ ...editingEmp, payroll_type: val as PayrollType })
                  }
                  className="mt-1 w-full"
                  options={[
                    { value: 'BULANAN', label: 'Bulanan' },
                    { value: 'HARIAN', label: 'Harian' },
                  ]}
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-[#57534E]">Reset PIN (opsional)</label>
                <input
                  value={editingEmp.pin || ''}
                  onChange={(e) => setEditingEmp({ ...editingEmp, pin: e.target.value })}
                  placeholder="Biarkan atau ubah PIN (4-12 digit)"
                  className="font-mono-num mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingEmp(null)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F172A] px-4 py-2 font-semibold text-white"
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-sm space-y-3 rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#0F172A]">Hapus Karyawan?</h3>
              <p className="leading-relaxed text-[#57534E]">
                Anda akan menghapus <b className="text-[#1C1917]">{deletingEmp.name}</b> ({deletingEmp.nik}).
                Seluruh data absensi, lemburan, cuti/izin, serta wajah terdaftar miliknya juga akan dihapus permanen.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deletingBusy}
                  onClick={() => setDeletingEmp(null)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleUpdateShift}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#0F172A]">Edit Mode & Jadwal Kerja</h3>
              <input
                required
                placeholder="Nama Shift / Mode"
                value={editingShift.name}
                onChange={(e) => setEditingShift({ ...editingShift, name: e.target.value })}
                className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Kategori (cth: Operasional, Security)"
                  value={editingShift.category || 'Umum'}
                  onChange={(e) => setEditingShift({ ...editingShift, category: e.target.value })}
                  className="rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
                <input
                  placeholder="Kode (cth: 1, OPS)"
                  value={editingShift.short_code || editingShift.code}
                  onChange={(e) => setEditingShift({ ...editingShift, short_code: e.target.value.toUpperCase() })}
                  className="font-mono-num rounded-xl border border-[#E2E8F0] px-3 py-2 uppercase text-[#1C1917]"
                />
              </div>
              {(() => {
                const tabs: ShiftTab[] =
                  editingShift.shift_tabs && editingShift.shift_tabs.length > 0
                    ? editingShift.shift_tabs
                    : [{ slot: 1, label: 'Shift 1', rules: editingShift.rules || [], holiday_work: editingShift.holiday_work }];
                const curTab = tabs.find((t) => t.slot === activeShiftSlot) || tabs[0];
                const updateTabs = (nextTabs: ShiftTab[]) => {
                  const first = nextTabs[0];
                  setEditingShift({
                    ...editingShift,
                    shift_tabs: nextTabs,
                    rules: first?.rules || editingShift.rules,
                    holiday_work: first?.holiday_work ?? editingShift.holiday_work,
                  });
                };
                return (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-1">
                      {tabs.map((t) => {
                        const isAct = t.slot === curTab.slot;
                        return (
                          <div key={t.slot} className="inline-flex items-center">
                            <button
                              type="button"
                              onClick={() => setActiveShiftSlot(t.slot)}
                              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                                isAct ? 'bg-[#0F172A] text-white shadow-xs' : 'text-slate-600 hover:bg-white'
                              }`}
                            >
                              {t.label}
                            </button>
                            {tabs.length > 1 && t.slot > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const rem = tabs.filter((x) => x.slot !== t.slot);
                                  updateTabs(rem);
                                  setActiveShiftSlot(rem[0].slot);
                                }}
                                className="-ml-1 rounded-full p-0.5 text-slate-400 hover:text-rose-600"
                                title="Hapus Shift"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          const nextSlot = Math.max(...tabs.map((x) => x.slot)) + 1;
                          const nextTabs: ShiftTab[] = [
                            ...tabs,
                            {
                              slot: nextSlot,
                              label: `Shift ${nextSlot}`,
                              holiday_work: false,
                              rules: [
                                { days: [1, 2, 3, 4, 5], is_flexible: false, start_time: '15:00', end_time: '23:00', grace_minutes: 15, duration_minutes: 480 },
                              ],
                            },
                          ];
                          updateTabs(nextTabs);
                          setActiveShiftSlot(nextSlot);
                        }}
                        className="ml-auto inline-flex items-center gap-1 rounded-xl bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                      >
                        <Plus className="h-3 w-3" /> Shift
                      </button>
                    </div>
                    {renderShiftConfigControls(
                      { ...editingShift, rules: curTab.rules, holiday_work: curTab.holiday_work },
                      (next) => {
                        const nextTabs = tabs.map((t) =>
                          t.slot === curTab.slot
                            ? { ...t, rules: next.rules || t.rules, holiday_work: next.holiday_work }
                            : t
                        );
                        updateTabs(nextTabs);
                      }
                    )}
                  </div>
                );
              })()}
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingShift(null)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F172A] px-4 py-2 font-semibold text-white"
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleCreateShift}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-[#0F172A]">Tambah Mode / Jadwal Kerja</h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  placeholder="Nama Shift"
                  value={newShift.name}
                  onChange={(e) => setNewShift({ ...newShift, name: e.target.value })}
                  className="col-span-2 rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
                <input
                  required
                  placeholder="Kode (SHIFT)"
                  value={newShift.code}
                  onChange={(e) => setNewShift({ ...newShift, code: e.target.value })}
                  className="font-mono-num rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Kategori (cth: Operasional, Security)"
                  value={newShift.category}
                  onChange={(e) => setNewShift({ ...newShift, category: e.target.value })}
                  className="rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
                <input
                  placeholder="Kode (cth: 1, OPS)"
                  value={newShift.short_code}
                  onChange={(e) => setNewShift({ ...newShift, short_code: e.target.value.toUpperCase() })}
                  className="font-mono-num rounded-xl border border-[#E2E8F0] px-3 py-2 uppercase text-[#1C1917]"
                />
              </div>
              {(() => {
                const tabs = newShift.shift_tabs.length > 0 ? newShift.shift_tabs : [{ slot: 1, label: 'Shift 1', rules: newShift.rules, holiday_work: newShift.holiday_work }];
                const curTab = tabs.find((t) => t.slot === activeShiftSlot) || tabs[0];
                const updateTabs = (nextTabs: ShiftTab[]) => {
                  const first = nextTabs[0];
                  setNewShift({
                    ...newShift,
                    shift_tabs: nextTabs,
                    rules: first?.rules || newShift.rules,
                    holiday_work: Boolean(first?.holiday_work),
                  });
                };
                return (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-1">
                      {tabs.map((t) => {
                        const isAct = t.slot === curTab.slot;
                        return (
                          <div key={t.slot} className="inline-flex items-center">
                            <button
                              type="button"
                              onClick={() => setActiveShiftSlot(t.slot)}
                              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                                isAct ? 'bg-[#0F172A] text-white shadow-xs' : 'text-slate-600 hover:bg-white'
                              }`}
                            >
                              {t.label}
                            </button>
                            {tabs.length > 1 && t.slot > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const rem = tabs.filter((x) => x.slot !== t.slot);
                                  updateTabs(rem);
                                  setActiveShiftSlot(rem[0].slot);
                                }}
                                className="-ml-1 rounded-full p-0.5 text-slate-400 hover:text-rose-600"
                                title="Hapus Shift"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          const nextSlot = Math.max(...tabs.map((x) => x.slot)) + 1;
                          const nextTabs: ShiftTab[] = [
                            ...tabs,
                            {
                              slot: nextSlot,
                              label: `Shift ${nextSlot}`,
                              holiday_work: false,
                              rules: [
                                { days: [1, 2, 3, 4, 5], is_flexible: false, start_time: '15:00', end_time: '23:00', grace_minutes: 15, duration_minutes: 480 },
                              ],
                            },
                          ];
                          updateTabs(nextTabs);
                          setActiveShiftSlot(nextSlot);
                        }}
                        className="ml-auto inline-flex items-center gap-1 rounded-xl bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                      >
                        <Plus className="h-3 w-3" /> Shift
                      </button>
                    </div>
                    {renderShiftConfigControls(
                      { ...newShift, rules: curTab.rules, holiday_work: Boolean(curTab.holiday_work) },
                      (next) => {
                        const nextTabs = tabs.map((t) =>
                          t.slot === curTab.slot
                            ? { ...t, rules: next.rules || t.rules, holiday_work: Boolean(next.holiday_work) }
                            : t
                        );
                        updateTabs(nextTabs);
                      }
                    )}
                  </div>
                );
              })()}
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddShift(false)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F172A] px-4 py-2 font-semibold text-white"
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/50 p-4 backdrop-blur-xs"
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
              className="max-h-[92vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A]">
                    {locForm.id ? 'Edit Lokasi GPS' : 'Tambah Lokasi GPS Baru'}
                  </h3>
                  <p className="text-[11px] text-[#78716C]">
                    Klik peta atau gunakan tombol Lokasi Saya untuk menaruh titik pin
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLocModal(false)}
                  className="rounded-xl p-1.5 text-[#78716C] hover:bg-[#F8FAFC]"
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

              <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-bold text-[#57534E]">
                  <span>Paste Link Google Maps / Koordinat (opsional):</span>
                  <button
                    type="button"
                    onClick={handleCaptureBrowserGps}
                    className="text-[#2563EB] hover:underline"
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
                    className="font-mono-num min-w-0 flex-1 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] text-[#1C1917] outline-none"
                  />
                  <button
                    type="button"
                    disabled={mapsResolving}
                    onClick={() => void handleResolveMaps()}
                    className="shrink-0 rounded-xl bg-[#2563EB] px-3 py-1.5 text-[11px] font-bold text-white"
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
                    className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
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
                    className="w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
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
                    className="font-mono-num w-full rounded-xl border border-[#E2E8F0] px-2.5 py-2 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-[#78716C]">Longitude</label>
                  <input
                    required
                    value={locForm.lng}
                    onChange={(e) => setLocForm({ ...locForm, lng: e.target.value })}
                    className="font-mono-num w-full rounded-xl border border-[#E2E8F0] px-2.5 py-2 text-[#1C1917]"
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
                    className="font-mono-num w-full rounded-xl border border-[#E2E8F0] px-2.5 py-2 text-[#1C1917]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLocModal(false)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0F172A] px-4 py-2 font-semibold text-white"
                >
                  {locForm.id ? 'Simpan Perubahan' : 'Simpan Lokasi'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Konfirmasi Jam Pulang (Belum Absen Pulang / Terkunci >20 Jam) */}
      <AnimatePresence>
        {resolvingUnclosed && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleResolveUnclosed}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#0F172A]">Konfirmasi Jam Pulang</h3>
                <button
                  type="button"
                  onClick={() => setResolvingUnclosed(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="rounded-2xl bg-slate-50 p-3 text-[#57534E] ring-1 ring-slate-200/70">
                <div className="font-bold text-[#0F172A]">
                  {resolvingUnclosed.name} ({resolvingUnclosed.nik})
                </div>
                <div className="font-mono-num mt-0.5 text-[11px]">
                  Masuk: {formatIndonesianDate(resolvingUnclosed.date)} pukul {resolvingUnclosed.clock_in}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-[#57534E]">Jam Pulang Aktual</label>
                  <input
                    type="time"
                    required
                    value={resolveForm.clock_out}
                    onChange={(e) => setResolveForm({ ...resolveForm, clock_out: e.target.value })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#57534E]">Status Hari Itu</label>
                  <CustomSelect
                    value={resolveForm.status}
                    onChange={(val) =>
                      setResolveForm({ ...resolveForm, status: val as 'Hadir' | 'Terlambat' })
                    }
                    className="mt-1 w-full"
                    options={[
                      { value: 'Hadir', label: 'Hadir' },
                      { value: 'Terlambat', label: 'Terlambat' },
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#57534E]">Alasan / Catatan Konfirmasi</label>
                <textarea
                  rows={2}
                  placeholder="Contoh: Lupa scan pulang, dikonfirmasi pulang jam 17:30..."
                  value={resolveForm.notes}
                  onChange={(e) => setResolveForm({ ...resolveForm, notes: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResolvingUnclosed(null)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={resolveBusy}
                  className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {resolveBusy ? 'Menyimpan...' : 'Konfirmasi & Buka Kunci'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Input Lembur Karyawan (HR / Atasan) */}
      <AnimatePresence>
        {showOtModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleCreateOvertime}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-[#E2E8F0] bg-white p-6 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#0F172A]">Input Data Lembur</h3>
                <button
                  type="button"
                  onClick={() => setShowOtModal(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#57534E]">Pilih Karyawan</label>
                <CustomSelect
                  value={otForm.employee_id}
                  onChange={(val) => setOtForm({ ...otForm, employee_id: val })}
                  className="mt-1 w-full"
                  placeholder="Pilih karyawan..."
                  options={employees
                    .filter((e) => e.is_overtime_eligible !== false)
                    .map((e) => ({
                      value: String(e.id),
                      label: `${e.name} (${e.nik} • ${e.department})`,
                    }))}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-[#57534E]">Tanggal</label>
                  <CustomDatePicker
                    value={otForm.date}
                    onChange={(val) => setOtForm({ ...otForm, date: val })}
                    className="mt-1 w-full"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#57534E]">Mulai</label>
                  <input
                    type="time"
                    required
                    value={otForm.start_time}
                    onChange={(e) => setOtForm({ ...otForm, start_time: e.target.value })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-[#E2E8F0] px-2.5 py-2 text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#57534E]">Selesai</label>
                  <input
                    type="time"
                    required
                    value={otForm.end_time}
                    onChange={(e) => setOtForm({ ...otForm, end_time: e.target.value })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-[#E2E8F0] px-2.5 py-2 text-[#1C1917]"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#57534E]">Status Persetujuan</label>
                <CustomSelect
                  value={otForm.status}
                  onChange={(val) => setOtForm({ ...otForm, status: val as 'approved' | 'pending' })}
                  className="mt-1 w-full"
                  options={[
                    { value: 'approved', label: 'Langsung Disetujui (Terhitung Rekap)' },
                    { value: 'pending', label: 'Menunggu Persetujuan HR' },
                  ]}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#57534E]">Tugas / Pekerjaan Lembur</label>
                <textarea
                  required
                  rows={3}
                  placeholder="Contoh: Penyelesaian closing laporan bulanan atas instruksi atasan..."
                  value={otForm.task_description}
                  onChange={(e) => setOtForm({ ...otForm, task_description: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-[#1C1917]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOtModal(false)}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 font-semibold text-[#57534E]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={otBusy}
                  className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {otBusy ? 'Menyimpan...' : 'Simpan Data Lembur'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal Switch User (Dual-Role Portal) */}
      <AnimatePresence>
        {showSwitchRoleModal && hasDualRoles && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowSwitchRoleModal(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.94, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm space-y-3.5 rounded-3xl border border-[#E2E8F0] bg-white p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-[#0F172A]">Switch User</h3>
                  <p className="text-xs text-[#64748B]">Pilih role Portal:</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSwitchRoleModal(false)}
                  className="rounded-xl p-1.5 text-[#78716C] hover:bg-[#F8FAFC]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onSwitchPortalRole('SUPER_USER');
                  setShowSwitchRoleModal(false);
                  showToast('Beralih ke role Super User (Akses Penuh)');
                }}
                className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition ${isSuperAdmin
                  ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-200'
                  : 'border-slate-200 bg-slate-50/70 hover:border-amber-300 hover:bg-amber-50/60'
                  }`}
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                    <span>Super User</span>
                    {isSuperAdmin && (
                      <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        Aktif
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">Akses penuh sistem</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSwitchPortalRole('EMPLOYEE');
                  setTab('overview');
                  setShowSwitchRoleModal(false);
                  showToast('Beralih ke role Karyawan (Sesuai Hak Akses Portal)');
                }}
                className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition ${!isSuperAdmin
                  ? 'border-blue-400 bg-blue-50 ring-2 ring-blue-200'
                  : 'border-slate-200 bg-slate-50/70 hover:border-blue-300 hover:bg-blue-50/60'
                  }`}
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                    <span>Karyawan ({currentUser.role})</span>
                    {!isSuperAdmin && (
                      <span className="rounded-full bg-blue-200 px-2 py-0.5 text-[10px] font-bold text-blue-900">
                        Aktif
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">Sesuai izin Portal</div>
                </div>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Native Mobile Bottom Sheet Menu Grid (< lg, NO sidebar!) */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-50 flex items-end bg-[#0F172A]/55 backdrop-blur-xs lg:hidden"
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[82vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 shadow-2xl"
            >
              <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200" />
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[#0F172A]">Semua Menu</h3>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <motion.button
                      key={item.id}
                      whileTap={{ scale: 0.94 }}
                      type="button"
                      onClick={() => {
                        setTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-center transition ${
                        active
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="absolute top-1.5 right-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                          {item.badge}
                        </span>
                      )}
                      <Icon className={`h-5 w-5 ${active ? 'text-blue-600' : 'text-slate-500'}`} />
                      <span className="line-clamp-2 text-[10px] font-bold leading-tight">
                        {item.label}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Navigation Bar (< lg) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E2E8F0] bg-white/95 px-2 py-1.5 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-md items-center justify-around">
          {[
            { id: 'overview' as PortalTab, label: 'Beranda', icon: LayoutGrid, show: true },
            { id: 'attendance' as PortalTab, label: 'Absensi', icon: Calendar, show: hasPerm('attendance') },
            { id: 'employees' as PortalTab, label: 'Karyawan', icon: Users, show: hasPerm('employees') },
            { id: 'terminals' as PortalTab, label: 'Terminal', icon: Monitor, show: hasPerm('shifts_locations') },
          ]
            .filter((x) => x.show)
            .map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <motion.button
                  key={item.id}
                  whileTap={{ scale: 0.9 }}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[10px] font-bold transition ${
                    active ? 'text-[#2563EB]' : 'text-slate-400 hover:text-slate-700'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                  {active && (
                    <motion.span
                      layoutId="portal-mobile-dot"
                      className="h-1 w-4 rounded-full bg-[#2563EB]"
                    />
                  )}
                </motion.button>
              );
            })}
          <motion.button
            whileTap={{ scale: 0.9 }}
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[10px] font-bold transition ${
              mobileMenuOpen ? 'text-[#2563EB]' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Menu className="h-4 w-4" />
            <span>Lainnya</span>
          </motion.button>
        </div>
      </nav>
    </div>
  );
}
