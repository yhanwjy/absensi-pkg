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

export type PayrollType = 'BULANAN' | 'HARIAN' | 'BORONGAN';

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
  system_role?: SystemRole;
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
  face_descriptor: number[];
  face_photo: string | null;
}

export interface HolidayItem {
  date: string;
  name: string;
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
  submitted_by?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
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
  submitted_by?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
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
  workLocation?: WorkLocation | null;
  settings?: AppSettings;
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
}

export interface UnclosedAttendanceRecord extends AttendanceRecord {
  start_time?: string;
  end_time?: string;
  elapsed_minutes: number;
  is_locked_20h: boolean;
  required_work_minutes: number;
  overdue_hours: number;
}
