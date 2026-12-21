export type AttendanceMode = 'TERMINAL_FACE' | 'MOBILE_GPS' | 'BOTH';

export interface WorkLocation {
  id: number;
  name: string;
  address: string;
  lat: number;
  lng: number;
  radius_meters: number;
  is_active: boolean;
}

export interface ShiftRule {
  days: number[]; // JS getDay(): 1=Sen .. 6=Sab, 0=Mng
  is_flexible: boolean;
  start_time: string;
  end_time: string;
  grace_minutes: number;
  duration_minutes: number;
}

export type SystemRole = 'SUPER_ADMIN' | 'HR_ADMIN' | 'ATASAN' | 'USER';

export type JobLevel =
  | 'KARYAWAN'
  | 'STAFF'
  | 'PIMPINAN_DEPT'
  | 'DIREKTUR_OPS'
  | 'DIREKTUR_UTAMA';

export type PortalRoleMode = 'SUPER_USER' | 'EMPLOYEE';

export type PortalPermissionKey =
  | 'attendance'
  | 'overtime'
  | 'requests'
  | 'employees'
  | 'shifts_locations'
  | 'payroll';

export type PortalPermissions = Partial<Record<PortalPermissionKey, boolean>>;

export type SuperPermissionKey =
  | 'audit_logs'
  | 'attendance_testing'
  | 'system_maintenance'
  | 'kiosk_rotate_key';

export type SuperPermissions = Partial<Record<SuperPermissionKey, boolean>>;

export type PayrollType = 'BULANAN' | 'HARIAN' | 'BORONGAN';

export interface Department {
  id: number;
  name: string;
  code: string;
  description?: string;
  head_employee_id?: number | null;
  head_name?: string | null;
  head_nik?: string | null;
  employee_count?: number;
}

export interface SalaryConfig {
  id?: number;
  employee_id: number;
  nik?: string;
  name?: string;
  department?: string;
  role?: string;
  job_level?: JobLevel;
  payroll_type?: PayrollType;
  base_salary: number;
  transport_allowance: number;
  meal_allowance: number;
  incentive_allowance: number;
  other_allowance: number;
  overtime_hourly_rate: number;
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface Payslip {
  id: number;
  employee_id: number;
  month: string;
  payroll_type: PayrollType;
  work_days_expected: number;
  present_days: number;
  leave_days: number;
  alpha_days: number;
  approved_overtime_minutes: number;
  base_pay: number;
  transport_pay: number;
  meal_pay: number;
  incentive_pay: number;
  other_allowance_pay: number;
  overtime_pay: number;
  deduction_pay: number;
  total_pay: number;
  leave_balance_after: number;
  status: 'draft' | 'published';
  published_by?: string | null;
  published_at?: string | null;
  notes?: string | null;
  nik?: string;
  name?: string;
  department?: string;
  role?: string;
  job_level?: JobLevel;
}

export interface Employee {
  id: number;
  nik: string;
  name: string;
  email?: string | null;
  department: string;
  role: string;
  pin?: string;
  shift_id: number;
  shift_name?: string;
  shift_code?: string;
  shift_category?: string;
  start_time?: string;
  end_time?: string;
  grace_minutes?: number;
  is_flexible?: boolean;
  required_work_minutes?: number;
  work_days?: number;
  work_days_mask?: string;
  holiday_work?: boolean;
  rules?: ShiftRule[];
  attendance_mode?: AttendanceMode;
  location_id?: number | null;
  location_name?: string;
  location_lat?: number;
  location_lng?: number;
  location_radius?: number;
  avatar_color: string;
  phone?: string;
  gender?: 'L' | 'P';
  leave_quota?: number;
  is_terminal_admin?: boolean;
  is_overtime_eligible?: boolean;
  system_role?: SystemRole;
  job_level?: JobLevel;
  department_id?: number | null;
  supervisor_id?: number | null;
  supervisor_name?: string | null;
  supervisor_nik?: string | null;
  can_access_portal?: boolean;
  portal_permissions?: PortalPermissions;
  super_permissions?: SuperPermissions;
  employee_can_access_portal?: boolean;
  employee_portal_permissions?: PortalPermissions;
  is_super_admin?: boolean;
  has_subordinates?: boolean;
  payroll_type?: PayrollType;
  face_enrolled?: boolean;
  face_photo?: string | null;
  face_enrolled_at?: string | null;
  status: 'active' | 'inactive';
}

export interface FaceDescriptorItem {
  id: number;
  nik: string;
  name: string;
  department: string;
  role: string;
  avatar_color: string;
  gender: 'L' | 'P';
  is_terminal_admin: boolean;
  start_time?: string;
  end_time?: string;
  shift_name?: string;
  is_flexible?: boolean;
  required_work_minutes?: number;
  work_days?: number;
  work_days_mask?: string;
  holiday_work?: boolean;
  rules?: ShiftRule[];
  today_is_off?: boolean;
  shift_slot?: number | null;
  face_descriptor: number[];
  face_photo: string | null;
}

export interface HolidayItem {
  date: string;
  name: string;
}

export interface ShiftTab {
  slot: number;
  label: string;
  rules: ShiftRule[];
  holiday_work?: boolean;
}

export interface Shift {
  id: number;
  name: string;
  code: string;
  start_time: string;
  end_time: string;
  grace_minutes: number;
  is_flexible?: boolean;
  required_work_minutes?: number;
  work_days?: number;
  work_days_mask?: string;
  holiday_work?: boolean;
  rules?: ShiftRule[];
  shift_tabs?: ShiftTab[];
  category?: string;
  short_code?: string;
  color: string;
}

export interface AttendanceRecord {
  id: number;
  employee_id: number;
  date: string;
  clock_in: string | null;
  clock_out: string | null;
  overtime_start?: string | null;
  overtime_end?: string | null;
  overtime_minutes?: number;
  work_mode: 'WFO' | 'WFH' | 'DINAS';
  method_in: string | null;
  method_out: string | null;
  status: 'Hadir' | 'Terlambat' | 'Izin' | 'Cuti' | 'Alpa';
  late_minutes: number;
  work_minutes: number;
  face_confidence?: number;
  location_in: string | null;
  location_out: string | null;
  distance_meters: number;
  lat_in?: number | null;
  lng_in?: number | null;
  lat_out?: number | null;
  lng_out?: number | null;
  gps_accuracy?: number | null;
  gps_guard_status?: string | null;
  selfie_in?: string | null;
  selfie_out?: string | null;
  notes?: string | null;
  nik?: string;
  name?: string;
  department?: string;
  role?: string;
  avatar_color?: string;
  shift_name?: string;
}

export type ApprovalStage = 'SUPERVISOR' | 'HR' | 'DONE';

export interface AuditLogItem {
  id: number;
  actor_id: number | null;
  actor_nik: string;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  before_json: string | null;
  after_json: string | null;
  ip_address: string;
  created_at: string;
}

export interface ShiftSwapRequest {
  id: number;
  requester_id: number;
  target_employee_id: number;
  swap_date: string;
  requester_shift_id: number;
  target_shift_id: number;
  reason: string;
  status: 'pending_target' | 'pending_supervisor' | 'pending_hr' | 'approved' | 'rejected';
  target_accepted_at?: string | null;
  supervisor_id?: number | null;
  supervisor_status?: 'pending' | 'approved' | 'rejected';
  supervisor_reviewed_by?: string | null;
  supervisor_reviewed_at?: string | null;
  hr_status?: 'pending' | 'approved' | 'rejected';
  hr_reviewed_by?: string | null;
  hr_reviewed_at?: string | null;
  rejection_reason?: string;
  created_at: string;
  requester_name?: string;
  requester_nik?: string;
  requester_department?: string;
  target_name?: string;
  target_nik?: string;
  target_department?: string;
  requester_shift_name?: string;
  requester_shift_time?: string;
  target_shift_name?: string;
  target_shift_time?: string;
}

export interface OvertimeLog {
  id: number;
  employee_id: number;
  date: string;
  start_time: string;
  end_time: string | null;
  duration_minutes: number;
  task_description: string;
  source: string;
  status: 'pending' | 'approved' | 'rejected';
  approval_stage?: ApprovalStage;
  supervisor_approved_by?: string | null;
  supervisor_approved_at?: string | null;
  hr_approved_by?: string | null;
  hr_approved_at?: string | null;
  rejection_reason?: string;
  submitted_by?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  supervisor_id?: number | null;
  supervisor_name?: string | null;
  nik?: string;
  name?: string;
  department?: string;
  role?: string;
  avatar_color?: string;
}

export interface LeaveRequest {
  id: number;
  employee_id: number;
  type: 'Cuti Tahunan' | 'Izin' | 'Sakit' | 'WFH' | 'Koreksi Absen';
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string;
  attachment_note?: string;
  status: 'pending' | 'approved' | 'rejected';
  approval_stage?: ApprovalStage;
  supervisor_approved_by?: string | null;
  supervisor_approved_at?: string | null;
  hr_approved_by?: string | null;
  hr_approved_at?: string | null;
  rejection_reason?: string;
  submitted_by?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  supervisor_id?: number | null;
  supervisor_name?: string | null;
  nik?: string;
  name?: string;
  department?: string;
  role?: string;
  avatar_color?: string;
}

export interface EmployeeBundle {
  employee: Employee;
  today: string;
  todayRecord: AttendanceRecord | null;
  activeOvertime: OvertimeLog | null;
  unclosedLock?: {
    id: number;
    date: string;
    clock_in: string;
    elapsed_minutes: number;
    is_locked_20h: boolean;
  } | null;
  history: AttendanceRecord[];
  overtimeLogs: OvertimeLog[];
  requests: LeaveRequest[];
  holidays?: HolidayItem[];
  announcements?: Announcement[];
  workLocation?: WorkLocation | null;
  settings?: AppSettings;
  subordinatesCount?: number;
  teamEmployees?: Array<{
    id: number;
    nik: string;
    name: string;
    department: string;
    role: string;
    job_level?: JobLevel;
    is_overtime_eligible?: boolean;
  }>;
  teamRequests?: LeaveRequest[];
  shiftSwaps?: ShiftSwapRequest[];
  teamShiftSwaps?: ShiftSwapRequest[];
  swapCandidates?: Array<{
    id: number;
    nik: string;
    name: string;
    department: string;
    role: string;
    shift_id: number;
    shift_name: string;
    start_time: string;
    end_time: string;
  }>;
  payslips?: Payslip[];
  summary: {
    presentDays: number;
    onTimeDays: number;
    lateDays: number;
    totalWorkHours: number;
    totalOvertimeHours: number;
    approvedOvertimeHours: number;
    leaveQuota: number;
    leaveUsed: number;
    leaveRemaining: number;
  };
}

export interface DashboardData {
  date: string;
  kpi: {
    totalEmployees: number;
    presentCount: number;
    absentCount: number;
    onTimeCount: number;
    lateCount: number;
    wfoCount: number;
    wfhCount: number;
    clockedOutCount: number;
    pendingRequests: number;
    pendingOvertime: number;
    unclosedCount?: number;
    overdueUnclosedCount?: number;
    faceEnrolledCount: number;
    attendanceRate: number;
  };
  recentFeed: AttendanceRecord[];
  openShifts?: Array<{
    employee_id: number;
    date: string;
    clock_in: string;
    elapsed_minutes: number;
  }>;
  overdueLocks?: Array<{
    employee_id: number;
    date: string;
    clock_in: string;
    elapsed_minutes: number;
  }>;
  trend: Array<{
    date: string;
    total: number;
    on_time: number;
    late: number;
  }>;
  departments: Array<{
    department: string;
    total: number;
    present: number;
  }>;
}

export interface TerminalQrPayload {
  token: string;
  windowIdx: number;
  rotationSec: number;
  expiresInSec: number;
  officeName: string;
  serverTime: string;
}

export interface MonthlySummaryRow {
  employee_id: number;
  nik: string;
  name: string;
  department: string;
  role: string;
  job_level?: JobLevel;
  payroll_type?: PayrollType;
  shift_name: string;
  present_days: number;
  on_time_days: number;
  late_days: number;
  total_late_minutes: number;
  total_work_minutes: number;
  approved_overtime_minutes: number;
  leave_days: number;
  alpha_days: number;
  leave_quota?: number;
  leave_balance?: number;
}

export interface AppSettings {
  company_name: string;
  office_name: string;
  office_lat: string;
  office_lng: string;
  geofence_radius: string;
  qr_rotation_sec: string;
  lock_checkout_to_shift?: string;
  min_scan_gap_minutes: string;
  google_maps_api_key?: string;
  auto_update_enabled?: string;
  require_mobile_face_enrollment?: string;
  kiosk_secret?: string;
  last_update_error?: string;
}

export interface UnclosedAttendanceRecord extends AttendanceRecord {
  start_time?: string;
  end_time?: string;
  elapsed_minutes: number;
  is_locked_20h: boolean;
  required_work_minutes: number;
  overdue_hours: number;
}

export type AnnouncementCategory = 'INFO' | 'PENTING' | 'LIBUR' | 'PAYROLL';

export interface Announcement {
  id: number;
  title: string;
  content: string;
  category: AnnouncementCategory;
  is_pinned: boolean;
  is_active: boolean;
  expires_at?: string | null;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}
