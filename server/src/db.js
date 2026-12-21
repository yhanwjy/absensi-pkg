import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hashPin, isHashedPin } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'absensi.db');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -16000;
`);

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      grace_minutes INTEGER NOT NULL DEFAULT 15,
      is_flexible INTEGER NOT NULL DEFAULT 0,
      required_work_minutes INTEGER NOT NULL DEFAULT 480,
      work_days INTEGER NOT NULL DEFAULT 5,
      work_days_mask TEXT NOT NULL DEFAULT '1,2,3,4,5',
      holiday_work INTEGER NOT NULL DEFAULT 0,
      rules_json TEXT DEFAULT NULL,
      shift_tabs_json TEXT DEFAULT NULL,
      category TEXT NOT NULL DEFAULT 'Umum',
      short_code TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#16a34a'
    );

    CREATE TABLE IF NOT EXISTS holidays (
      date TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL DEFAULT '',
      description TEXT DEFAULT '',
      head_employee_id INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employee_salaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL UNIQUE,
      base_salary INTEGER NOT NULL DEFAULT 0,
      transport_allowance INTEGER NOT NULL DEFAULT 0,
      meal_allowance INTEGER NOT NULL DEFAULT 0,
      incentive_allowance INTEGER NOT NULL DEFAULT 0,
      other_allowance INTEGER NOT NULL DEFAULT 0,
      overtime_hourly_rate INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (employee_id) REFERENCES employees(id)
    );

    CREATE TABLE IF NOT EXISTS payslips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      month TEXT NOT NULL,
      payroll_type TEXT NOT NULL DEFAULT 'BULANAN',
      work_days_expected INTEGER NOT NULL DEFAULT 0,
      present_days INTEGER NOT NULL DEFAULT 0,
      leave_days INTEGER NOT NULL DEFAULT 0,
      alpha_days INTEGER NOT NULL DEFAULT 0,
      approved_overtime_minutes INTEGER NOT NULL DEFAULT 0,
      base_pay INTEGER NOT NULL DEFAULT 0,
      transport_pay INTEGER NOT NULL DEFAULT 0,
      meal_pay INTEGER NOT NULL DEFAULT 0,
      incentive_pay INTEGER NOT NULL DEFAULT 0,
      other_allowance_pay INTEGER NOT NULL DEFAULT 0,
      overtime_pay INTEGER NOT NULL DEFAULT 0,
      deduction_pay INTEGER NOT NULL DEFAULT 0,
      total_pay INTEGER NOT NULL DEFAULT 0,
      leave_balance_after INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft',
      published_by TEXT DEFAULT NULL,
      published_at TEXT DEFAULT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(employee_id, month),
      FOREIGN KEY (employee_id) REFERENCES employees(id)
    );

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      address TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      radius_meters INTEGER NOT NULL DEFAULT 150,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nik TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT UNIQUE,
      department TEXT NOT NULL,
      role TEXT NOT NULL,
      pin TEXT NOT NULL,
      shift_id INTEGER NOT NULL DEFAULT 1,
      avatar_color TEXT NOT NULL DEFAULT '#1F1629',
      phone TEXT DEFAULT '',
      gender TEXT NOT NULL DEFAULT 'L',
      leave_quota INTEGER NOT NULL DEFAULT 12,
      is_terminal_admin INTEGER NOT NULL DEFAULT 0,
      is_overtime_eligible INTEGER NOT NULL DEFAULT 1,
      system_role TEXT NOT NULL DEFAULT 'USER',
      payroll_type TEXT NOT NULL DEFAULT 'BULANAN',
      face_descriptor TEXT DEFAULT NULL,
      face_photo TEXT DEFAULT NULL,
      face_enrolled_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (shift_id) REFERENCES shifts(id)
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      clock_in TEXT,
      clock_out TEXT,
      overtime_start TEXT,
      overtime_end TEXT,
      overtime_minutes INTEGER NOT NULL DEFAULT 0,
      work_mode TEXT NOT NULL DEFAULT 'WFO',
      method_in TEXT,
      method_out TEXT,
      status TEXT NOT NULL DEFAULT 'Hadir',
      late_minutes INTEGER NOT NULL DEFAULT 0,
      work_minutes INTEGER NOT NULL DEFAULT 0,
      face_confidence REAL DEFAULT 0,
      location_in TEXT,
      location_out TEXT,
      distance_meters INTEGER DEFAULT 0,
      selfie_in TEXT,
      selfie_out TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(employee_id, date),
      FOREIGN KEY (employee_id) REFERENCES employees(id)
    );

    CREATE TABLE IF NOT EXISTS overtime_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT,
      duration_minutes INTEGER NOT NULL DEFAULT 0,
      task_description TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'TERMINAL_FACE',
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (employee_id) REFERENCES employees(id)
    );

    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      days_count INTEGER NOT NULL DEFAULT 1,
      reason TEXT NOT NULL,
      attachment_note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (employee_id) REFERENCES employees(id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER DEFAULT NULL,
      actor_nik TEXT DEFAULT '',
      actor_name TEXT DEFAULT 'System',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      before_json TEXT DEFAULT NULL,
      after_json TEXT DEFAULT NULL,
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'INFO',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT DEFAULT NULL,
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shift_swaps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_id INTEGER NOT NULL,
      target_employee_id INTEGER NOT NULL,
      swap_date TEXT NOT NULL,
      requester_shift_id INTEGER NOT NULL,
      target_shift_id INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_target',
      target_accepted_at TEXT DEFAULT NULL,
      supervisor_id INTEGER DEFAULT NULL,
      supervisor_status TEXT NOT NULL DEFAULT 'pending',
      supervisor_reviewed_by TEXT DEFAULT NULL,
      supervisor_reviewed_at TEXT DEFAULT NULL,
      hr_status TEXT NOT NULL DEFAULT 'pending',
      hr_reviewed_by TEXT DEFAULT NULL,
      hr_reviewed_at TEXT DEFAULT NULL,
      rejection_reason TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (requester_id) REFERENCES employees(id),
      FOREIGN KEY (target_employee_id) REFERENCES employees(id),
      FOREIGN KEY (requester_shift_id) REFERENCES shifts(id),
      FOREIGN KEY (target_shift_id) REFERENCES shifts(id)
    );

    CREATE TABLE IF NOT EXISTS shift_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      shift_id INTEGER DEFAULT NULL,
      shift_slot INTEGER DEFAULT NULL,
      is_off INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'SHIFT_SWAP',
      ref_id INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(employee_id, date),
      FOREIGN KEY (employee_id) REFERENCES employees(id),
      FOREIGN KEY (shift_id) REFERENCES shifts(id)
    );

    CREATE TABLE IF NOT EXISTS trusted_terminals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      terminal_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      location_id INTEGER DEFAULT NULL,
      activation_code TEXT NOT NULL,
      device_token TEXT DEFAULT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_seen_at TEXT DEFAULT NULL,
      activated_at TEXT DEFAULT NULL,
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date);
    CREATE INDEX IF NOT EXISTS idx_attendance_emp_date ON attendance(employee_id, date);
    CREATE INDEX IF NOT EXISTS idx_overtime_emp ON overtime_logs(employee_id, date);
    CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action);
    CREATE INDEX IF NOT EXISTS idx_shift_swaps_date ON shift_swaps(swap_date);
    CREATE INDEX IF NOT EXISTS idx_shift_overrides_emp_date ON shift_overrides(employee_id, date);
  `);

  ensureMigrations();
  seedIfEmpty();
  ensurePostSeedDefaults();
}

function ensureMigrations() {
  const empCols = db.prepare(`PRAGMA table_info(employees)`).all().map((c) => c.name);
  if (!empCols.includes('gender')) {
    db.exec(`ALTER TABLE employees ADD COLUMN gender TEXT NOT NULL DEFAULT 'L'`);
    db.exec(`UPDATE employees SET gender = 'P' WHERE nik IN ('PKG-002', 'PKG-004', 'PKG-006', 'PKG-008')`);
  }
  if (!empCols.includes('is_terminal_admin')) db.exec(`ALTER TABLE employees ADD COLUMN is_terminal_admin INTEGER NOT NULL DEFAULT 0`);
  if (!empCols.includes('is_overtime_eligible')) db.exec(`ALTER TABLE employees ADD COLUMN is_overtime_eligible INTEGER NOT NULL DEFAULT 1`);
  if (!empCols.includes('leave_quota')) db.exec(`ALTER TABLE employees ADD COLUMN leave_quota INTEGER NOT NULL DEFAULT 12`);
  if (!empCols.includes('face_descriptor')) db.exec(`ALTER TABLE employees ADD COLUMN face_descriptor TEXT DEFAULT NULL`);
  if (!empCols.includes('face_photo')) db.exec(`ALTER TABLE employees ADD COLUMN face_photo TEXT DEFAULT NULL`);
  if (!empCols.includes('face_enrolled_at')) db.exec(`ALTER TABLE employees ADD COLUMN face_enrolled_at TEXT DEFAULT NULL`);
  if (!empCols.includes('attendance_mode')) {
    db.exec(`ALTER TABLE employees ADD COLUMN attendance_mode TEXT NOT NULL DEFAULT 'TERMINAL_FACE'`);
    db.exec(`UPDATE employees SET attendance_mode = 'MOBILE_GPS' WHERE nik = 'PKG-007'`);
  }
  if (!empCols.includes('location_id')) db.exec(`ALTER TABLE employees ADD COLUMN location_id INTEGER DEFAULT 1`);
  if (!empCols.includes('system_role')) db.exec(`ALTER TABLE employees ADD COLUMN system_role TEXT NOT NULL DEFAULT 'USER'`);
  if (!empCols.includes('payroll_type')) db.exec(`ALTER TABLE employees ADD COLUMN payroll_type TEXT NOT NULL DEFAULT 'BULANAN'`);
  if (!empCols.includes('job_level')) {
    db.exec(`ALTER TABLE employees ADD COLUMN job_level TEXT NOT NULL DEFAULT 'KARYAWAN'`);
    db.exec(`UPDATE employees SET job_level = 'PIMPINAN_DEPT' WHERE system_role = 'ATASAN'`);
    db.exec(`UPDATE employees SET job_level = 'DIREKTUR_UTAMA' WHERE UPPER(nik) = 'A001'`);
  }
  if (!empCols.includes('department_id')) db.exec(`ALTER TABLE employees ADD COLUMN department_id INTEGER DEFAULT NULL`);
  if (!empCols.includes('supervisor_id')) db.exec(`ALTER TABLE employees ADD COLUMN supervisor_id INTEGER DEFAULT NULL`);
  if (!empCols.includes('can_access_portal')) {
    db.exec(`ALTER TABLE employees ADD COLUMN can_access_portal INTEGER NOT NULL DEFAULT 0`);
    db.exec(`UPDATE employees SET can_access_portal = 1 WHERE system_role IN ('HR_ADMIN', 'SUPER_ADMIN') OR UPPER(nik) = 'A001'`);
  }
  if (!empCols.includes('portal_permissions')) {
    db.exec(`ALTER TABLE employees ADD COLUMN portal_permissions TEXT NOT NULL DEFAULT '{}'`);
    db.exec(`UPDATE employees SET portal_permissions = '{"attendance":true,"overtime":true,"requests":true,"employees":true,"shifts_locations":true,"payroll":true}' WHERE system_role IN ('HR_ADMIN', 'SUPER_ADMIN') OR UPPER(nik) = 'A001'`);
  }
  if (!empCols.includes('super_permissions')) {
    db.exec(`ALTER TABLE employees ADD COLUMN super_permissions TEXT NOT NULL DEFAULT '{}'`);
  }

  const reqCols = db.prepare(`PRAGMA table_info(requests)`).all().map((c) => c.name);
  if (!reqCols.includes('supervisor_id')) db.exec(`ALTER TABLE requests ADD COLUMN supervisor_id INTEGER DEFAULT NULL`);
  if (!reqCols.includes('approval_stage')) db.exec(`ALTER TABLE requests ADD COLUMN approval_stage TEXT NOT NULL DEFAULT 'HR'`);
  if (!reqCols.includes('supervisor_approved_by')) db.exec(`ALTER TABLE requests ADD COLUMN supervisor_approved_by TEXT DEFAULT NULL`);
  if (!reqCols.includes('supervisor_approved_at')) db.exec(`ALTER TABLE requests ADD COLUMN supervisor_approved_at TEXT DEFAULT NULL`);
  if (!reqCols.includes('hr_approved_by')) db.exec(`ALTER TABLE requests ADD COLUMN hr_approved_by TEXT DEFAULT NULL`);
  if (!reqCols.includes('hr_approved_at')) db.exec(`ALTER TABLE requests ADD COLUMN hr_approved_at TEXT DEFAULT NULL`);
  if (!reqCols.includes('rejection_reason')) db.exec(`ALTER TABLE requests ADD COLUMN rejection_reason TEXT DEFAULT ''`);

  // Seed/Sync Master Departemen from existing employee departments
  const existingDepts = db.prepare(`SELECT DISTINCT TRIM(department) as name FROM employees WHERE department IS NOT NULL AND TRIM(department) != ''`).all();
  const upsertDept = db.prepare('INSERT OR IGNORE INTO departments (name, code) VALUES (?, ?)');
  const defaultDepts = ['Direksi', 'Human Capital', 'Teknologi & Sistem', 'Keuangan & Akuntansi', 'Operasional', 'Produk & Desain'];
  for (const dName of [...defaultDepts, ...existingDepts.map((d) => d.name)]) {
    if (!dName) continue;
    const code = dName.replace(/[^A-Za-z0-9]+/g, '').slice(0, 6).toUpperCase() || 'DEPT';
    upsertDept.run(dName, code);
  }
  db.exec(`
    UPDATE employees
    SET department_id = (SELECT d.id FROM departments d WHERE LOWER(d.name) = LOWER(employees.department) LIMIT 1)
    WHERE department_id IS NULL
  `);

  // Allow NULL email on existing databases where email was created NOT NULL UNIQUE
  const empInfo = db.prepare(`PRAGMA table_info(employees)`).all();
  const emailCol = empInfo.find((c) => c.name === 'email');
  if (emailCol && emailCol.notnull === 1) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN;
      CREATE TABLE employees_migrated (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nik TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        email TEXT UNIQUE,
        department TEXT NOT NULL,
        role TEXT NOT NULL,
        pin TEXT NOT NULL,
        shift_id INTEGER NOT NULL DEFAULT 1,
        avatar_color TEXT NOT NULL DEFAULT '#1F1629',
        phone TEXT DEFAULT '',
        gender TEXT NOT NULL DEFAULT 'L',
        leave_quota INTEGER NOT NULL DEFAULT 12,
        is_terminal_admin INTEGER NOT NULL DEFAULT 0,
        system_role TEXT NOT NULL DEFAULT 'USER',
        face_descriptor TEXT DEFAULT NULL,
        face_photo TEXT DEFAULT NULL,
        face_enrolled_at TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        attendance_mode TEXT NOT NULL DEFAULT 'TERMINAL_FACE',
        location_id INTEGER DEFAULT 1,
        FOREIGN KEY (shift_id) REFERENCES shifts(id)
      );
      INSERT INTO employees_migrated (
        id, nik, name, email, department, role, pin, shift_id, avatar_color, phone,
        gender, leave_quota, is_terminal_admin, system_role, face_descriptor, face_photo, face_enrolled_at,
        status, created_at, attendance_mode, location_id
      )
      SELECT
        id, nik, name, NULLIF(TRIM(email), ''), department, role, pin, shift_id, avatar_color, phone,
        gender, leave_quota, is_terminal_admin, COALESCE(system_role, 'USER'), face_descriptor, face_photo, face_enrolled_at,
        status, created_at, COALESCE(attendance_mode, 'TERMINAL_FACE'), COALESCE(location_id, 1)
      FROM employees;
      DROP TABLE employees;
      ALTER TABLE employees_migrated RENAME TO employees;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  const attCols = db.prepare(`PRAGMA table_info(attendance)`).all().map((c) => c.name);
  if (!attCols.includes('selfie_out')) db.exec(`ALTER TABLE attendance ADD COLUMN selfie_out TEXT`);
  if (!attCols.includes('lat_in')) db.exec(`ALTER TABLE attendance ADD COLUMN lat_in REAL`);
  if (!attCols.includes('lng_in')) db.exec(`ALTER TABLE attendance ADD COLUMN lng_in REAL`);
  if (!attCols.includes('lat_out')) db.exec(`ALTER TABLE attendance ADD COLUMN lat_out REAL`);
  if (!attCols.includes('lng_out')) db.exec(`ALTER TABLE attendance ADD COLUMN lng_out REAL`);
  if (!attCols.includes('gps_accuracy')) db.exec(`ALTER TABLE attendance ADD COLUMN gps_accuracy REAL`);
  if (!attCols.includes('gps_guard_status')) db.exec(`ALTER TABLE attendance ADD COLUMN gps_guard_status TEXT`);

  const locCount = db.prepare('SELECT COUNT(*) as c FROM locations').get().c;
  if (locCount === 0) {
    const insLoc = db.prepare('INSERT INTO locations (name, address, lat, lng, radius_meters, is_active) VALUES (?, ?, ?, ?, ?, 1)');
    insLoc.run('Graha PKG (Kantor Pusat)', 'Jakarta Selatan', -6.2297, 106.8295, 150);
    insLoc.run('Gudang & Operasional Bekasi', 'Bekasi Barat', -6.2383, 106.9756, 200);
  }

  const shiftCols = db.prepare(`PRAGMA table_info(shifts)`).all().map((c) => c.name);
  if (!shiftCols.includes('is_flexible')) db.exec(`ALTER TABLE shifts ADD COLUMN is_flexible INTEGER NOT NULL DEFAULT 0`);
  if (!shiftCols.includes('required_work_minutes')) db.exec(`ALTER TABLE shifts ADD COLUMN required_work_minutes INTEGER NOT NULL DEFAULT 480`);
  if (!shiftCols.includes('work_days')) db.exec(`ALTER TABLE shifts ADD COLUMN work_days INTEGER NOT NULL DEFAULT 5`);
  if (!shiftCols.includes('work_days_mask')) {
    db.exec(`ALTER TABLE shifts ADD COLUMN work_days_mask TEXT NOT NULL DEFAULT '1,2,3,4,5'`);
    db.exec(`UPDATE shifts SET work_days_mask = CASE WHEN work_days = 6 THEN '1,2,3,4,5,6' ELSE '1,2,3,4,5' END`);
  }
  if (!shiftCols.includes('holiday_work')) db.exec(`ALTER TABLE shifts ADD COLUMN holiday_work INTEGER NOT NULL DEFAULT 0`);
  if (!shiftCols.includes('rules_json')) db.exec(`ALTER TABLE shifts ADD COLUMN rules_json TEXT DEFAULT NULL`);
  if (!shiftCols.includes('shift_tabs_json')) db.exec(`ALTER TABLE shifts ADD COLUMN shift_tabs_json TEXT DEFAULT NULL`);
  if (!shiftCols.includes('category')) db.exec(`ALTER TABLE shifts ADD COLUMN category TEXT NOT NULL DEFAULT 'Umum'`);
  if (!shiftCols.includes('short_code')) {
    db.exec(`ALTER TABLE shifts ADD COLUMN short_code TEXT NOT NULL DEFAULT ''`);
    db.exec(`UPDATE shifts SET short_code = code WHERE short_code = ''`);
  }

  const ovCols = db.prepare(`PRAGMA table_info(shift_overrides)`).all().map((c) => c.name);
  if (!ovCols.includes('is_off')) {
    db.exec(`ALTER TABLE shift_overrides ADD COLUMN is_off INTEGER NOT NULL DEFAULT 0`);
  }
  if (!ovCols.includes('shift_slot')) {
    db.exec(`ALTER TABLE shift_overrides ADD COLUMN shift_slot INTEGER DEFAULT NULL`);
  }

  const upsertHoliday = db.prepare('INSERT OR IGNORE INTO holidays (date, name) VALUES (?, ?)');
  const seedHolidays = [
    ['2026-08-17', 'Hari Kemerdekaan RI'],
    ['2026-12-25', 'Hari Raya Natal'],
    ['2026-12-26', 'Cuti Bersama Natal'],
    ['2027-01-01', 'Tahun Baru Masehi'],
  ];
  for (const [d, n] of seedHolidays) {
    upsertHoliday.run(d, n);
  }

  const otCols = db.prepare(`PRAGMA table_info(overtime_logs)`).all().map((c) => c.name);
  if (!otCols.includes('submitted_by')) {
    db.exec(`ALTER TABLE overtime_logs ADD COLUMN submitted_by TEXT DEFAULT NULL`);
  }
  if (!otCols.includes('approval_stage')) db.exec(`ALTER TABLE overtime_logs ADD COLUMN approval_stage TEXT NOT NULL DEFAULT 'HR'`);
  if (!otCols.includes('supervisor_approved_by')) db.exec(`ALTER TABLE overtime_logs ADD COLUMN supervisor_approved_by TEXT DEFAULT NULL`);
  if (!otCols.includes('supervisor_approved_at')) db.exec(`ALTER TABLE overtime_logs ADD COLUMN supervisor_approved_at TEXT DEFAULT NULL`);
  if (!otCols.includes('hr_approved_by')) db.exec(`ALTER TABLE overtime_logs ADD COLUMN hr_approved_by TEXT DEFAULT NULL`);
  if (!otCols.includes('hr_approved_at')) db.exec(`ALTER TABLE overtime_logs ADD COLUMN hr_approved_at TEXT DEFAULT NULL`);
  if (!otCols.includes('rejection_reason')) db.exec(`ALTER TABLE overtime_logs ADD COLUMN rejection_reason TEXT DEFAULT ''`);

  const upsertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  upsertSetting.run('lock_checkout_to_shift', 'true');
  upsertSetting.run('min_scan_gap_minutes', '30');
}

function ensurePostSeedDefaults() {
  db.prepare(`
    INSERT OR IGNORE INTO shifts (name, code, start_time, end_time, grace_minutes, is_flexible, required_work_minutes, work_days, work_days_mask, holiday_work, color)
    VALUES ('Fleksibel 8 Jam', 'FLEX', '00:00', '23:59', 0, 1, 480, 5, '1,2,3,4,5', 0, '#E26D2A')
  `).run();

  // Remove old default brand wording if still untouched
  db.prepare(`UPDATE settings SET value = 'PKG' WHERE key = 'company_name' AND value = 'PT Prima Karya Gemilang'`).run();

  const upsertDefault = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  upsertDefault.run('voice_engine_mode', 'gemini_sunda');
  upsertDefault.run('voice_character_mode', 'cross');
  upsertDefault.run('auto_update_enabled', 'true');
  upsertDefault.run('auth_secret', crypto.randomBytes(32).toString('hex'));
  upsertDefault.run('kiosk_secret', `PKG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`);
  upsertDefault.run('require_mobile_face_enrollment', 'false');
  upsertDefault.run('last_update_error', '');

  // Ensure unified Super User account A001 exists & retains SUPER_ADMIN privileges
  const existingSuper = db.prepare("SELECT id FROM employees WHERE nik = 'A001'").get();
  if (!existingSuper) {
    const firstShift = db.prepare('SELECT id FROM shifts ORDER BY id ASC LIMIT 1').get();
    const firstLoc = db.prepare('SELECT id FROM locations ORDER BY id ASC LIMIT 1').get();
    db.prepare(`
      INSERT INTO employees (
        nik, name, email, department, role, pin, shift_id, avatar_color, phone,
        gender, leave_quota, is_terminal_admin, system_role, attendance_mode, location_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `).run(
      'A001',
      'Super Admin PKG',
      null,
      'Manajemen & Sistem',
      'Super User',
      '1234',
      firstShift ? firstShift.id : 1,
      '#1F1629',
      '',
      'L',
      12,
      1,
      'SUPER_ADMIN',
      'BOTH',
      firstLoc ? firstLoc.id : 1
    );
  } else {
    db.prepare("UPDATE employees SET system_role = 'SUPER_ADMIN', is_terminal_admin = 1, status = 'active' WHERE nik = 'A001'").run();
  }

  // Auto-migrate any plaintext PINs to scrypt hashes
  const allPins = db.prepare('SELECT id, pin FROM employees').all();
  const updPin = db.prepare('UPDATE employees SET pin = ? WHERE id = ?');
  for (const row of allPins) {
    if (row.pin && !isHashedPin(row.pin)) {
      updPin.run(hashPin(row.pin), row.id);
    }
  }

  // One-time migration: initialize explicit DB portal permissions for pre-existing Directors without overriding future Super User edits
  const dirMigrated = db.prepare("SELECT value FROM settings WHERE key = 'director_perms_migrated'").get();
  if (!dirMigrated) {
    db.exec(`
      UPDATE employees
      SET can_access_portal = 1,
          portal_permissions = '{"attendance":true,"overtime":true,"requests":true,"employees":true,"shifts_locations":true,"payroll":true}'
      WHERE job_level IN ('DIREKTUR_UTAMA', 'DIREKTUR_OPS')
        AND can_access_portal = 0
        AND (portal_permissions IS NULL OR TRIM(portal_permissions) = '' OR TRIM(portal_permissions) = '{}')
    `);
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('director_perms_migrated', '1')").run();
  }
}

export function writeAuditLog({
  actor = null,
  action,
  entityType,
  entityId = '',
  summary = '',
  before = null,
  after = null,
  ip = '',
}) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (actor_id, actor_nik, actor_name, action, entity_type, entity_id, summary, before_json, after_json, ip_address)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      actor?.id ? Number(actor.id) : null,
      String(actor?.nik || ''),
      String(actor?.name || 'System'),
      String(action || 'UNKNOWN'),
      String(entityType || 'system'),
      String(entityId ?? ''),
      String(summary || ''),
      before !== null && before !== undefined ? JSON.stringify(before).slice(0, 8000) : null,
      after !== null && after !== undefined ? JSON.stringify(after).slice(0, 8000) : null,
      String(ip || '')
    );
  } catch {
    // never crash main request on audit log error
  }
}

function getLocalDateStr(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function seedIfEmpty() {
  // Self-heal if an earlier fresh boot hit the FLEX-before-REG foreign key crash
  const totalShifts = db.prepare('SELECT COUNT(*) as count FROM shifts').get().count;
  const totalEmps = db.prepare('SELECT COUNT(*) as count FROM employees').get().count;
  const totalAtt = db.prepare('SELECT COUNT(*) as count FROM attendance').get().count;
  const hasRegShift = db.prepare("SELECT 1 FROM shifts WHERE code = 'REG'").get();
  if (!hasRegShift && (totalShifts > 0 || totalEmps > 0) && totalShifts <= 1 && totalEmps <= 2 && totalAtt === 0) {
    db.exec('DELETE FROM employees; DELETE FROM shifts;');
    const hasSeq = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'").get();
    if (hasSeq) {
      db.exec(`DELETE FROM sqlite_sequence WHERE name IN ('employees', 'shifts')`);
    }
  }

  const shiftCount = db.prepare('SELECT COUNT(*) as count FROM shifts').get().count;
  if (shiftCount === 0) {
    const insertShift = db.prepare(
      'INSERT INTO shifts (name, code, start_time, end_time, grace_minutes, color) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertShift.run('Reguler Kantor', 'REG', '08:30', '17:30', 15, '#16a34a');
    insertShift.run('Operasional Pagi', 'OPS', '07:00', '16:00', 15, '#2563eb');
    insertShift.run('Shift Siang', 'MID', '13:00', '22:00', 15, '#9333ea');
  }

  const settingsCount = db.prepare('SELECT COUNT(*) as count FROM settings').get().count;
  if (settingsCount <= 5) {
    const insertSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    insertSetting.run('company_name', 'PKG');
    insertSetting.run('office_name', 'Graha PKG, Jakarta Selatan');
    insertSetting.run('office_lat', '-6.2297');
    insertSetting.run('office_lng', '106.8295');
    insertSetting.run('geofence_radius', '150');
    insertSetting.run('qr_rotation_sec', '20');
    insertSetting.run('checkin_window_start', '06:00');
    insertSetting.run('checkin_window_end', '16:00');
    insertSetting.run('checkout_window_start', '15:30');
    insertSetting.run('checkout_window_end', '23:30');
    insertSetting.run('min_scan_gap_minutes', '30');
  }

  const empCount = db.prepare('SELECT COUNT(*) as count FROM employees').get().count;
  if (empCount === 0) {
    const insertEmp = db.prepare(`
      INSERT INTO employees (nik, name, email, department, role, pin, shift_id, avatar_color, phone, gender, leave_quota, is_terminal_admin)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedEmployees = [
      ['PKG-001', 'Raka Pratama', 'raka@pkg.co.id', 'Teknologi & Sistem', 'Lead Frontend Engineer', '1234', 1, '#312e81', '0812-8890-1122', 'L', 12, 1],
      ['PKG-002', 'Nadia Kusuma', 'nadia@pkg.co.id', 'Keuangan & Akuntansi', 'Senior Accountant', '1234', 1, '#831843', '0813-4421-9087', 'P', 12, 0],
      ['PKG-003', 'Dimas Wijaya', 'dimas@pkg.co.id', 'Operasional', 'Operations Supervisor', '1234', 2, '#065f46', '0811-7765-3321', 'L', 12, 0],
      ['PKG-004', 'Siti Rahmawati', 'siti@pkg.co.id', 'Human Capital', 'HR Business Partner', '1234', 1, '#92400e', '0815-9902-4411', 'P', 12, 1],
      ['PKG-005', 'Bima Santoso', 'bima@pkg.co.id', 'Teknologi & Sistem', 'Backend Architect', '1234', 1, '#155e75', '0812-3344-5566', 'L', 12, 0],
      ['PKG-006', 'Ayu Lestari', 'ayu@pkg.co.id', 'Produk & Desain', 'Product Designer', '1234', 1, '#581c87', '0817-6655-4433', 'P', 12, 0],
      ['PKG-007', 'Fajar Nugroho', 'fajar@pkg.co.id', 'Komersial', 'Account Executive', '1234', 3, '#9f1239', '0819-1122-3344', 'L', 12, 0],
      ['PKG-008', 'Tari Melati', 'tari@pkg.co.id', 'Keuangan & Akuntansi', 'Tax Specialist', '1234', 1, '#115e59', '0813-5566-7788', 'P', 12, 0],
    ];

    for (const emp of seedEmployees) {
      insertEmp.run(...emp);
    }

    // Seed 50 days back so BOTH Bulan Ini and Bulan Lalu calendars are populated!
    const insertAtt = db.prepare(`
      INSERT INTO attendance (
        employee_id, date, clock_in, clock_out, overtime_minutes, work_mode, method_in, method_out,
        status, late_minutes, work_minutes, face_confidence, location_in, location_out, distance_meters
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const employees = db.prepare('SELECT id FROM employees').all();
    for (let dayOffset = -50; dayOffset <= 0; dayOffset++) {
      const dateStr = getLocalDateStr(dayOffset);
      const dayOfWeek = new Date(`${dateStr}T00:00:00`).getDay();
      if (dayOfWeek === 0 || dayOfWeek === 6) continue;

      for (const emp of employees) {
        if (dayOffset === 0) {
          if (emp.id === 1 || emp.id === 2) continue;
          if (emp.id === 3) {
            insertAtt.run(emp.id, dateStr, '06:57:14', null, 0, 'WFO', 'TERMINAL_FACE', null, 'Hadir', 0, 0, 96.4, 'Graha PKG, Jakarta Selatan', null, 0);
          } else if (emp.id === 4) {
            insertAtt.run(emp.id, dateStr, '08:21:09', null, 0, 'WFO', 'TERMINAL_FACE', null, 'Hadir', 0, 0, 95.8, 'Graha PKG, Jakarta Selatan', null, 0);
          } else if (emp.id === 5) {
            insertAtt.run(emp.id, dateStr, '08:52:40', null, 0, 'WFO', 'TERMINAL_FACE', null, 'Terlambat', 22, 0, 94.1, 'Graha PKG, Jakarta Selatan', null, 0);
          } else if (emp.id === 6) {
            insertAtt.run(emp.id, dateStr, '08:19:51', null, 0, 'WFO', 'TERMINAL_FACE', null, 'Hadir', 0, 0, 97.2, 'Graha PKG, Jakarta Selatan', null, 0);
          }
          continue;
        }

        // Leave 1-2 occasional missing days in past month so employee can see & test "komplenan"
        if (emp.id === 1 && dayOffset === -21) continue;

        const isLate = (emp.id + Math.abs(dayOffset)) % 6 === 0;
        const clockIn = isLate ? '08:51:12' : `08:${String(12 + (emp.id % 15)).padStart(2, '0')}:22`;
        const hasOt = emp.id === 1 && Math.abs(dayOffset) % 7 === 2;
        const clockOut = hasOt
          ? '19:45:10'
          : `17:${String(31 + (emp.id % 20)).padStart(2, '0')}:10`;
        const lateMins = isLate ? 21 : 0;
        const workMins = hasOt ? 680 : isLate ? 519 : 558;
        const otMins = hasOt ? 135 : 0;

        insertAtt.run(
          emp.id,
          dateStr,
          clockIn,
          clockOut,
          otMins,
          'WFO',
          'TERMINAL_FACE',
          'TERMINAL_FACE',
          isLate ? 'Terlambat' : 'Hadir',
          lateMins,
          workMins,
          95.5,
          'Graha PKG, Jakarta Selatan',
          'Graha PKG, Jakarta Selatan',
          0
        );
      }
    }

    const insertOt = db.prepare(`
      INSERT INTO overtime_logs (employee_id, date, start_time, end_time, duration_minutes, task_description, source, status, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertOt.run(1, getLocalDateStr(-2), '17:30', '19:45', 135, 'Deploy rilis modul payroll & integrasi bank', 'TERMINAL_FACE', 'approved', 'Siti Rahmawati', new Date().toISOString());
    insertOt.run(1, getLocalDateStr(-9), '17:30', '19:45', 135, 'Rekonsiliasi data absensi bulan lalu', 'TERMINAL_FACE', 'approved', 'Siti Rahmawati', new Date().toISOString());
    insertOt.run(2, getLocalDateStr(-1), '18:00', '21:00', 180, 'Rekonsiliasi laporan pajak bulanan', 'REQUEST', 'pending', null, null);
    insertOt.run(7, getLocalDateStr(-1), '18:30', '20:30', 120, 'Finalisasi proposal klien Q4', 'REQUEST', 'pending', null, null);

    const insertReq = db.prepare(`
      INSERT INTO requests (employee_id, type, start_date, end_date, days_count, reason, status, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertReq.run(1, 'Cuti Tahunan', getLocalDateStr(-14), getLocalDateStr(-14), 1, 'Keperluan administrasi keluarga', 'approved', 'Siti Rahmawati', new Date().toISOString());
    insertReq.run(1, 'Izin', getLocalDateStr(3), getLocalDateStr(3), 1, 'Kontrol kesehatan pagi hari', 'pending', null, null);
    insertReq.run(2, 'Cuti Tahunan', getLocalDateStr(2), getLocalDateStr(3), 2, 'Acara keluarga di Bandung', 'pending', null, null);
  }
}
