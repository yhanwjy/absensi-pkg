import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
import { db, writeAuditLog } from './db.js';
import { hotCache, cachedJson } from './cache.js';
import {
  signAuthToken,
  createAuthMiddleware,
  hashPin,
  verifyPin,
  getClientIp,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailures,
  JOB_LEVELS,
  JOB_RANK,
  ALL_PORTAL_PERMS,
  ALL_SUPER_PERMS,
  isSuperAdminUser,
  isSuperAdminAccount,
  isDirectorUser,
  parsePortalPermissions,
  parseSuperPermissions,
  canOpenPortal,
  hasPortalPermission,
  hasSuperPermission,
  canAccessSalaryOf,
} from './auth.js';
import {
  voiceManager,
  parseGeminiKeys,
  maskApiKey,
  getClipFilePath,
  hasCachedClip,
  getSyllableInventory,
  VOICE_CHARACTERS,
} from './voiceEngine.js';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const sseClients = new Set();

export function broadcastEvent(type, payload = {}) {
  const data = JSON.stringify({ type, payload, ts: Date.now() });
  for (const res of sseClients) {
    try {
      res.write(`event: ${type}\ndata: ${data}\n\n`);
    } catch {
      sseClients.delete(res);
    }
  }
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function resolveEmployeeLocation(emp, settings) {
  if (emp.location_id) {
    const loc = db.prepare('SELECT * FROM locations WHERE id = ? AND is_active = 1').get(Number(emp.location_id));
    if (loc) return loc;
  }
  const firstLoc = db.prepare('SELECT * FROM locations WHERE is_active = 1 ORDER BY id ASC LIMIT 1').get();
  if (firstLoc) return firstLoc;
  return {
    id: 1,
    name: settings.office_name || 'Graha PKG, Jakarta Selatan',
    address: '',
    lat: Number(settings.office_lat || -6.2297),
    lng: Number(settings.office_lng || 106.8295),
    radius_meters: Number(settings.geofence_radius || 150),
    is_active: 1,
  };
}

function verifyServerFakeGps({ lat, lng, accuracy, samples, clientSuspect, clientReasons, existingToday, nowMins }) {
  const reasons = [];
  if (clientSuspect && Array.isArray(clientReasons) && clientReasons.length > 0) {
    reasons.push(...clientReasons);
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    reasons.push('Koordinat GPS tidak valid');
  }
  if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 250) {
    reasons.push(`Akurasi GPS di luar batas aman (±${Math.round(Number(accuracy) || 0)}m)`);
  }
  const latDec = (String(lat).split('.')[1] || '').length;
  const lngDec = (String(lng).split('.')[1] || '').length;
  if (Math.min(latDec, lngDec) <= 3) {
    reasons.push('Koordinat terlalu bulat (terindikasi Mock/Fake GPS)');
  }
  if (Array.isArray(samples) && samples.length >= 2) {
    for (let i = 1; i < samples.length; i++) {
      const p = samples[i - 1];
      const c = samples[i];
      const dt = Math.max(0.2, (Number(c.timestamp || 0) - Number(p.timestamp || 0)) / 1000);
      const dist = haversineMeters(Number(p.lat), Number(p.lng), Number(c.lat), Number(c.lng));
      if (dist > 150 && dist / dt > 45) {
        reasons.push('Lonjakan GPS mendadak antar sampel (teleportasi)');
        break;
      }
    }
  }
  // Cross-scan velocity guard against earlier clock_in today
  if (existingToday?.clock_in && existingToday.lat_in != null && existingToday.lng_in != null) {
    const inMins = parseHHMMToMinutes(existingToday.clock_in.slice(0, 5));
    const dtHours = Math.max(1 / 60, (nowMins - inMins) / 60);
    const distFromIn = haversineMeters(Number(existingToday.lat_in), Number(existingToday.lng_in), lat, lng);
    const speedKmh = distFromIn / 1000 / dtHours;
    if (distFromIn > 2000 && speedKmh > 160) {
      reasons.push(`Perpindahan tidak wajar dari lokasi absen masuk (${Math.round(distFromIn / 1000)} km dalam ${Math.round(dtHours * 60)} menit)`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getNowTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function parseHHMMToMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function formatMinutesToHHMM(totalMins) {
  const norm = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(norm / 60)).padStart(2, '0')}:${String(norm % 60).padStart(2, '0')}`;
}

function formatDurationId(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} jam ${m} menit` : `${h} jam`;
}

const OVERDUE_LOCK_MINUTES = 20 * 60;

function parseDateAndTimeMs(dateStr, timeStr) {
  const cleanDate = String(dateStr || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null;
  const cleanTime = String(timeStr || '00:00:00').trim();
  const hhmmss = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime.slice(0, 8);
  const ms = new Date(`${cleanDate}T${hhmmss}`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function calcElapsedMinutesFromDateTime(dateStr, timeStr, nowMs = Date.now()) {
  const inMs = parseDateAndTimeMs(dateStr, timeStr);
  if (inMs === null) return 0;
  return Math.max(0, Math.floor((nowMs - inMs) / 60000));
}

function calcWorkMinutesBetween(inTime, outTime) {
  if (!inTime || !outTime) return 0;
  const inMins = parseHHMMToMinutes(String(inTime).slice(0, 5));
  const outMins = parseHHMMToMinutes(String(outTime).slice(0, 5));
  if (Number.isNaN(inMins) || Number.isNaN(outMins)) return 0;
  let diff = outMins - inMins;
  if (diff < 0) diff += 1440;
  return Math.max(0, diff);
}

function syncAttendanceOvertimeMinutes(employeeId, dateStr) {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(duration_minutes), 0) as total FROM overtime_logs WHERE employee_id = ? AND date = ? AND status = 'approved'`
    )
    .get(Number(employeeId), dateStr);
  const approvedOt = Number(row?.total || 0);
  db.prepare(
    `UPDATE attendance SET overtime_minutes = ?, updated_at = datetime('now') WHERE employee_id = ? AND date = ?`
  ).run(approvedOt, Number(employeeId), dateStr);
  return approvedOt;
}

function parseWorkDaysMask(mask, fallbackWorkDays = 5) {
  if (typeof mask === 'string' && mask.trim()) {
    const nums = mask
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    if (nums.length > 0) return Array.from(new Set(nums));
  }
  return Number(fallbackWorkDays) === 6 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
}

function normalizeWorkDaysMask(mask, fallbackWorkDays = 5) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const parsed = new Set(parseWorkDaysMask(mask, fallbackWorkDays));
  const sorted = order.filter((d) => parsed.has(d));
  return sorted.join(',');
}

function calcRuleDurationMinutes(startTime, endTime) {
  const s = parseHHMMToMinutes(startTime || '08:00');
  const e = parseHHMMToMinutes(endTime || '17:00');
  if (Number.isNaN(s) || Number.isNaN(e)) return 480;
  let diff = e - s;
  if (diff <= 0) diff += 1440;
  return Math.max(30, diff);
}

function normalizeShiftRules(rawRules, fallback = {}) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  let input = rawRules;
  if (typeof rawRules === 'string' && rawRules.trim()) {
    try {
      input = JSON.parse(rawRules);
    } catch {
      input = null;
    }
  }
  const used = new Set();
  const normalized = [];

  if (Array.isArray(input) && input.length > 0) {
    for (const r of input) {
      const daysRaw = Array.isArray(r?.days) ? r.days : [];
      const cleanDays = order.filter((d) => daysRaw.includes(d) && !used.has(d));
      if (cleanDays.length === 0) continue;
      cleanDays.forEach((d) => used.add(d));
      const isFlex = Boolean(r.is_flexible);
      const st = isFlex ? '00:00' : String(r.start_time || fallback.start_time || '08:00');
      const et = isFlex ? '23:59' : String(r.end_time || fallback.end_time || '17:00');
      const grace = isFlex ? 0 : Math.max(0, Number(r.grace_minutes ?? fallback.grace_minutes ?? 15));
      const dur = isFlex
        ? Math.max(60, Number(r.duration_minutes ?? fallback.required_work_minutes ?? 480))
        : calcRuleDurationMinutes(st, et);
      normalized.push({
        days: cleanDays,
        is_flexible: isFlex,
        start_time: st,
        end_time: et,
        grace_minutes: grace,
        duration_minutes: dur,
      });
    }
  }

  if (normalized.length === 0) {
    const isFlex = Boolean(fallback.is_flexible);
    const st = isFlex ? '00:00' : String(fallback.start_time || '08:30');
    const et = isFlex ? '23:59' : String(fallback.end_time || '17:30');
    const grace = isFlex ? 0 : Math.max(0, Number(fallback.grace_minutes ?? 15));
    const days = order.filter((d) =>
      parseWorkDaysMask(fallback.work_days_mask, fallback.work_days ?? 5).includes(d)
    );
    const dur = isFlex
      ? Math.max(60, Number(fallback.required_work_minutes ?? 480))
      : calcRuleDurationMinutes(st, et);
    normalized.push({
      days,
      is_flexible: isFlex,
      start_time: st,
      end_time: et,
      grace_minutes: grace,
      duration_minutes: dur,
    });
  }

  return normalized;
}

function hydrateShiftFields(row) {
  const rules = normalizeShiftRules(row.rules_json, row);
  const allDays = [];
  const seen = new Set();
  for (const r of rules) {
    for (const d of r.days) {
      if (!seen.has(d)) {
        seen.add(d);
        allDays.push(d);
      }
    }
  }
  const mask = normalizeWorkDaysMask(allDays.join(','), row.work_days);
  const primary = rules[0];
  return {
    rules,
    work_days_mask: mask,
    work_days: parseWorkDaysMask(mask, row.work_days).length,
    is_flexible: Boolean(primary?.is_flexible ?? row.is_flexible),
    start_time: primary?.start_time ?? row.start_time,
    end_time: primary?.end_time ?? row.end_time,
    grace_minutes: Number(primary?.grace_minutes ?? row.grace_minutes ?? 15),
    required_work_minutes: Number(primary?.duration_minutes ?? row.required_work_minutes ?? 480),
    holiday_work: Boolean(row.holiday_work),
  };
}

function resolveRuleForWeekday(rules, weekday) {
  if (Array.isArray(rules) && rules.length > 0) {
    return rules.find((r) => Array.isArray(r.days) && r.days.includes(weekday)) || rules[0];
  }
  return null;
}

function getHolidaysSet() {
  const rows = db.prepare('SELECT date FROM holidays').all();
  return new Set(rows.map((r) => r.date));
}

function calcDaysInclusive(startStr, endStr, workDaysMask = '1,2,3,4,5', holidayWork = false) {
  const s = new Date(`${startStr}T00:00:00`).getTime();
  const e = new Date(`${endStr}T00:00:00`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
  const activeWeekdays = new Set(parseWorkDaysMask(workDaysMask, 5));
  const holidaySet = holidayWork ? new Set() : getHolidaysSet();
  let count = 0;
  for (let cur = s; cur <= e; cur += 86400000) {
    const dObj = new Date(cur);
    const iso = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
    if (!activeWeekdays.has(dObj.getDay())) continue;
    if (holidaySet.has(iso)) continue;
    count += 1;
  }
  return Math.max(1, count);
}

function getRawSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function getSettingsMap() {
  const cached = hotCache.get('settings:map');
  if (cached) return cached.value;
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  map.gemini_tts_keys_count = String(parseGeminiKeys(map.gemini_tts_keys).length);
  delete map.gemini_tts_keys;
  delete map.auth_secret;
  delete map.kiosk_secret;
  hotCache.set('settings:map', map, { ttlMs: 60000, tags: ['settings'] });
  return map;
}

function pickMotivation(category, requiredWorkMinutes = 480) {
  const flexLabel = formatDurationId(requiredWorkMinutes);
  const bank = {
    EARLY: [
      'Mantap, datang lebih awal hari ini! Manfaatkan momen tenang pagi ini untuk menyusun prioritas kerja agar lebih efektif.',
      'Kedisiplinan yang baik! Saran: tetap jaga pola istirahat dan sarapan cukup agar fokus tetap stabil sampai jam pulang.',
      'Datang pagi menunjukkan komitmen tinggi. Gunakan waktu awal ini untuk mengecek agenda penting sebelum rapat dimulai.',
      'Awal hari yang baik! Pastikan komunikasi tim dan target utama hari ini sudah terencana rapi.',
    ],
    ON_TIME: [
      'Hadir tepat waktu! Pertahankan konsistensi ini dan atur jeda istirahat secukupnya agar kualitas kerja tetap terjaga.',
      'Kedisiplinan waktu Anda sudah baik. Fokus selesaikan pekerjaan prioritas lebih dulu agar hasil lebih rapi.',
      'Tepat waktu dan siap bekerja! Saran: catat 3 target utama hari ini agar progres kerja lebih terukur.',
      'Komitmen waktu yang rapi! Jaga ritme kerja dan koordinasi dengan rekan tim sepanjang hari.',
    ],
    FLEX_IN: [
      `Jam kerja fleksibel dimulai! Target durasi hari ini ${flexLabel}. Atur waktu istirahat dan fokus kerja Anda dengan seimbang.`,
      `Absen masuk fleksibel tercatat. Saran: susun target penyelesaian tugas selama ${flexLabel} kerja ke depan agar tuntas tepat waktu.`,
      `Selamat bekerja di mode fleksibel! Pastikan durasi ${flexLabel} hari ini berjalan produktif dan koordinasi tim tetap lancar.`,
    ],
    LATE: [
      'Perhatian: Anda datang terlambat hari ini. Saran: siapkan perlengkapan malam sebelumnya dan berangkat 20 menit lebih awal esok hari.',
      'Teguran ringan: keterlambatan memengaruhi ritme kerja tim. Mohon atur ulang alarm dan jadwal berangkat agar besok tepat waktu.',
      'Keterlambatan tercatat hari ini. Evaluasi kembali rute atau jam berangkat pagi Anda agar kedisiplinan kerja tetap terjaga.',
      'Mohon perhatikan jam masuk kerja Anda. Saran: sisihkan waktu cadangan perjalanan 15–30 menit supaya tidak terburu-buru di pagi hari.',
    ],
    OUT: [
      'Tugas hari ini tuntas! Saran: catat progres singkat untuk pekerjaan esok hari sebelum beristirahat. Hati-hati di jalan.',
      'Durasi kerja hari ini terpenuhi. Manfaatkan waktu malam untuk istirahat cukup agar besok datang dengan energi segar.',
      'Terima kasih atas kontribusi hari ini. Jangan lupa evaluasi target yang belum selesai dan jaga kesehatan Anda.',
      'Pekerjaan hari ini selesai dengan baik. Pastikan esok hari tetap menjaga kedisiplinan waktu masuk. Selamat beristirahat!',
    ],
  };
  const list = bank[category] || bank.ON_TIME;
  return list[Math.floor(Math.random() * list.length)];
}

export function createApiRouter() {
  const router = express.Router();
  const {
    requireAuth,
    requireAuthOrKiosk,
    requireHrAdmin,
    requirePortalPermission,
    requireDirectorOrSuperAdmin,
    requireSuperAdmin,
    requireSuperPermission,
    requireSupervisorOrHr,
    requireTerminalOrHrAdmin,
    isValidKioskRequest,
  } = createAuthMiddleware({
    db,
    getAuthSecret: () => getRawSetting('auth_secret', 'pkg-fallback-secret'),
    getKioskSecret: () => getRawSetting('kiosk_secret', ''),
  });

  function audit(req, action, entityType, entityId, summary, before = null, after = null) {
    writeAuditLog({
      actor: req.authUser || (req.isKiosk ? { id: null, nik: 'KIOSK', name: 'Terminal Kiosk' } : null),
      action,
      entityType,
      entityId,
      summary,
      before,
      after,
      ip: getClientIp(req),
    });
  }

  function countSubordinates(employeeId) {
    return db
      .prepare("SELECT COUNT(*) as c FROM employees WHERE supervisor_id = ? AND status = 'active'")
      .get(Number(employeeId)).c;
  }

  function serializeEmployeeSelf(emp) {
    const isSuper = isSuperAdminUser(emp);
    const empPerms = parsePortalPermissions(emp.portal_permissions);
    const empSuperPerms = parseSuperPermissions(emp.super_permissions);
    const perms = isSuper
      ? Object.fromEntries(ALL_PORTAL_PERMS.map((k) => [k, true]))
      : empPerms;
    const superPerms = isSuper
      ? Object.fromEntries(ALL_SUPER_PERMS.map((k) => [k, true]))
      : empSuperPerms;
    return {
      ...emp,
      ...hydrateShiftFields(emp),
      system_role: isSuper ? 'SUPER_ADMIN' : (emp.system_role || 'USER'),
      job_level: emp.job_level || 'KARYAWAN',
      payroll_type: emp.payroll_type || 'BULANAN',
      attendance_mode: emp.attendance_mode || 'TERMINAL_FACE',
      can_access_portal: Boolean(emp.can_access_portal || isSuper),
      portal_permissions: perms,
      super_permissions: superPerms,
      employee_can_access_portal: Boolean(emp.can_access_portal),
      employee_portal_permissions: empPerms,
      is_overtime_eligible: emp.is_overtime_eligible !== undefined && emp.is_overtime_eligible !== null ? Boolean(emp.is_overtime_eligible) : true,
      is_super_admin: isSuper,
      has_subordinates: countSubordinates(emp.id) > 0 || (JOB_RANK[emp.job_level || 'KARYAWAN'] || 1) >= JOB_RANK.PIMPINAN_DEPT,
      is_terminal_admin: Boolean(emp.is_terminal_admin),
      face_enrolled: Boolean(emp.face_enrolled || emp.face_descriptor),
    };
  }

  // Stealth & RBAC masking for directory views:
  // 1) A001 appears as an ordinary employee to everyone else (even Directors)
  // 2) Portal access indicators (can_access_portal, portal_permissions) are hidden from non-Director/non-SuperAdmin
  function serializeEmployeeForViewer(emp, viewer) {
    const viewerIsSuper = isSuperAdminUser(viewer);
    const viewerCanSeePortalGrant = viewerIsSuper || isDirectorUser(viewer);
    const targetIsSuper = isSuperAdminUser(emp);
    const perms = parsePortalPermissions(emp.portal_permissions);

    const base = {
      ...emp,
      ...hydrateShiftFields(emp),
      job_level: emp.job_level || 'KARYAWAN',
      payroll_type: emp.payroll_type || 'BULANAN',
      attendance_mode: emp.attendance_mode || 'TERMINAL_FACE',
      is_terminal_admin: Boolean(emp.is_terminal_admin),
      is_overtime_eligible: emp.is_overtime_eligible !== undefined && emp.is_overtime_eligible !== null ? Boolean(emp.is_overtime_eligible) : true,
      face_enrolled: Boolean(emp.face_enrolled),
    };
    delete base.super_permissions;

    if (targetIsSuper && !viewerIsSuper) {
      base.system_role = 'USER';
      base.is_super_admin = false;
      if (viewerCanSeePortalGrant) {
        base.can_access_portal = false;
        base.portal_permissions = {};
      } else {
        delete base.can_access_portal;
        delete base.portal_permissions;
      }
      return base;
    }

    base.is_super_admin = targetIsSuper && viewerIsSuper;
    if (viewerCanSeePortalGrant) {
      base.can_access_portal = Boolean(emp.can_access_portal || targetIsSuper);
      base.portal_permissions = targetIsSuper
        ? Object.fromEntries(ALL_PORTAL_PERMS.map((k) => [k, true]))
        : perms;
    } else {
      delete base.can_access_portal;
      delete base.portal_permissions;
    }
    return base;
  }

  function resolveDepartmentFields({ department_id, department }) {
    if (department_id) {
      const dRow = db.prepare('SELECT id, name, head_employee_id FROM departments WHERE id = ?').get(Number(department_id));
      if (dRow) return dRow;
    }
    if (department && String(department).trim()) {
      const clean = String(department).trim();
      let dRow = db.prepare('SELECT id, name, head_employee_id FROM departments WHERE LOWER(name) = LOWER(?)').get(clean);
      if (!dRow) {
        const code = clean.replace(/[^A-Za-z0-9-]+/g, '').replace(/^-+|-+$/g, '').slice(0, 10).toUpperCase() || 'DEPT';
        const info = db.prepare('INSERT INTO departments (name, code) VALUES (?, ?)').run(clean, code);
        dRow = { id: Number(info.lastInsertRowid), name: clean, head_employee_id: null };
      }
      return dRow;
    }
    return null;
  }

  function computeMonthMetricsForEmployee(emp, monthStr) {
    const today = getTodayStr();
    const targetMonth = /^\d{4}-\d{2}$/.test(monthStr) ? monthStr : today.slice(0, 7);
    const [yr, mo] = targetMonth.split('-').map(Number);
    const lastDayNum = new Date(yr, mo, 0).getDate();
    const monthStart = `${targetMonth}-01`;
    const monthLast = `${targetMonth}-${String(lastDayNum).padStart(2, '0')}`;
    const effectiveEnd = targetMonth === today.slice(0, 7) && today < monthLast ? today : monthLast;

    const attRows = db
      .prepare('SELECT date, status, late_minutes, work_minutes FROM attendance WHERE employee_id = ? AND date >= ? AND date <= ?')
      .all(emp.id, monthStart, monthLast);

    const otTotal = Number(
      db
        .prepare("SELECT COALESCE(SUM(duration_minutes), 0) as total FROM overtime_logs WHERE employee_id = ? AND date >= ? AND date <= ? AND status = 'approved'")
        .get(emp.id, monthStart, monthLast)?.total || 0
    );

    const reqRows = db
      .prepare("SELECT type, start_date, end_date FROM requests WHERE employee_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?")
      .all(emp.id, monthLast, monthStart);

    const hydrated = hydrateShiftFields(emp);
    const mask = normalizeWorkDaysMask(hydrated.work_days_mask, hydrated.work_days || 5);
    const expectedDays =
      effectiveEnd >= monthStart
        ? calcDaysInclusive(monthStart, effectiveEnd, mask, Boolean(hydrated.holiday_work))
        : 0;

    let presentDays = 0;
    let onTimeDays = 0;
    let lateDays = 0;
    let totalLateMins = 0;
    let totalWorkMins = 0;
    for (const a of attRows) {
      if (a.status === 'Hadir' || a.status === 'Terlambat') {
        presentDays++;
        if (a.status === 'Terlambat') {
          lateDays++;
          totalLateMins += Number(a.late_minutes || 0);
        } else {
          onTimeDays++;
        }
        totalWorkMins += Number(a.work_minutes || 0);
      }
    }

    let leaveDays = 0;
    for (const rq of reqRows) {
      const s = rq.start_date > monthStart ? rq.start_date : monthStart;
      const e = rq.end_date < effectiveEnd ? rq.end_date : effectiveEnd;
      if (e >= s) {
        leaveDays += calcDaysInclusive(s, e, mask, Boolean(hydrated.holiday_work));
      }
    }

    const alphaDays = Math.max(0, expectedDays - presentDays - leaveDays);
    const totalApprovedCutiDays = Number(
      db
        .prepare("SELECT COALESCE(SUM(days_count), 0) as total FROM requests WHERE employee_id = ? AND type = 'Cuti Tahunan' AND status = 'approved'")
        .get(emp.id)?.total || 0
    );
    const quota = Number(emp.leave_quota ?? 12);
    const isBulanan = (emp.payroll_type || 'BULANAN') === 'BULANAN';
    // Bulanan: alpha deducts from leave quota (can become negative)
    const leaveBalance = isBulanan ? quota - totalApprovedCutiDays - alphaDays : quota - totalApprovedCutiDays;

    return {
      targetMonth,
      expectedDays,
      presentDays,
      onTimeDays,
      lateDays,
      totalLateMins,
      totalWorkMins,
      approvedOtMins: otTotal,
      leaveDays,
      alphaDays,
      leaveBalance,
    };
  }

  // --- SSE Stream ---
  router.get('/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // --- Trusted Terminals Management (Perangkat Terminal Terpercaya) ---
  function generateActivationCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) out += chars[bytes[i] % chars.length];
    return out;
  }

  // --- Netflix-Style QR Terminal Pairing Sessions (In-Memory, 5 min TTL) ---
  const terminalPairSessions = new Map();

  function cleanupExpiredPairSessions() {
    const now = Date.now();
    for (const [k, v] of terminalPairSessions.entries()) {
      if (now > v.expiresAt) terminalPairSessions.delete(k);
    }
  }

  function rememberPortalBaseUrl(req) {
    try {
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
      if (!host) return;
      const termPort = String(process.env.TERMINAL_PORT || 4001);
      if (host.endsWith(`:${termPort}`)) return;
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const base = `${proto}://${host}`;
      if (base && base !== getRawSetting('portal_public_url', '')) {
        db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_public_url', ?)").run(base);
      }
    } catch {
      // ignore
    }
  }

  function resolvePortalBaseUrl(req) {
    const saved = String(getRawSetting('portal_public_url', '') || '').trim().replace(/\/+$/, '');
    if (saved) return saved;
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:4000').trim();
    const hostname = host.split(':')[0] || 'localhost';
    const port = Number(process.env.PORT || 4000);
    return `http://${hostname}:${port}`;
  }

  router.post('/kiosk/pair-session', (req, res) => {
    cleanupExpiredPairSessions();
    const sessionCode = generateActivationCode() + crypto.randomBytes(1).toString('hex').toUpperCase();
    const secret = crypto.randomBytes(16).toString('hex');
    const expiresAt = Date.now() + 5 * 60 * 1000;
    terminalPairSessions.set(sessionCode, {
      sessionCode,
      secret,
      status: 'pending',
      expiresAt,
      deviceToken: null,
      terminal: null,
    });
    const portalBase = resolvePortalBaseUrl(req);
    const pairUrl = `${portalBase}/#/pair-terminal?code=${encodeURIComponent(sessionCode)}`;
    res.json({
      ok: true,
      sessionCode,
      secret,
      expiresAt,
      expiresInSec: 300,
      pairUrl,
    });
  });

  router.get('/kiosk/pair-session/:code/poll', (req, res) => {
    cleanupExpiredPairSessions();
    const code = String(req.params.code || '').trim().toUpperCase();
    const secret = String(req.query.secret || '').trim();
    const sess = terminalPairSessions.get(code);
    if (!sess || sess.secret !== secret) {
      return res.json({ status: 'expired' });
    }
    if (Date.now() > sess.expiresAt) {
      terminalPairSessions.delete(code);
      return res.json({ status: 'expired' });
    }
    if (sess.status === 'approved' && sess.deviceToken) {
      const payload = {
        status: 'approved',
        kioskKey: sess.deviceToken,
        terminal: sess.terminal,
      };
      terminalPairSessions.delete(code);
      return res.json(payload);
    }
    return res.json({
      status: 'pending',
      expiresInSec: Math.max(0, Math.ceil((sess.expiresAt - Date.now()) / 1000)),
    });
  });

  router.post('/kiosk/pair-session/:code/approve', requirePortalPermission('shifts_locations'), (req, res) => {
    cleanupExpiredPairSessions();
    const code = String(req.params.code || '').trim().toUpperCase();
    const sess = terminalPairSessions.get(code);
    if (!sess || Date.now() > sess.expiresAt) {
      return res.status(404).json({ error: 'Kode QR sudah kadaluarsa. Muat ulang QR di layar Terminal.' });
    }
    if (sess.status === 'approved') {
      return res.status(409).json({ error: 'Kode QR ini sudah digunakan.' });
    }

    const { terminal_id, terminal_code, name, location_id = null } = req.body || {};
    let term = null;

    if (terminal_id) {
      term = db
        .prepare(`
          SELECT t.*, l.name as location_name
          FROM trusted_terminals t
          LEFT JOIN locations l ON l.id = t.location_id
          WHERE t.id = ?
        `)
        .get(Number(terminal_id));
      if (!term) return res.status(404).json({ error: 'Terminal tidak ditemukan.' });
    } else {
      const cleanCode = String(terminal_code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const cleanName = String(name || '').trim();
      if (!cleanCode || !cleanName) {
        return res.status(400).json({ error: 'Pilih terminal terdaftar atau isi Terminal ID & Nama baru.' });
      }
      const existingByCode = db
        .prepare(`
          SELECT t.*, l.name as location_name
          FROM trusted_terminals t
          LEFT JOIN locations l ON l.id = t.location_id
          WHERE UPPER(t.terminal_code) = ?
        `)
        .get(cleanCode);
      if (existingByCode) {
        term = existingByCode;
      } else {
        const actCode = generateActivationCode();
        const info = db
          .prepare(`
            INSERT INTO trusted_terminals (terminal_code, name, location_id, activation_code, is_active, created_by)
            VALUES (?, ?, ?, ?, 1, ?)
          `)
          .run(cleanCode, cleanName, location_id ? Number(location_id) : null, actCode, req.authUser?.name || 'Admin');
        term = db
          .prepare(`
            SELECT t.*, l.name as location_name
            FROM trusted_terminals t
            LEFT JOIN locations l ON l.id = t.location_id
            WHERE t.id = ?
          `)
          .get(info.lastInsertRowid);
      }
    }

    const deviceToken = term.device_token || `TRMTOK_${crypto.randomBytes(24).toString('hex')}`;
    db.prepare(`
      UPDATE trusted_terminals
      SET device_token = ?, is_active = 1, activated_at = COALESCE(activated_at, datetime('now')), last_seen_at = datetime('now')
      WHERE id = ?
    `).run(deviceToken, term.id);

    sess.status = 'approved';
    sess.deviceToken = deviceToken;
    sess.terminal = {
      terminal_code: term.terminal_code,
      name: term.name,
      location_name: term.location_name || null,
    };

    audit(
      req,
      'TERMINAL_QR_APPROVED',
      'system',
      term.terminal_code,
      `${req.authUser.name} mengaktifkan Terminal ${term.terminal_code} (${term.name}) via Scan QR`
    );

    res.json({ ok: true, terminal: sess.terminal });
  });

  router.get('/terminals', requireHrAdmin, (req, res) => {
    rememberPortalBaseUrl(req);
    const rows = db
      .prepare(`
        SELECT t.id, t.terminal_code, t.name, t.location_id, t.activation_code,
               CASE WHEN t.device_token IS NOT NULL THEN 1 ELSE 0 END as is_paired,
               t.is_active, t.last_seen_at, t.activated_at, t.created_by, t.created_at,
               l.name as location_name
        FROM trusted_terminals t
        LEFT JOIN locations l ON l.id = t.location_id
        ORDER BY t.id DESC
      `)
      .all()
      .map((r) => ({
        ...r,
        is_paired: Boolean(r.is_paired),
        is_active: Boolean(r.is_active),
      }));
    res.json({
      terminalPort: Number(process.env.TERMINAL_PORT || 4001),
      terminals: rows,
    });
  });

  router.post('/terminals', requirePortalPermission('shifts_locations'), (req, res) => {
    const { terminal_code, name, location_id = null } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      return res.status(400).json({ error: 'Nama Terminal wajib diisi.' });
    }
    let cleanCode = String(terminal_code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!cleanCode) {
      const countRow = db.prepare('SELECT MAX(id) as maxId FROM trusted_terminals').get();
      let seq = Number(countRow?.maxId || 0) + 1;
      cleanCode = `TRM-${String(seq).padStart(3, '0')}`;
      while (db.prepare('SELECT 1 FROM trusted_terminals WHERE UPPER(terminal_code) = ?').get(cleanCode)) {
        seq++;
        cleanCode = `TRM-${String(seq).padStart(3, '0')}`;
      }
    }
    const activationCode = generateActivationCode();
    try {
      const info = db
        .prepare(`
          INSERT INTO trusted_terminals (terminal_code, name, location_id, activation_code, is_active, created_by)
          VALUES (?, ?, ?, ?, 1, ?)
        `)
        .run(cleanCode, cleanName, location_id ? Number(location_id) : null, activationCode, req.authUser?.name || 'Admin');
      audit(req, 'CREATE_TERMINAL', 'system', cleanCode, `Mendaftarkan terminal terpercaya ${cleanCode} (${cleanName})`);
      res.status(201).json({
        ok: true,
        id: Number(info.lastInsertRowid),
        terminal_code: cleanCode,
        name: cleanName,
      });
    } catch {
      res.status(409).json({ error: `Terminal ID "${cleanCode}" sudah terdaftar.` });
    }
  });

  router.patch('/terminals/:id', requirePortalPermission('shifts_locations'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM trusted_terminals WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Terminal tidak ditemukan.' });

    const { name, location_id, is_active, action } = req.body || {};
    if (action === 'revoke') {
      const nextCode = generateActivationCode();
      db.prepare('UPDATE trusted_terminals SET device_token = NULL, activation_code = ?, activated_at = NULL WHERE id = ?')
        .run(nextCode, id);
      audit(req, 'REVOKE_TERMINAL', 'system', existing.terminal_code, `Mencabut sesi perangkat terminal ${existing.terminal_code}`);
      return res.json({ ok: true, activation_code: nextCode });
    }

    db.prepare(`
      UPDATE trusted_terminals
      SET name = ?, location_id = ?, is_active = ?
      WHERE id = ?
    `).run(
      name !== undefined ? String(name).trim() || existing.name : existing.name,
      location_id !== undefined ? (location_id ? Number(location_id) : null) : existing.location_id,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      id
    );
    audit(req, 'UPDATE_TERMINAL', 'system', existing.terminal_code, `Memperbarui terminal ${existing.terminal_code}`);
    res.json({ ok: true });
  });

  router.delete('/terminals/:id', requirePortalPermission('shifts_locations'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM trusted_terminals WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Terminal tidak ditemukan.' });
    db.prepare('DELETE FROM trusted_terminals WHERE id = ?').run(id);
    audit(req, 'DELETE_TERMINAL', 'system', existing.terminal_code, `Menghapus terminal ${existing.terminal_code}`);
    res.json({ ok: true });
  });

  router.get('/kiosk/verify', (req, res) => {
    if (isValidKioskRequest(req)) {
      return res.json({
        ok: true,
        terminal: req.terminal
          ? {
              terminal_code: req.terminal.terminal_code,
              name: req.terminal.name,
              location_name: req.terminal.location_name || null,
            }
          : null,
      });
    }
    return res.status(401).json({ ok: false, error: 'Perangkat terminal belum terverifikasi atau akses telah dicabut.' });
  });

  // --- Kiosk Device Pairing & Key Management ---
  router.get('/kiosk/key', requireHrAdmin, (_req, res) => {
    res.json({ kioskKey: getRawSetting('kiosk_secret', '') });
  });

  router.post('/kiosk/rotate-key', requireSuperPermission('kiosk_rotate_key'), (req, res) => {
    const nextKey = `PKG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('kiosk_secret', nextKey);
    hotCache.invalidateTags(['settings']);
    audit(req, 'ROTATE_KIOSK_KEY', 'system', 'kiosk_secret', 'Merotasi kunci aktivasi Terminal Kiosk');
    res.json({ ok: true, kioskKey: nextKey });
  });

  router.post('/kiosk/pair', (req, res) => {
    const rate = checkLoginRateLimit(req, 'kiosk_pair');
    if (rate.blocked) {
      return res.status(429).json({
        error: `Terlalu banyak percobaan aktivasi kiosk. Coba lagi dalam ${Math.ceil(rate.retrySec / 60)} menit.`,
      });
    }
    const { terminalCode, activationCode, kioskKey, identifier, pin } = req.body || {};

    // 1. Trusted Terminal ID + Activation Code (Recommended permanent device pairing)
    if (terminalCode && activationCode) {
      const cleanCode = String(terminalCode).trim().toUpperCase();
      const cleanAct = String(activationCode).trim().toUpperCase();
      const term = db
        .prepare(`
          SELECT t.*, l.name as location_name
          FROM trusted_terminals t
          LEFT JOIN locations l ON l.id = t.location_id
          WHERE UPPER(t.terminal_code) = ? AND UPPER(t.activation_code) = ?
        `)
        .get(cleanCode, cleanAct);
      if (!term) {
        recordLoginFailure(req, 'kiosk_pair');
        return res.status(401).json({ error: 'Terminal ID atau Kode Aktivasi tidak cocok.' });
      }
      if (!term.is_active) {
        return res.status(403).json({ error: 'Terminal ini sedang dinonaktifkan oleh Admin.' });
      }
      const deviceToken = term.device_token || `TRMTOK_${crypto.randomBytes(24).toString('hex')}`;
      db.prepare("UPDATE trusted_terminals SET device_token = ?, activated_at = COALESCE(activated_at, datetime('now')), last_seen_at = datetime('now') WHERE id = ?")
        .run(deviceToken, term.id);
      clearLoginFailures(req, 'kiosk_pair');
      writeAuditLog({
        actor: { id: null, nik: cleanCode, name: term.name },
        action: 'TERMINAL_ACTIVATED',
        entityType: 'system',
        entityId: cleanCode,
        summary: `Perangkat Terminal ${cleanCode} (${term.name}) terverifikasi sebagai perangkat terpercaya`,
        ip: getClientIp(req),
      });
      return res.json({
        ok: true,
        kioskKey: deviceToken,
        mode: 'trusted_terminal',
        terminal: {
          terminal_code: term.terminal_code,
          name: term.name,
          location_name: term.location_name || null,
        },
      });
    }

    const expected = String(getRawSetting('kiosk_secret', '')).trim();
    if (kioskKey && expected && String(kioskKey).trim() === expected) {
      clearLoginFailures(req, 'kiosk_pair');
      return res.json({ ok: true, kioskKey: expected, mode: 'key' });
    }
    if (identifier && pin) {
      const cleanId = String(identifier).trim().toLowerCase();
      const emp = db
        .prepare("SELECT * FROM employees WHERE (LOWER(nik) = ? OR LOWER(email) = ?) AND status = 'active'")
        .get(cleanId, cleanId);
      if (emp && verifyPin(pin, emp.pin) && (canOpenPortal(emp) || emp.is_terminal_admin)) {
        clearLoginFailures(req, 'kiosk_pair');
        audit(
          { ...req, authUser: emp },
          'KIOSK_PAIR',
          'system',
          'kiosk',
          `Aktivasi perangkat Terminal Kiosk oleh ${emp.name} (${emp.nik})`
        );
        return res.json({ ok: true, kioskKey: expected, mode: 'admin', pairedBy: emp.name });
      }
    }
    recordLoginFailure(req, 'kiosk_pair');
    return res.status(401).json({ error: 'Terminal ID / Kode Aktivasi tidak valid.' });
  });

  function applyShiftOverrideToRow(emp, overrideRow) {
    if (!overrideRow) return { ...emp, today_is_off: false, shift_slot: null };
    if (overrideRow.is_off) return { ...emp, today_is_off: true, shift_slot: null };
    let overriddenRulesJson = overrideRow.rules_json;
    if (overrideRow.shift_slot && overrideRow.shift_tabs_json) {
      try {
        const tabs = JSON.parse(overrideRow.shift_tabs_json);
        const matchedTab = Array.isArray(tabs)
          ? tabs.find((t) => Number(t.slot) === Number(overrideRow.shift_slot))
          : null;
        if (matchedTab && Array.isArray(matchedTab.rules) && matchedTab.rules.length > 0) {
          overriddenRulesJson = JSON.stringify(matchedTab.rules);
        }
      } catch {
        // fallback to base shift rules
      }
    }
    return {
      ...emp,
      shift_id: overrideRow.shift_id || emp.shift_id,
      shift_name: overrideRow.shift_name || emp.shift_name,
      start_time: overrideRow.start_time || emp.start_time,
      end_time: overrideRow.end_time || emp.end_time,
      grace_minutes: overrideRow.grace_minutes ?? emp.grace_minutes,
      is_flexible: overrideRow.is_flexible ?? emp.is_flexible,
      required_work_minutes: overrideRow.required_work_minutes ?? emp.required_work_minutes,
      work_days: overrideRow.work_days ?? emp.work_days,
      work_days_mask: overrideRow.work_days_mask ?? emp.work_days_mask,
      holiday_work: overrideRow.holiday_work ?? emp.holiday_work,
      rules_json: overriddenRulesJson,
      shift_slot: overrideRow.shift_slot || null,
      today_is_off: false,
    };
  }

  // --- Biometric Face Descriptors (Terminal Kiosk) ---
  router.get('/face/descriptors', requireAuthOrKiosk, (req, res) => {
    const today = getTodayStr();
    cachedJson(req, res, { key: `face:descriptors:${today}`, ttlMs: 60000, tags: ['employees', 'face', 'shifts'] }, () => {
      const rows = db
        .prepare(`
          SELECT e.id, e.nik, e.name, e.department, e.role, e.avatar_color, e.gender, e.is_terminal_admin,
                 e.shift_id, e.attendance_mode, e.location_id,
                 e.face_descriptor, e.face_photo, s.start_time, s.end_time, s.name as shift_name,
                 s.grace_minutes, s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json
          FROM employees e
          JOIN shifts s ON s.id = e.shift_id
          WHERE e.status = 'active' AND e.face_descriptor IS NOT NULL
        `)
        .all();
      const overrideRows = db
        .prepare(`
          SELECT o.employee_id, o.shift_slot, o.is_off, COALESCE(o.shift_id, e.shift_id) as shift_id,
                 s.name as shift_name, s.start_time, s.end_time, s.grace_minutes, s.is_flexible,
                 s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json, s.shift_tabs_json
          FROM shift_overrides o
          JOIN employees e ON e.id = o.employee_id
          LEFT JOIN shifts s ON s.id = COALESCE(o.shift_id, e.shift_id)
          WHERE o.date = ?
        `)
        .all(today);
      const ovMap = new Map(overrideRows.map((o) => [o.employee_id, o]));
      return rows.map((r) => {
        const merged = applyShiftOverrideToRow(r, ovMap.get(r.id));
        const hydrated = hydrateShiftFields(merged);
        return {
          ...merged,
          ...hydrated,
          attendance_mode: r.attendance_mode || 'TERMINAL_FACE',
          gender: r.gender === 'P' ? 'P' : 'L',
          is_terminal_admin: Boolean(r.is_terminal_admin),
          today_is_off: Boolean(merged.today_is_off),
          shift_slot: merged.shift_slot ?? null,
          face_descriptor: JSON.parse(r.face_descriptor),
        };
      });
    });
  });

  function euclideanDistance(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return Infinity;
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      const diff = Number(a[i]) - Number(b[i]);
      sum += diff * diff;
    }
    return Math.sqrt(sum);
  }

  router.post('/employees/:id/face', requireTerminalOrHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const { descriptor, photo } = req.body || {};
    if (!Array.isArray(descriptor) || descriptor.length < 64) {
      return res.status(400).json({ error: 'Data biometrik wajah tidak valid' });
    }
    const emp = db.prepare('SELECT id FROM employees WHERE id = ?').get(id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });

    // Duplicate face protection: ensure this face is not already registered to another employee
    const others = db
      .prepare(`
        SELECT id, nik, name, face_descriptor
        FROM employees
        WHERE id != ? AND status = 'active' AND face_descriptor IS NOT NULL
      `)
      .all(id);

    let matchedOther = null;
    let bestDist = Infinity;
    for (const other of others) {
      const otherDesc = JSON.parse(other.face_descriptor);
      const dist = euclideanDistance(descriptor, otherDesc);
      if (dist <= 0.54 && dist < bestDist) {
        bestDist = dist;
        matchedOther = other;
      }
    }

    if (matchedOther) {
      const confidencePct = Number(Math.max(60, Math.min(99.8, (1 - bestDist) * 125)).toFixed(1));
      return res.status(409).json({
        error: `Ditolak! Wajah ini sudah terdaftar atas nama ${matchedOther.name} (${matchedOther.nik}) [${confidencePct}% cocok]. Satu wajah tidak dapat didaftarkan untuk karyawan lain.`,
        existingOwner: {
          id: matchedOther.id,
          nik: matchedOther.nik,
          name: matchedOther.name,
          confidencePct,
        },
      });
    }

    db.prepare(`
      UPDATE employees
      SET face_descriptor = ?, face_photo = ?, face_enrolled_at = datetime('now')
      WHERE id = ?
    `).run(JSON.stringify(descriptor), photo || null, id);

    hotCache.invalidateTags(['employees', 'face', 'dashboard', 'bundle']);
    broadcastEvent('employee_updated', { action: 'FACE_ENROLLED', id });
    res.json({ ok: true });
  });

  router.delete('/employees/:id/face', requirePortalPermission('employees'), (req, res) => {
    const id = Number(req.params.id);
    const target = db.prepare('SELECT id, nik, system_role FROM employees WHERE id = ?').get(id);
    if (!target) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    if (isSuperAdminUser(target) && !isSuperAdminUser(req.authUser)) {
      return res.status(403).json({ error: 'Data akun ini tidak dapat diubah.' });
    }
    db.prepare(`
      UPDATE employees SET face_descriptor = NULL, face_photo = NULL, face_enrolled_at = NULL WHERE id = ?
    `).run(id);
    hotCache.invalidateTags(['employees', 'face', 'dashboard', 'bundle']);
    broadcastEvent('employee_updated', { action: 'FACE_REMOVED', id });
    res.json({ ok: true });
  });

  // --- Quick Employee List & Auth ---
  router.get('/employees/quick-list', requireAuthOrKiosk, (req, res) => {
    cachedJson(req, res, { key: 'employees:quick', ttlMs: 30000, tags: ['employees'] }, () => {
      return db
        .prepare(`
          SELECT e.id, e.nik, e.name, e.email, e.department, e.role, e.avatar_color,
                 e.gender, e.leave_quota, e.is_terminal_admin, e.attendance_mode, e.location_id,
                 e.face_photo, e.face_enrolled_at,
                 CASE WHEN e.face_descriptor IS NOT NULL THEN 1 ELSE 0 END as face_enrolled,
                 s.name as shift_name, COALESCE(s.category, 'Umum') as shift_category, s.start_time, s.end_time, s.grace_minutes, s.is_flexible, s.required_work_minutes, s.work_days,
                 s.work_days_mask, s.holiday_work, s.rules_json,
                 l.name as location_name, l.lat as location_lat, l.lng as location_lng, l.radius_meters as location_radius
          FROM employees e
          JOIN shifts s ON s.id = e.shift_id
          LEFT JOIN locations l ON l.id = e.location_id
          WHERE e.status = 'active'
          ORDER BY e.id ASC
        `)
        .all()
        .map((e) => ({
          ...e,
          ...hydrateShiftFields(e),
          attendance_mode: e.attendance_mode || 'TERMINAL_FACE',
          is_terminal_admin: Boolean(e.is_terminal_admin),
          face_enrolled: Boolean(e.face_enrolled),
        }));
    });
  });

  router.post('/auth/login', (req, res) => {
    const { identifier, pin, requirePortalRole = false } = req.body || {};
    if (!identifier || !pin) {
      return res.status(400).json({ error: 'NIK/Email dan PIN wajib diisi' });
    }
    const cleanId = String(identifier).trim().toLowerCase();
    const rate = checkLoginRateLimit(req, cleanId);
    if (rate.blocked) {
      return res.status(429).json({
        error: `Akun dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${Math.ceil(rate.retrySec / 60)} menit.`,
      });
    }
    const emp = db
      .prepare(`
        SELECT e.*, s.name as shift_name, s.code as shift_code, s.start_time, s.end_time, s.grace_minutes,
               s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json,
               l.name as location_name, l.lat as location_lat, l.lng as location_lng, l.radius_meters as location_radius
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        LEFT JOIN locations l ON l.id = e.location_id
        WHERE (LOWER(e.nik) = ? OR LOWER(e.email) = ?) AND e.status = 'active'
      `)
      .get(cleanId, cleanId);

    if (!emp || !verifyPin(pin, emp.pin)) {
      recordLoginFailure(req, cleanId);
      writeAuditLog({
        actor: emp ? { id: emp.id, nik: emp.nik, name: emp.name } : { id: null, nik: cleanId, name: 'Unknown' },
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: cleanId,
        summary: `Login gagal untuk "${cleanId}"`,
        ip: getClientIp(req),
      });
      return res.status(401).json({ error: 'NIK/Email atau PIN tidak sesuai' });
    }

    clearLoginFailures(req, cleanId);
    const sysRole = isSuperAdminUser(emp) ? 'SUPER_ADMIN' : (emp.system_role || 'USER');
    if (requirePortalRole && !canOpenPortal({ ...emp, system_role: sysRole })) {
      return res.status(403).json({
        error: 'Akun Anda belum diberikan hak akses Portal.',
      });
    }

    const token = signAuthToken(
      { id: emp.id, nik: emp.nik, system_role: sysRole },
      getRawSetting('auth_secret', 'pkg-fallback-secret')
    );

    const { pin: _hidden, face_descriptor: fd, ...safeEmp } = emp;
    res.json({
      token,
      employee: serializeEmployeeSelf({ ...safeEmp, face_enrolled: Boolean(fd) }),
    });
  });

  router.post('/auth/login-face', (req, res) => {
    const rate = checkLoginRateLimit(req, 'face_login');
    if (rate.blocked) {
      return res.status(429).json({
        error: `Terlalu banyak percobaan login wajah gagal. Coba lagi dalam ${Math.ceil(rate.retrySec / 60)} menit.`,
      });
    }
    const { descriptor, requirePortalRole = false } = req.body || {};
    if (!Array.isArray(descriptor) || descriptor.length < 64) {
      return res.status(400).json({ error: 'Data biometrik wajah tidak valid.' });
    }

    const candidates = db
      .prepare(`
        SELECT e.*, s.name as shift_name, s.code as shift_code, s.start_time, s.end_time, s.grace_minutes,
               s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json,
               l.name as location_name, l.lat as location_lat, l.lng as location_lng, l.radius_meters as location_radius
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        LEFT JOIN locations l ON l.id = e.location_id
        WHERE e.status = 'active' AND e.face_descriptor IS NOT NULL
      `)
      .all();

    let bestMatch = null;
    let bestDist = Infinity;
    for (const row of candidates) {
      try {
        const desc = JSON.parse(row.face_descriptor);
        const dist = euclideanDistance(descriptor, desc);
        if (dist <= 0.52 && dist < bestDist) {
          bestDist = dist;
          bestMatch = row;
        }
      } catch {
        // ignore invalid json descriptor
      }
    }

    if (!bestMatch) {
      recordLoginFailure(req, 'face_login');
      return res.status(401).json({ error: 'Wajah tidak dikenali atau belum terdaftar.' });
    }

    clearLoginFailures(req, 'face_login');

    const sysRole = isSuperAdminUser(bestMatch) ? 'SUPER_ADMIN' : (bestMatch.system_role || 'USER');
    if (requirePortalRole && !canOpenPortal({ ...bestMatch, system_role: sysRole })) {
      return res.status(403).json({
        error: `${bestMatch.name} (${bestMatch.nik}) belum memiliki hak akses Portal.`,
      });
    }

    const token = signAuthToken(
      { id: bestMatch.id, nik: bestMatch.nik, system_role: sysRole },
      getRawSetting('auth_secret', 'pkg-fallback-secret')
    );

    const confidencePct = Number(Math.max(60, Math.min(99.8, (1 - bestDist) * 125)).toFixed(1));
    const { pin: _hidden, face_descriptor: _fd, ...safeEmp } = bestMatch;
    return res.json({
      token,
      confidencePct,
      employee: serializeEmployeeSelf({ ...safeEmp, face_enrolled: true }),
    });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    rememberPortalBaseUrl(req);
    const emp = db
      .prepare(`
        SELECT e.*, s.name as shift_name, s.code as shift_code, s.start_time, s.end_time, s.grace_minutes,
               s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json,
               l.name as location_name, l.lat as location_lat, l.lng as location_lng, l.radius_meters as location_radius
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        LEFT JOIN locations l ON l.id = e.location_id
        WHERE e.id = ? AND e.status = 'active'
      `)
      .get(req.authUser.id);
    if (!emp) return res.status(401).json({ error: 'Akun tidak ditemukan' });
    const { pin: _hidden, face_descriptor: fd, ...safeEmp } = emp;
    res.json({
      employee: serializeEmployeeSelf({ ...safeEmp, face_enrolled: Boolean(fd) }),
    });
  });

  router.post('/auth/change-pin', requireAuth, (req, res) => {
    const { currentPin, newPin } = req.body || {};
    const cleanNew = String(newPin || '').trim();
    if (!currentPin || cleanNew.length < 4 || cleanNew.length > 12) {
      return res.status(400).json({ error: 'PIN baru wajib 4–12 karakter.' });
    }
    const row = db.prepare('SELECT id, pin FROM employees WHERE id = ?').get(req.authUser.id);
    if (!row || !verifyPin(currentPin, row.pin)) {
      return res.status(400).json({ error: 'PIN saat ini tidak sesuai.' });
    }
    db.prepare('UPDATE employees SET pin = ? WHERE id = ?').run(hashPin(cleanNew), req.authUser.id);
    audit(req, 'CHANGE_PIN', 'employee', req.authUser.id, `Karyawan ${req.authUser.nik} mengubah PIN pribadi`);
    hotCache.invalidateTags(['employees', 'bundle']);
    res.json({ ok: true, message: 'PIN pribadi berhasil diperbarui.' });
  });

  router.post('/auth/switch-role', requireAuth, (req, res) => {
    const role = String(req.body?.role || '').toUpperCase();
    if (!['SUPER_USER', 'EMPLOYEE'].includes(role)) {
      return res.status(400).json({ error: 'Role tidak valid.' });
    }
    if (!req.authUser.is_super_admin_account) {
      return res.status(403).json({ error: 'Akun ini tidak memiliki dual-role Portal.' });
    }
    if (role === 'EMPLOYEE' && !req.authUser.employee_can_access_portal) {
      return res.status(400).json({ error: 'Role Karyawan belum diberi izin akses Portal.' });
    }
    audit(
      req,
      'SWITCH_PORTAL_ROLE',
      'auth',
      req.authUser.nik,
      `${req.authUser.nik} (${req.authUser.name}) berpindah role Portal ke ${role === 'SUPER_USER' ? 'Super User' : 'Karyawan'}`
    );
    res.json({ ok: true, role });
  });

  function findActiveEmployee(employee_id, nik) {
    if (employee_id) {
      return db
        .prepare(`
          SELECT e.*, s.start_time, s.end_time, s.grace_minutes, s.name as shift_name,
                 s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json
          FROM employees e JOIN shifts s ON s.id = e.shift_id
          WHERE e.id = ? AND e.status = 'active'
        `)
        .get(Number(employee_id));
    }
    if (nik) {
      return db
        .prepare(`
          SELECT e.*, s.start_time, s.end_time, s.grace_minutes, s.name as shift_name,
                 s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json
          FROM employees e JOIN shifts s ON s.id = e.shift_id
          WHERE LOWER(e.nik) = ? AND e.status = 'active'
        `)
        .get(String(nik).trim().toLowerCase());
    }
    return null;
  }

  function getEmployeeShiftForDate(emp, dateStr) {
    const overrideRow = db
      .prepare(`
        SELECT o.shift_slot, o.is_off, s.id as shift_id, s.name as shift_name, s.start_time, s.end_time, s.grace_minutes,
               s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json, s.shift_tabs_json
        FROM shift_overrides o
        LEFT JOIN shifts s ON s.id = COALESCE(o.shift_id, ?)
        WHERE o.employee_id = ? AND o.date = ?
        LIMIT 1
      `)
      .get(emp.shift_id, emp.id, dateStr);
    const effective = applyShiftOverrideToRow(emp, overrideRow);
    return {
      effectiveEmp: effective,
      hydratedShift: hydrateShiftFields(effective),
    };
  }

  function executeClockForEmployee(emp, opts) {
    const {
      method = 'TERMINAL_FACE',
      selfie_in = null,
      face_confidence = 0,
      notes = null,
      locationLabel,
      distanceMeters = 0,
      lat = null,
      lng = null,
      gpsAccuracy = null,
      gpsGuardStatus = null,
      overtimeSource = 'TERMINAL_FACE',
    } = opts;

    const settings = getSettingsMap();
    const lockToShift = settings.lock_checkout_to_shift !== 'false';
    const minGapMins = Math.max(0, Number(settings.min_scan_gap_minutes ?? 30));

    const today = getTodayStr();
    const nowTime = getNowTimeStr();
    const nowMs = Date.now();
    const nowMins = parseHHMMToMinutes(nowTime.slice(0, 5));

    // Apply approved Shift Swap or Monthly Shift Schedule override for today if any
    const { effectiveEmp, hydratedShift } = getEmployeeShiftForDate(emp, today);
    const officeLoc = locationLabel || settings.office_name || 'Graha PKG, Jakarta Selatan';

    // Check any open (unclosed) attendance across ALL dates first
    const openRecord = db
      .prepare(`
        SELECT * FROM attendance
        WHERE employee_id = ? AND clock_in IS NOT NULL AND (clock_out IS NULL OR TRIM(clock_out) = '')
        ORDER BY date DESC, id DESC
        LIMIT 1
      `)
      .get(emp.id);

    if (openRecord) {
      const openInMs = parseDateAndTimeMs(openRecord.date, openRecord.clock_in);
      const elapsedMinutes = openInMs !== null ? Math.max(0, Math.floor((nowMs - openInMs) / 60000)) : 0;

      // 20-hour lock: blocks both clock-in and clock-out until confirmed by Admin/HR
      if (elapsedMinutes >= OVERDUE_LOCK_MINUTES) {
        const hrs = Math.floor(elapsedMinutes / 60);
        return {
          httpStatus: 423,
          body: {
            locked: true,
            overdueLock: true,
            error: `Akses absen terkunci: Anda belum absen pulang sejak ${openRecord.date} pukul ${openRecord.clock_in} (${hrs} jam lalu). Silakan konfirmasi ke Admin/HR terlebih dahulu.`,
          },
        };
      }

      if (elapsedMinutes < minGapMins) {
        return {
          httpStatus: 429,
          body: {
            locked: true,
            error: `Scan Masuk baru saja tercatat (${openRecord.clock_in}). Jeda minimal ke scan Pulang adalah ${minGapMins} menit.`,
          },
        };
      }

      // Resolve shift/roster rule for the date the shift STARTED (supports cross-midnight Shift 3)
      const { effectiveEmp: openEffectiveEmp, hydratedShift: openHydratedShift } =
        openRecord.date === today
          ? { effectiveEmp, hydratedShift }
          : getEmployeeShiftForDate(emp, openRecord.date);

      const openWeekday = new Date(`${openRecord.date}T00:00:00`).getDay();
      const openHolidayRow = db.prepare('SELECT date, name FROM holidays WHERE date = ?').get(openRecord.date);
      const openActiveWeekdays = new Set(parseWorkDaysMask(openHydratedShift.work_days_mask, openHydratedShift.work_days));
      const isOpenScheduledOff =
        Boolean(openEffectiveEmp.today_is_off) ||
        !openActiveWeekdays.has(openWeekday) ||
        (Boolean(openHolidayRow) && !openHydratedShift.holiday_work);

      const openRule = resolveRuleForWeekday(openHydratedShift.rules, openWeekday) || {
        is_flexible: openHydratedShift.is_flexible,
        start_time: openHydratedShift.start_time,
        end_time: openHydratedShift.end_time,
        grace_minutes: openHydratedShift.grace_minutes,
        duration_minutes: openHydratedShift.required_work_minutes,
      };
      const isOpenFlexible = Boolean(openRule.is_flexible);
      const openRequiredWorkMins = Math.max(30, Number(openRule.duration_minutes || 480));
      const openRuleStartTime = openRule.start_time || openEffectiveEmp.start_time || '08:30';
      const openRuleEndTime = openRule.end_time || openEffectiveEmp.end_time || '17:30';
      const openShiftStartMins = parseHHMMToMinutes(openRuleStartTime);
      const openShiftEndMins = parseHHMMToMinutes(openRuleEndTime);

      // Required work duration MUST be achieved before clocking out
      if (elapsedMinutes < openRequiredWorkMins) {
        const remMins = openRequiredWorkMins - elapsedMinutes;
        const targetOutDt = new Date((openInMs || nowMs) + openRequiredWorkMins * 60000);
        const targetOutHHMM = `${String(targetOutDt.getHours()).padStart(2, '0')}:${String(targetOutDt.getMinutes()).padStart(2, '0')}`;
        return {
          httpStatus: 403,
          body: {
            locked: true,
            durationIncomplete: true,
            error: `Durasi kerja belum tercapai (${formatDurationId(elapsedMinutes)} dari target ${formatDurationId(openRequiredWorkMins)}). Kurang ${formatDurationId(remMins)} lagi (pulang mulai pukul ${targetOutHHMM}).`,
          },
        };
      }

      const openDateMidnightMs = parseDateAndTimeMs(openRecord.date, '00:00:00');
      const crossesMidnight = openShiftEndMins <= openShiftStartMins;
      const expectedShiftEndMs =
        openDateMidnightMs !== null
          ? openDateMidnightMs + (openShiftEndMins + (crossesMidnight ? 1440 : 0)) * 60000
          : null;

      if (lockToShift && !isOpenFlexible && !isOpenScheduledOff && expectedShiftEndMs !== null && nowMs < expectedShiftEndMs) {
        return {
          httpStatus: 403,
          body: {
            locked: true,
            error: `Belum waktunya pulang. Jam pulang ${openEffectiveEmp.shift_name} adalah pukul ${openRuleEndTime}${crossesMidnight ? ' (lintas hari)' : ''}.`,
          },
        };
      }

      const workMinutes = Math.max(0, elapsedMinutes);
      const approvedOtMinutes = Number(
        db
          .prepare(
            `SELECT COALESCE(SUM(duration_minutes), 0) as total FROM overtime_logs WHERE employee_id = ? AND date = ? AND status = 'approved'`
          )
          .get(emp.id, openRecord.date)?.total || 0
      );

      db.prepare(`
        UPDATE attendance
        SET clock_out = ?, method_out = ?, location_out = ?, work_minutes = ?, overtime_minutes = ?,
            lat_out = COALESCE(?, lat_out), lng_out = COALESCE(?, lng_out),
            gps_accuracy = COALESCE(?, gps_accuracy), gps_guard_status = COALESCE(?, gps_guard_status),
            selfie_out = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        nowTime,
        method,
        officeLoc,
        workMinutes,
        approvedOtMinutes,
        lat,
        lng,
        gpsAccuracy,
        gpsGuardStatus,
        selfie_in || null,
        openRecord.id
      );

      const record = db
        .prepare(`
          SELECT a.*, e.nik, e.name, e.department, e.role, e.avatar_color, s.name as shift_name
          FROM attendance a
          JOIN employees e ON e.id = a.employee_id
          JOIN shifts s ON s.id = e.shift_id
          WHERE a.id = ?
        `)
        .get(openRecord.id);

      hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
      broadcastEvent('attendance_updated', { action: 'OUT', record });

      return {
        httpStatus: 200,
        body: {
          ok: true,
          action: 'OUT',
          punctualityTier: 'OUT',
          motivation: pickMotivation('OUT'),
          message: `Scan 2 (Pulang) tercatat pukul ${nowTime}. Total durasi ${Math.floor(workMinutes / 60)}j ${workMinutes % 60}m.${approvedOtMinutes > 0 ? ` Lembur disetujui ${approvedOtMinutes}m.` : ''}`,
          record,
        },
      };
    }

    const existing = db
      .prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?')
      .get(emp.id, today);

    if (existing && existing.clock_out) {
      return {
        httpStatus: 409,
        body: {
          error: `${emp.name} sudah menyelesaikan Absen Masuk (${existing.clock_in}) & Pulang (${existing.clock_out}) hari ini.`,
          record: existing,
        },
      };
    }

    const holidayRow = db.prepare('SELECT date, name FROM holidays WHERE date = ?').get(today);
    const activeWeekdays = new Set(parseWorkDaysMask(hydratedShift.work_days_mask, hydratedShift.work_days));
    const todayWeekday = new Date(`${today}T00:00:00`).getDay();
    const isScheduledOff =
      !activeWeekdays.has(todayWeekday) || (Boolean(holidayRow) && !hydratedShift.holiday_work);

    const todayRule = resolveRuleForWeekday(hydratedShift.rules, todayWeekday) || {
      is_flexible: hydratedShift.is_flexible,
      start_time: hydratedShift.start_time,
      end_time: hydratedShift.end_time,
      grace_minutes: hydratedShift.grace_minutes,
      duration_minutes: hydratedShift.required_work_minutes,
    };
    const isFlexible = Boolean(todayRule.is_flexible);
    const requiredWorkMins = Math.max(30, Number(todayRule.duration_minutes || 480));
    const ruleStartTime = todayRule.start_time || emp.start_time;
    const ruleGrace = Number(todayRule.grace_minutes ?? emp.grace_minutes ?? 15);

    const shiftStartMinutes = parseHHMMToMinutes(ruleStartTime);
    const lateMinutes =
      isFlexible || isScheduledOff ? 0 : Math.max(0, nowMins - (shiftStartMinutes + ruleGrace));
    const status = lateMinutes > 0 ? 'Terlambat' : 'Hadir';
    const approvedTodayOt = Number(
      db
        .prepare(
          `SELECT COALESCE(SUM(duration_minutes), 0) as total FROM overtime_logs WHERE employee_id = ? AND date = ? AND status = 'approved'`
        )
        .get(emp.id, today)?.total || 0
    );

    const info = db
      .prepare(`
        INSERT INTO attendance (
          employee_id, date, clock_in, work_mode, method_in, status,
          late_minutes, overtime_minutes, face_confidence, location_in, distance_meters,
          lat_in, lng_in, gps_accuracy, gps_guard_status, selfie_in, notes
        ) VALUES (?, ?, ?, 'WFO', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        emp.id,
        today,
        nowTime,
        method,
        status,
        lateMinutes,
        approvedTodayOt,
        Number(face_confidence || 0),
        officeLoc,
        Math.round(Number(distanceMeters || 0)),
        lat,
        lng,
        gpsAccuracy,
        gpsGuardStatus,
        selfie_in,
        notes
      );

    const record = db
      .prepare(`
        SELECT a.*, e.nik, e.name, e.department, e.role, e.avatar_color, s.name as shift_name
        FROM attendance a
        JOIN employees e ON e.id = a.employee_id
        JOIN shifts s ON s.id = e.shift_id
        WHERE a.id = ?
      `)
      .get(info.lastInsertRowid);

    hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
    broadcastEvent('attendance_updated', { action: 'IN', record });

    const tier = isFlexible
      ? 'FLEX_IN'
      : lateMinutes > 0
        ? 'LATE'
        : shiftStartMinutes - nowMins >= 15
          ? 'EARLY'
          : 'ON_TIME';

    const flexOutHHMM = formatMinutesToHHMM(nowMins + requiredWorkMins);
    const inMessage = isFlexible
      ? `Scan 1 (Masuk Fleksibel) pukul ${nowTime}. Target ${formatDurationId(requiredWorkMins)} (pulang pukul ${flexOutHHMM}).`
      : lateMinutes > 0
        ? `Scan 1 (Masuk) tercatat pukul ${nowTime}, terlambat ${lateMinutes} menit.`
        : `Scan 1 (Masuk) tepat waktu pukul ${nowTime}.`;

    return {
      httpStatus: 200,
      body: {
        ok: true,
        action: 'IN',
        punctualityTier: tier,
        motivation: pickMotivation(tier, requiredWorkMins),
        message: inMessage,
        record,
      },
    };
  }

  // --- AUTOMATIC Terminal Clock (Scan #1 = Masuk, Scan #2 = Pulang, Locked by Admin Time Windows) ---
  router.post('/attendance/clock', requireAuthOrKiosk, (req, res) => {
    const {
      employee_id,
      nik,
      method = 'TERMINAL_FACE',
      selfie_in = null,
      face_confidence = 0,
      notes = null,
    } = req.body || {};

    const emp = findActiveEmployee(employee_id, nik);
    if (!emp) {
      return res.status(404).json({ error: 'Karyawan tidak ditemukan atau non-aktif' });
    }
    if ((emp.attendance_mode || 'TERMINAL_FACE') === 'MOBILE_GPS') {
      return res.status(403).json({
        error: `${emp.name} diatur absen menggunakan GPS & Foto di HP (bukan Terminal Wajah).`,
      });
    }

    const termLabel = req.terminal
      ? `${req.terminal.location_name || req.terminal.name} [${req.terminal.terminal_code}]`
      : undefined;
    const result = executeClockForEmployee(emp, {
      method,
      selfie_in,
      face_confidence,
      notes,
      locationLabel: termLabel,
      overtimeSource: 'TERMINAL_FACE',
    });
    return res.status(result.httpStatus).json(result.body);
  });

  // --- Mobile GPS + Photo + Biometric Face Verification (Vermuk) Clock ---
  router.post('/attendance/mobile-gps', requireAuth, (req, res) => {
    const {
      employee_id,
      nik,
      lat,
      lng,
      accuracy,
      samples = [],
      clientSuspect = false,
      clientReasons = [],
      selfie_in,
      face_descriptor = null,
      notes = null,
    } = req.body || {};

    const emp = findActiveEmployee(employee_id, nik);
    if (!emp) {
      return res.status(404).json({ error: 'Karyawan tidak ditemukan atau non-aktif' });
    }
    const isHr = req.authUser.system_role === 'HR_ADMIN' || req.authUser.system_role === 'SUPER_ADMIN';
    if (req.authUser.id !== emp.id && !isHr) {
      return res.status(403).json({ error: 'Tidak dapat mengirim absen GPS atas nama karyawan lain.' });
    }
    const mode = emp.attendance_mode || 'TERMINAL_FACE';
    if (mode !== 'MOBILE_GPS' && mode !== 'BOTH') {
      return res.status(403).json({
        error: `${emp.name} hanya diizinkan absen via Terminal Wajah kantor.`,
      });
    }
    if (!selfie_in || !String(selfie_in).startsWith('data:image/')) {
      return res.status(400).json({ error: 'Foto selfie kamera langsung wajib disertakan.' });
    }

    const settings = getSettingsMap();

    // Biometric Face Verification (Vermuk) for Mobile GPS Clock
    let faceConfidence = 0;
    let faceGuardNote = '';
    if (emp.face_descriptor) {
      if (!Array.isArray(face_descriptor) || face_descriptor.length < 64) {
        return res.status(422).json({
          faceMismatch: true,
          error: 'Verifikasi wajah (Vermuk) wajib berhasil sebelum mengirim absen mobile.',
        });
      }
      try {
        const enrolledDesc = JSON.parse(emp.face_descriptor);
        const dist = euclideanDistance(face_descriptor, enrolledDesc);
        if (dist > 0.54) {
          audit(
            req,
            'MOBILE_FACE_MISMATCH',
            'attendance',
            emp.id,
            `Verifikasi wajah mobile gagal untuk ${emp.nik} (${emp.name}), jarak=${dist.toFixed(3)}`
          );
          return res.status(422).json({
            faceMismatch: true,
            error: 'Verifikasi wajah (Vermuk) gagal: wajah di kamera tidak cocok dengan data biometrik Anda.',
          });
        }
        faceConfidence = Number(Math.max(60, Math.min(99.8, (1 - dist) * 125)).toFixed(1));
        faceGuardNote = ` • Vermuk ${faceConfidence}%`;
      } catch {
        return res.status(500).json({ error: 'Data biometrik wajah karyawan rusak, hubungi Admin.' });
      }
    } else if (settings.require_mobile_face_enrollment === 'true') {
      return res.status(403).json({
        faceNotEnrolled: true,
        error: 'Wajah Anda belum terdaftar. Silakan daftarkan wajah di Terminal/Portal HR terlebih dahulu.',
      });
    } else {
      faceGuardNote = Array.isArray(face_descriptor) && face_descriptor.length >= 64
        ? ' • Wajah terdeteksi (belum enroll)'
        : '';
    }

    const today = getTodayStr();
    const nowMins = parseHHMMToMinutes(getNowTimeStr().slice(0, 5));
    const existingToday = db
      .prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?')
      .get(emp.id, today);

    const guard = verifyServerFakeGps({
      lat: Number(lat),
      lng: Number(lng),
      accuracy: Number(accuracy),
      samples,
      clientSuspect: Boolean(clientSuspect),
      clientReasons,
      existingToday,
      nowMins,
    });
    if (!guard.ok) {
      audit(
        req,
        'FAKE_GPS_BLOCKED',
        'attendance',
        emp.id,
        `Ditolak Anti-Fake GPS untuk ${emp.nik}: ${guard.reasons.join('; ')}`
      );
      return res.status(422).json({
        fakeGpsDetected: true,
        error: `Ditolak sistem Anti-Fake GPS: ${guard.reasons[0]}`,
        reasons: guard.reasons,
      });
    }

    const workLoc = resolveEmployeeLocation(emp, settings);
    const distMeters = haversineMeters(Number(lat), Number(lng), Number(workLoc.lat), Number(workLoc.lng));
    const maxRadius = Math.max(20, Number(workLoc.radius_meters || 150));

    if (distMeters > maxRadius) {
      return res.status(403).json({
        outOfRange: true,
        distanceMeters: Math.round(distMeters),
        radiusMeters: maxRadius,
        error: `Anda berada ${Math.round(distMeters)}m dari ${workLoc.name} (maksimal radius ${maxRadius}m).`,
      });
    }

    const result = executeClockForEmployee(emp, {
      method: emp.face_descriptor ? 'MOBILE_GPS_FACE' : 'MOBILE_GPS_PHOTO',
      selfie_in,
      face_confidence: faceConfidence,
      notes: notes || `GPS Verified (±${Math.round(Number(accuracy))}m) • Jarak ${Math.round(distMeters)}m${faceGuardNote}`,
      locationLabel: `${workLoc.name} (${Math.round(distMeters)}m)`,
      distanceMeters: distMeters,
      lat: Number(lat),
      lng: Number(lng),
      gpsAccuracy: Math.round(Number(accuracy)),
      gpsGuardStatus: emp.face_descriptor ? 'VERIFIED_GPS_FACE' : 'VERIFIED_GPS',
      overtimeSource: emp.face_descriptor ? 'MOBILE_GPS_FACE' : 'MOBILE_GPS_PHOTO',
    });
    return res.status(result.httpStatus).json({
      ...result.body,
      faceConfidence,
      distanceMeters: Math.round(distMeters),
      workLocation: workLoc,
    });
  });

  // --- Offline Attendance Queue Sync ---
  router.post('/attendance/sync', requireAuthOrKiosk, (req, res) => {
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.json({ ok: true, synced: 0, skipped: 0 });
    }
    const isHrOrKiosk =
      req.isKiosk ||
      (req.authUser && (isSuperAdminUser(req.authUser) || hasPortalPermission(req.authUser, 'attendance')));

    let synced = 0;
    let skipped = 0;

    db.exec('BEGIN');
    try {
      for (const raw of items.slice(0, 100)) {
        const empId = Number(raw?.employee_id || 0);
        const date = String(raw?.date || '').slice(0, 10);
        const time = String(raw?.time || '').slice(0, 8);
        if (!empId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}/.test(time)) {
          skipped++;
          continue;
        }
        if (!isHrOrKiosk && req.authUser?.id !== empId) {
          skipped++;
          continue;
        }
        const emp = findActiveEmployee(empId, null);
        if (!emp) {
          skipped++;
          continue;
        }
        const existing = db.prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?').get(empId, date);
        const normTime = time.length === 5 ? `${time}:00` : time;
        const workMode = ['WFO', 'WFH', 'DINAS'].includes(raw?.work_mode) ? raw.work_mode : 'WFO';
        const method = String(raw?.method || 'OFFLINE_SYNC');
        const loc = String(raw?.location || 'Offline Sync');
        const dist = Number(raw?.distance_meters || 0);

        if (!existing) {
          db.prepare(`
            INSERT INTO attendance (employee_id, date, clock_in, work_mode, method_in, status, location_in, distance_meters, notes)
            VALUES (?, ?, ?, ?, ?, 'Hadir', ?, ?, 'Disinkronkan dari antrean offline')
          `).run(empId, date, normTime, workMode, method, loc, dist);
          synced++;
        } else if (!existing.clock_out && existing.clock_in && normTime > existing.clock_in) {
          const workMins = Math.max(0, parseHHMMToMinutes(normTime.slice(0, 5)) - parseHHMMToMinutes(existing.clock_in.slice(0, 5)));
          db.prepare(`
            UPDATE attendance SET clock_out = ?, method_out = ?, location_out = ?, work_minutes = ?, updated_at = datetime('now')
            WHERE id = ?
          `).run(normTime, method, loc, workMins, existing.id);
          synced++;
        } else {
          skipped++;
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      return res.status(500).json({ error: err?.message || 'Gagal menyinkronkan antrean offline.' });
    }

    if (synced > 0) {
      hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
      broadcastEvent('attendance_updated', { action: 'OFFLINE_SYNC', synced });
      audit(req, 'OFFLINE_SYNC', 'attendance', '', `Sinkronisasi ${synced} data absensi dari antrean offline`);
    }
    res.json({ ok: true, synced, skipped });
  });

  // --- Complete Employee Bundle (Bulan Ini + Bulan Lalu + Lemburan + Cuti/Izin) ---
  router.get('/employee/bundle/:employeeId', requireAuth, (req, res) => {
    const empId = Number(req.params.employeeId);
    const requester = req.authUser;
    if (requester.id !== empId && !canOpenPortal(requester)) {
      return res.status(403).json({ error: 'Tidak diizinkan melihat data karyawan lain.' });
    }
    const today = getTodayStr();
    cachedJson(
      req,
      res,
      { key: `bundle:${empId}:${today}`, ttlMs: 15000, tags: ['bundle', 'attendance', 'overtime', 'requests', 'employees', 'settings', 'payroll'] },
      () => {
        const emp = db
          .prepare(`
            SELECT e.id, e.nik, e.name, e.email, e.department, e.department_id, e.role, e.shift_id, e.avatar_color,
                   e.phone, e.leave_quota, e.is_terminal_admin, e.system_role, e.job_level, e.supervisor_id,
                   sup.name as supervisor_name, sup.nik as supervisor_nik,
                   e.can_access_portal, e.portal_permissions,
                   COALESCE(e.payroll_type, 'BULANAN') as payroll_type, e.attendance_mode, e.location_id,
                   e.face_photo, e.face_enrolled_at, e.status,
                   CASE WHEN e.face_descriptor IS NOT NULL THEN 1 ELSE 0 END as face_enrolled,
                   s.name as shift_name, s.code as shift_code, s.start_time, s.end_time, s.grace_minutes,
                   s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json,
                   l.name as location_name, l.lat as location_lat, l.lng as location_lng, l.radius_meters as location_radius
            FROM employees e
            JOIN shifts s ON s.id = e.shift_id
            LEFT JOIN employees sup ON sup.id = e.supervisor_id
            LEFT JOIN locations l ON l.id = e.location_id
            WHERE e.id = ?
          `)
          .get(empId);

        if (!emp) return null;
        Object.assign(emp, hydrateShiftFields(emp));
        emp.attendance_mode = emp.attendance_mode || 'TERMINAL_FACE';
        emp.is_terminal_admin = Boolean(emp.is_terminal_admin);
        emp.face_enrolled = Boolean(emp.face_enrolled);

        const settingsMap = getSettingsMap();
        const workLocation = resolveEmployeeLocation(emp, settingsMap);
        const holidays = db.prepare('SELECT date, name FROM holidays ORDER BY date ASC').all();

        const todayRecord = db
          .prepare('SELECT * FROM attendance WHERE employee_id = ? AND date = ?')
          .get(empId, today);

        const openRow = db
          .prepare(`
            SELECT id, date, clock_in FROM attendance
            WHERE employee_id = ? AND clock_in IS NOT NULL AND (clock_out IS NULL OR TRIM(clock_out) = '')
            ORDER BY date DESC, id DESC LIMIT 1
          `)
          .get(empId);
        const openElapsed = openRow ? calcElapsedMinutesFromDateTime(openRow.date, openRow.clock_in) : 0;
        const unclosedLock = openRow
          ? {
              id: openRow.id,
              date: openRow.date,
              clock_in: openRow.clock_in,
              elapsed_minutes: openElapsed,
              is_locked_20h: openElapsed >= OVERDUE_LOCK_MINUTES,
            }
          : null;

        const activeOvertime = db
          .prepare(`SELECT * FROM overtime_logs WHERE employee_id = ? AND end_time IS NULL ORDER BY id DESC LIMIT 1`)
          .get(empId);

        // Fetch last 90 days so BOTH Bulan Ini and Bulan Lalu calendars are complete
        const history = db
          .prepare('SELECT * FROM attendance WHERE employee_id = ? ORDER BY date DESC LIMIT 90')
          .all(empId);

        const overtimeLogs = db
          .prepare('SELECT * FROM overtime_logs WHERE employee_id = ? ORDER BY date DESC, id DESC LIMIT 60')
          .all(empId);

        const requests = db
          .prepare('SELECT * FROM requests WHERE employee_id = ? ORDER BY id DESC LIMIT 60')
          .all(empId);

        const approvedLeaveDays = requests
          .filter((r) => r.type === 'Cuti Tahunan' && r.status === 'approved')
          .reduce((acc, r) => acc + (r.days_count || 1), 0);

        const monthMetrics = computeMonthMetricsForEmployee(emp, today.slice(0, 7));
        const leaveQuota = emp.leave_quota || 12;
        const totalOtMins = overtimeLogs.reduce((acc, o) => acc + (o.duration_minutes || 0), 0);
        const approvedOtMins = overtimeLogs
          .filter((o) => o.status === 'approved')
          .reduce((acc, o) => acc + (o.duration_minutes || 0), 0);

        const reqRank = JOB_RANK[emp.job_level || 'KARYAWAN'] || 1;
        const allActiveEmps = db
          .prepare("SELECT id, nik, name, department, role, job_level, supervisor_id, COALESCE(is_overtime_eligible, 1) as is_overtime_eligible FROM employees WHERE status = 'active' ORDER BY name ASC")
          .all()
          .map((x) => ({ ...x, is_overtime_eligible: Boolean(x.is_overtime_eligible) }));
        const teamEmployees = allActiveEmps.filter((other) => {
          if (other.id === empId) return false;
          if (other.supervisor_id === empId) return true;
          if (reqRank >= JOB_RANK.DIREKTUR_OPS && (JOB_RANK[other.job_level || 'KARYAWAN'] || 1) < reqRank) return true;
          if (emp.job_level === 'PIMPINAN_DEPT' && other.department === emp.department && (JOB_RANK[other.job_level || 'KARYAWAN'] || 1) < reqRank) return true;
          return false;
        });
        const subIds = teamEmployees.map((t) => t.id);
        const teamRequests =
          subIds.length > 0
            ? db
                .prepare(`
                  SELECT r.*, e.nik, e.name, e.department, e.role, e.avatar_color
                  FROM requests r
                  JOIN employees e ON e.id = r.employee_id
                  WHERE r.employee_id IN (${subIds.map(() => '?').join(',')})
                  ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.id DESC
                  LIMIT 60
                `)
                .all(...subIds)
            : [];

        const payslips = db
          .prepare("SELECT p.*, e.nik, e.name, e.department, e.role, e.job_level FROM payslips p JOIN employees e ON e.id = p.employee_id WHERE p.employee_id = ? AND p.status = 'published' ORDER BY p.month DESC LIMIT 24")
          .all(empId);

        const shiftSwaps = db
          .prepare(`
            SELECT sw.*,
                   req.name as requester_name, req.nik as requester_nik, req.department as requester_department,
                   tgt.name as target_name, tgt.nik as target_nik, tgt.department as target_department,
                   rs.name as requester_shift_name, (rs.start_time || '-' || rs.end_time) as requester_shift_time,
                   ts.name as target_shift_name, (ts.start_time || '-' || ts.end_time) as target_shift_time
            FROM shift_swaps sw
            JOIN employees req ON req.id = sw.requester_id
            JOIN employees tgt ON tgt.id = sw.target_employee_id
            JOIN shifts rs ON rs.id = sw.requester_shift_id
            JOIN shifts ts ON ts.id = sw.target_shift_id
            WHERE sw.requester_id = ? OR sw.target_employee_id = ?
            ORDER BY sw.id DESC LIMIT 40
          `)
          .all(empId, empId);

        const teamShiftSwaps =
          subIds.length > 0
            ? db
                .prepare(`
                  SELECT sw.*,
                         req.name as requester_name, req.nik as requester_nik, req.department as requester_department,
                         tgt.name as target_name, tgt.nik as target_nik, tgt.department as target_department,
                         rs.name as requester_shift_name, (rs.start_time || '-' || rs.end_time) as requester_shift_time,
                         ts.name as target_shift_name, (ts.start_time || '-' || ts.end_time) as target_shift_time
                  FROM shift_swaps sw
                  JOIN employees req ON req.id = sw.requester_id
                  JOIN employees tgt ON tgt.id = sw.target_employee_id
                  JOIN shifts rs ON rs.id = sw.requester_shift_id
                  JOIN shifts ts ON ts.id = sw.target_shift_id
                  WHERE sw.requester_id IN (${subIds.map(() => '?').join(',')})
                     OR sw.target_employee_id IN (${subIds.map(() => '?').join(',')})
                     OR sw.supervisor_id = ?
                  ORDER BY CASE WHEN sw.status IN ('pending_supervisor', 'pending_hr') THEN 0 ELSE 1 END, sw.id DESC
                  LIMIT 40
                `)
                .all(...subIds, ...subIds, empId)
            : [];

        const empShiftCatRow = db.prepare('SELECT COALESCE(category, \'Umum\') as category FROM shifts WHERE id = ?').get(emp.shift_id);
        const empShiftCategory = empShiftCatRow?.category || 'Umum';
        const swapCandidates = db
          .prepare(`
            SELECT e.id, e.nik, e.name, e.department, e.role, e.shift_id,
                   s.name as shift_name, s.start_time, s.end_time, COALESCE(s.category, 'Umum') as shift_category
            FROM employees e
            JOIN shifts s ON s.id = e.shift_id
            WHERE e.status = 'active' AND e.id != ? AND UPPER(e.nik) != 'A001'
              AND LOWER(COALESCE(s.category, 'Umum')) = LOWER(?)
            ORDER BY CASE WHEN e.shift_id != ? THEN 0 ELSE 1 END,
                     CASE WHEN e.department = ? THEN 0 ELSE 1 END,
                     e.name ASC
          `)
          .all(empId, empShiftCategory, emp.shift_id, emp.department);

        const selfSerialized = requester.id === empId ? serializeEmployeeSelf(emp) : serializeEmployeeForViewer(emp, requester);
        const announcements = db
          .prepare(`
            SELECT id, title, content, category, is_pinned, is_active, expires_at, created_by, created_at, updated_at
            FROM announcements
            WHERE is_active = 1 AND (expires_at IS NULL OR TRIM(expires_at) = '' OR expires_at >= ?)
            ORDER BY is_pinned DESC, id DESC
            LIMIT 10
          `)
          .all(today)
          .map((a) => ({ ...a, is_pinned: Boolean(a.is_pinned), is_active: Boolean(a.is_active) }));

        return {
          employee: selfSerialized,
          today,
          todayRecord: todayRecord || null,
          activeOvertime: activeOvertime || null,
          unclosedLock,
          history,
          overtimeLogs,
          requests,
          holidays,
          announcements,
          workLocation,
          settings: settingsMap,
          subordinatesCount: teamEmployees.length,
          teamEmployees,
          teamRequests,
          shiftSwaps,
          teamShiftSwaps,
          swapCandidates,
          payslips,
          summary: {
            presentDays: history.length,
            onTimeDays: history.filter((h) => h.status === 'Hadir').length,
            lateDays: history.filter((h) => h.status === 'Terlambat').length,
            totalWorkHours: Number((history.reduce((acc, h) => acc + (h.work_minutes || 0), 0) / 60).toFixed(1)),
            totalOvertimeHours: Number((totalOtMins / 60).toFixed(1)),
            approvedOvertimeHours: Number((approvedOtMins / 60).toFixed(1)),
            leaveQuota,
            leaveUsed: approvedLeaveDays + ((emp.payroll_type || 'BULANAN') === 'BULANAN' ? monthMetrics.alphaDays : 0),
            leaveRemaining: monthMetrics.leaveBalance,
          },
        };
      }
    );
  });

  // --- Dashboard (HR Portal) ---
  router.get('/dashboard', requireAuthOrKiosk, (req, res) => {
    const today = getTodayStr();
    cachedJson(
      req,
      res,
      { key: `dashboard:${today}`, ttlMs: 15000, tags: ['dashboard', 'attendance', 'employees', 'requests', 'overtime'] },
      () => {
        const totalEmployees = db.prepare(`SELECT COUNT(*) as c FROM employees WHERE status = 'active'`).get().c;
        const faceEnrolledCount = db
          .prepare(`SELECT COUNT(*) as c FROM employees WHERE status = 'active' AND face_descriptor IS NOT NULL`)
          .get().c;
        const todayRows = db
          .prepare(`
            SELECT a.*, e.nik, e.name, e.department, e.role, e.avatar_color, s.name as shift_name
            FROM attendance a
            JOIN employees e ON e.id = a.employee_id
            JOIN shifts s ON s.id = e.shift_id
            WHERE a.date = ?
            ORDER BY COALESCE(a.updated_at, a.created_at) DESC
          `)
          .all(today);

        const presentCount = todayRows.length;
        const lateCount = todayRows.filter((r) => r.status === 'Terlambat').length;
        const onTimeCount = todayRows.filter((r) => r.status === 'Hadir').length;
        const wfoCount = todayRows.filter((r) => r.work_mode === 'WFO').length;
        const wfhCount = todayRows.filter((r) => r.work_mode === 'WFH').length;
        const clockedOutCount = todayRows.filter((r) => Boolean(r.clock_out)).length;
        const pendingRequests = db.prepare(`SELECT COUNT(*) as c FROM requests WHERE status = 'pending'`).get().c;
        const pendingOvertime = db.prepare(`SELECT COUNT(*) as c FROM overtime_logs WHERE status = 'pending'`).get().c;
        const openUnclosedRows = db
          .prepare(
            `SELECT employee_id, date, clock_in FROM attendance WHERE clock_in IS NOT NULL AND (clock_out IS NULL OR TRIM(clock_out) = '')`
          )
          .all();
        const unclosedCount = openUnclosedRows.length;
        const openShifts = openUnclosedRows.map((r) => ({
          employee_id: r.employee_id,
          date: r.date,
          clock_in: r.clock_in,
          elapsed_minutes: calcElapsedMinutesFromDateTime(r.date, r.clock_in),
        }));
        const overdueLocks = openShifts.filter((r) => r.elapsed_minutes >= OVERDUE_LOCK_MINUTES);
        const overdueUnclosedCount = overdueLocks.length;

        const trend = db
          .prepare(`
            SELECT date,
                   COUNT(*) as total,
                   SUM(CASE WHEN status = 'Hadir' THEN 1 ELSE 0 END) as on_time,
                   SUM(CASE WHEN status = 'Terlambat' THEN 1 ELSE 0 END) as late
            FROM attendance
            GROUP BY date
            ORDER BY date DESC
            LIMIT 7
          `)
          .all()
          .reverse();

        const departments = db
          .prepare(`
            SELECT e.department, COUNT(e.id) as total, COUNT(a.id) as present
            FROM employees e
            LEFT JOIN attendance a ON a.employee_id = e.id AND a.date = ?
            WHERE e.status = 'active'
            GROUP BY e.department
            ORDER BY total DESC
          `)
          .all(today);

        return {
          date: today,
          kpi: {
            totalEmployees,
            presentCount,
            absentCount: Math.max(0, totalEmployees - presentCount),
            onTimeCount,
            lateCount,
            wfoCount,
            wfhCount,
            clockedOutCount,
            pendingRequests,
            pendingOvertime,
            unclosedCount,
            overdueUnclosedCount,
            faceEnrolledCount,
            attendanceRate: totalEmployees > 0 ? Math.round((presentCount / totalEmployees) * 100) : 0,
          },
          recentFeed: todayRows.slice(0, 12),
          openShifts,
          overdueLocks,
          trend,
          departments,
        };
      }
    );
  });

  // Face Verification Audit for an attendance record
  router.get('/attendance/:id/face-check', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare(`
        SELECT a.*, e.nik, e.name, e.department, e.role, e.avatar_color,
               e.face_photo as registered_face_photo, e.face_descriptor as registered_face_descriptor
        FROM attendance a
        JOIN employees e ON e.id = a.employee_id
        WHERE a.id = ?
      `)
      .get(id);
    if (!row) return res.status(404).json({ error: 'Data absensi tidak ditemukan' });
    const { registered_face_descriptor, ...rest } = row;
    res.json({
      record: rest,
      registeredDescriptor: registered_face_descriptor ? JSON.parse(registered_face_descriptor) : null,
    });
  });

  // --- Attendance List ---
  function buildAttendanceFilters(query = {}) {
    const {
      date,
      start_date,
      end_date,
      employee_id,
      department,
      status,
      method,
      work_mode,
      clock_out_state,
      search,
    } = query;
    const conditions = ['1=1'];
    const params = [];

    if (date) {
      conditions.push('a.date = ?');
      params.push(String(date));
    }
    if (start_date) {
      conditions.push('a.date >= ?');
      params.push(String(start_date));
    }
    if (end_date) {
      conditions.push('a.date <= ?');
      params.push(String(end_date));
    }
    if (employee_id) {
      conditions.push('a.employee_id = ?');
      params.push(Number(employee_id));
    }
    if (department && department !== 'ALL') {
      conditions.push('e.department = ?');
      params.push(String(department));
    }
    if (status && status !== 'ALL') {
      conditions.push('a.status = ?');
      params.push(String(status));
    }
    if (method && method !== 'ALL') {
      conditions.push('a.method_in = ?');
      params.push(String(method));
    }
    if (work_mode && work_mode !== 'ALL') {
      conditions.push('a.work_mode = ?');
      params.push(String(work_mode));
    }
    if (clock_out_state === 'OPEN') {
      conditions.push('a.clock_out IS NULL');
    } else if (clock_out_state === 'CLOSED') {
      conditions.push('a.clock_out IS NOT NULL');
    }
    if (search && String(search).trim()) {
      conditions.push('(LOWER(e.name) LIKE ? OR LOWER(e.nik) LIKE ? OR LOWER(e.department) LIKE ?)');
      const q = `%${String(search).trim().toLowerCase()}%`;
      params.push(q, q, q);
    }

    return { whereSql: conditions.join(' AND '), params };
  }

  router.get('/attendance', requireAuthOrKiosk, (req, res) => {
    const {
      date,
      start_date,
      end_date,
      employee_id,
      department,
      status,
      method,
      work_mode,
      clock_out_state,
      search,
      limit = '150',
      paginated,
      page = '1',
      pageSize = '25',
    } = req.query;
    const isPaginated = paginated === '1' || paginated === 'true';
    const cleanPageSize = Math.min(100, Math.max(10, Number(pageSize) || 25));
    const requestedPage = Math.max(1, Number(page) || 1);

    const cacheKey = isPaginated
      ? `att:p:${date || ''}:${start_date || ''}:${end_date || ''}:${employee_id || ''}:${department || 'all'}:${status || 'all'}:${method || 'all'}:${work_mode || 'all'}:${clock_out_state || 'all'}:${search || ''}:${requestedPage}:${cleanPageSize}`
      : `att:${date || ''}:${start_date || ''}:${end_date || ''}:${employee_id || ''}:${department || 'all'}:${status || 'all'}:${method || 'all'}:${work_mode || 'all'}:${clock_out_state || 'all'}:${search || ''}:${limit}`;

    cachedJson(req, res, { key: cacheKey, ttlMs: 15000, tags: ['attendance'] }, () => {
      const { whereSql, params } = buildAttendanceFilters(req.query);

      if (isPaginated) {
        const agg = db
          .prepare(`
            SELECT
              COUNT(*) as total,
              COALESCE(SUM(CASE WHEN a.status = 'Terlambat' THEN 1 ELSE 0 END), 0) as lateCount,
              COALESCE(SUM(CASE WHEN a.clock_out IS NULL THEN 1 ELSE 0 END), 0) as openCount
            FROM attendance a
            JOIN employees e ON e.id = a.employee_id
            WHERE ${whereSql}
          `)
          .get(...params);

        const total = Number(agg?.total || 0);
        const totalPages = Math.max(1, Math.ceil(total / cleanPageSize));
        const safePage = Math.min(requestedPage, totalPages);
        const offset = (safePage - 1) * cleanPageSize;

        const rows = db
          .prepare(`
            SELECT a.*, e.nik, e.name, e.department, e.role, e.avatar_color, s.name as shift_name
            FROM attendance a
            JOIN employees e ON e.id = a.employee_id
            JOIN shifts s ON s.id = e.shift_id
            WHERE ${whereSql}
            ORDER BY a.date DESC, a.clock_in DESC, a.id DESC
            LIMIT ? OFFSET ?
          `)
          .all(...params, cleanPageSize, offset);

        return {
          rows,
          total,
          page: safePage,
          pageSize: cleanPageSize,
          totalPages,
          stats: {
            lateCount: Number(agg?.lateCount || 0),
            openCount: Number(agg?.openCount || 0),
          },
        };
      }

      const sql = `
        SELECT a.*, e.nik, e.name, e.department, e.role, e.avatar_color, s.name as shift_name
        FROM attendance a
        JOIN employees e ON e.id = a.employee_id
        JOIN shifts s ON s.id = e.shift_id
        WHERE ${whereSql}
        ORDER BY a.date DESC, a.clock_in DESC
        LIMIT ?
      `;
      params.push(Math.min(500, Number(limit) || 150));
      return db.prepare(sql).all(...params);
    });
  });

  router.post('/attendance/manual', requirePortalPermission('attendance'), (req, res) => {
    const { employee_id, date, clock_in, clock_out = null, status = 'Hadir', work_mode = 'WFO', notes = 'Input manual HR' } = req.body || {};
    if (!employee_id || !date) return res.status(400).json({ error: 'Karyawan dan tanggal wajib diisi' });
    let workMinutes = 0;
    if (clock_in && clock_out) {
      workMinutes = Math.max(0, parseHHMMToMinutes(clock_out.slice(0, 5)) - parseHHMMToMinutes(clock_in.slice(0, 5)));
    }
    db.prepare(`
      INSERT INTO attendance (employee_id, date, clock_in, clock_out, work_mode, method_in, status, work_minutes, location_in, notes)
      VALUES (?, ?, ?, ?, ?, 'MANUAL_HR', ?, ?, 'Input Manual HR', ?)
      ON CONFLICT(employee_id, date) DO UPDATE SET
        clock_in = excluded.clock_in,
        clock_out = excluded.clock_out,
        work_mode = excluded.work_mode,
        status = excluded.status,
        work_minutes = excluded.work_minutes,
        notes = excluded.notes,
        updated_at = datetime('now')
    `).run(Number(employee_id), date, clock_in || null, clock_out || null, work_mode, status, workMinutes, notes);

    audit(req, 'MANUAL_ATTENDANCE', 'attendance', `${employee_id}:${date}`, `Input absensi manual untuk karyawan #${employee_id} tanggal ${date} (${status})`, null, { clock_in, clock_out, status, work_mode, notes });
    hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
    broadcastEvent('attendance_updated', { action: 'MANUAL', employee_id, date });
    res.status(201).json({ ok: true });
  });

  router.patch('/attendance/:id', (req, res, next) => {
    requireAuth(req, res, () => {
      if (hasPortalPermission(req.authUser, 'attendance') || hasSuperPermission(req.authUser, 'attendance_testing')) {
        return next();
      }
      return res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki izin mengubah absensi.' });
    });
  }, (req, res) => {
    const id = Number(req.params.id);
    const { clock_in, clock_out, status, work_mode, notes } = req.body || {};
    const existing = db.prepare('SELECT * FROM attendance WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Data absensi tidak ditemukan' });

    const newIn = clock_in === '' ? null : (clock_in !== undefined ? clock_in : existing.clock_in);
    const newOut = clock_out === '' ? null : (clock_out !== undefined ? clock_out : existing.clock_out);
    let workMinutes = 0;
    if (newIn && newOut) {
      workMinutes = Math.max(0, parseHHMMToMinutes(newOut.slice(0, 5)) - parseHHMMToMinutes(newIn.slice(0, 5)));
    }

    db.prepare(`
      UPDATE attendance
      SET clock_in = ?, clock_out = ?, status = ?, work_mode = ?, work_minutes = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(newIn, newOut, status ?? existing.status, work_mode ?? existing.work_mode, workMinutes, notes ?? existing.notes, id);

    audit(
      req,
      'EDIT_ATTENDANCE',
      'attendance',
      id,
      `Koreksi absensi #${id} (tgl ${existing.date})`,
      { clock_in: existing.clock_in, clock_out: existing.clock_out, status: existing.status, work_mode: existing.work_mode },
      { clock_in: newIn, clock_out: newOut, status: status ?? existing.status, work_mode: work_mode ?? existing.work_mode }
    );
    hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
    broadcastEvent('attendance_updated', { action: 'EDIT', id });
    res.json({ ok: true });
  });

  // --- Unclosed Attendance (>20h Lock & Open Shifts) ---
  router.get('/attendance/unclosed', requireHrAdmin, (req, res) => {
    const nowMs = Date.now();
    const rows = db
      .prepare(`
        SELECT a.*, e.nik, e.name, e.department, e.role, e.avatar_color,
               s.name as shift_name, s.start_time, s.end_time, s.grace_minutes,
               s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json
        FROM attendance a
        JOIN employees e ON e.id = a.employee_id
        JOIN shifts s ON s.id = e.shift_id
        WHERE a.clock_in IS NOT NULL AND (a.clock_out IS NULL OR TRIM(a.clock_out) = '')
        ORDER BY a.date ASC, a.clock_in ASC
      `)
      .all();

    const mapped = rows
      .map((r) => {
        const hydrated = hydrateShiftFields(r);
        const wd = new Date(`${r.date}T00:00:00`).getDay();
        const rule = resolveRuleForWeekday(hydrated.rules, wd);
        const reqMins = Math.max(30, Number(rule?.duration_minutes ?? hydrated.required_work_minutes ?? 480));
        const elapsed = calcElapsedMinutesFromDateTime(r.date, r.clock_in, nowMs);
        return {
          ...r,
          required_work_minutes: reqMins,
          elapsed_minutes: elapsed,
          overdue_hours: Number((elapsed / 60).toFixed(1)),
          is_locked_20h: elapsed >= OVERDUE_LOCK_MINUTES,
        };
      })
      .sort((a, b) => Number(b.is_locked_20h) - Number(a.is_locked_20h) || b.elapsed_minutes - a.elapsed_minutes);

    res.json(mapped);
  });

  router.post('/attendance/:id/resolve-unclosed', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const { clock_out, status, notes } = req.body || {};
    const existing = db.prepare('SELECT * FROM attendance WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Data absensi tidak ditemukan' });
    if (!clock_out || !String(clock_out).trim()) {
      return res.status(400).json({ error: 'Jam pulang konfirmasi wajib diisi (contoh: 17:30)' });
    }

    const cleanOut = String(clock_out).trim().length === 5 ? `${String(clock_out).trim()}:00` : String(clock_out).trim();
    const workMinutes = calcWorkMinutesBetween(existing.clock_in, cleanOut);
    const approver = req.authUser?.name ? `${req.authUser.name} (${req.authUser.nik})` : 'Admin HR';
    const noteText = notes && String(notes).trim()
      ? `${String(notes).trim()} [Konfirmasi Admin: ${approver}]`
      : `Konfirmasi absen pulang oleh ${approver}`;

    db.prepare(`
      UPDATE attendance
      SET clock_out = ?, method_out = 'ADMIN_CONFIRM', location_out = COALESCE(location_out, location_in),
          work_minutes = ?, status = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(cleanOut, workMinutes, status || existing.status || 'Hadir', noteText, id);

    syncAttendanceOvertimeMinutes(existing.employee_id, existing.date);
    hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
    broadcastEvent('attendance_updated', { action: 'RESOLVE_UNCLOSED', id });
    res.json({ ok: true });
  });

  router.delete('/attendance/:id', requireSuperPermission('attendance_testing'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM attendance WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Data absensi tidak ditemukan' });

    db.prepare('DELETE FROM attendance WHERE id = ?').run(id);
    hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
    broadcastEvent('attendance_updated', { action: 'DELETE', id });
    res.json({ ok: true });
  });

  // --- Employee Monthly Calendar Detail (Klik Nama di Rekap Bulanan) ---
  router.get('/attendance/employee-calendar', requireHrAdmin, (req, res) => {
    const empId = Number(req.query.employee_id || 0);
    const today = getTodayStr();
    const monthParam = String(req.query.month || '').slice(0, 7);
    const targetMonth = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
    if (!empId) return res.status(400).json({ error: 'employee_id wajib diisi.' });

    const emp = db
      .prepare(`
        SELECT e.id, e.nik, e.name, e.department, e.role, e.avatar_color, e.face_photo, e.leave_quota,
               s.name as shift_name, s.start_time, s.end_time, s.is_flexible, s.required_work_minutes,
               s.work_days, s.work_days_mask, s.holiday_work, s.rules_json
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        WHERE e.id = ?
      `)
      .get(empId);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });

    const startDate = `${targetMonth}-01`;
    const [y, m] = targetMonth.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    const endDate = `${targetMonth}-${String(lastDay).padStart(2, '0')}`;

    const attendance = db
      .prepare('SELECT * FROM attendance WHERE employee_id = ? AND date >= ? AND date <= ? ORDER BY date ASC')
      .all(empId, startDate, endDate);

    const requests = db
      .prepare(`
        SELECT * FROM requests
        WHERE employee_id = ? AND status = 'approved'
          AND start_date <= ? AND end_date >= ?
        ORDER BY start_date ASC
      `)
      .all(empId, endDate, startDate);

    const overtimeLogs = db
      .prepare('SELECT * FROM overtime_logs WHERE employee_id = ? AND date >= ? AND date <= ? ORDER BY date ASC')
      .all(empId, startDate, endDate);

    const holidays = db
      .prepare('SELECT date, name FROM holidays WHERE date >= ? AND date <= ? ORDER BY date ASC')
      .all(startDate, endDate);

    const metrics = computeMonthMetricsForEmployee(emp, targetMonth);
    const workDaysMask = normalizeWorkDaysMask(emp.work_days_mask, emp.work_days || 5);

    res.json({
      employee: {
        id: emp.id,
        nik: emp.nik,
        name: emp.name,
        department: emp.department,
        role: emp.role,
        avatar_color: emp.avatar_color,
        face_photo: emp.face_photo,
        shift_name: emp.shift_name,
        start_time: emp.start_time,
        end_time: emp.end_time,
        is_flexible: Boolean(emp.is_flexible),
      },
      month: targetMonth,
      today,
      workDaysMask,
      holidayWork: Boolean(emp.holiday_work),
      holidays,
      attendance,
      requests,
      overtimeLogs,
      summary: metrics,
    });
  });

  router.get('/attendance/monthly-summary', requireHrAdmin, (req, res) => {
    const monthParam = String(req.query.month || '').slice(0, 7);
    const today = getTodayStr();
    const targetMonth = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
    const [yr, mo] = targetMonth.split('-').map(Number);
    const lastDayNum = new Date(yr, mo, 0).getDate();
    const monthStart = `${targetMonth}-01`;
    const monthLast = `${targetMonth}-${String(lastDayNum).padStart(2, '0')}`;
    const effectiveEnd = targetMonth === today.slice(0, 7) && today < monthLast ? today : monthLast;
    const deptFilter = req.query.department && req.query.department !== 'ALL' ? String(req.query.department) : null;
    const payrollFilter =
      req.query.payroll_type && ['BULANAN', 'HARIAN', 'BORONGAN'].includes(String(req.query.payroll_type))
        ? String(req.query.payroll_type)
        : null;

    const whereConds = ["e.status = 'active'"];
    const empParams = [];
    if (deptFilter) {
      whereConds.push('e.department = ?');
      empParams.push(deptFilter);
    }
    if (payrollFilter) {
      whereConds.push("COALESCE(e.payroll_type, 'BULANAN') = ?");
      empParams.push(payrollFilter);
    }

    const emps = db
      .prepare(`
        SELECT e.id, e.nik, e.name, e.department, e.role, e.job_level, e.leave_quota,
               COALESCE(e.payroll_type, 'BULANAN') as payroll_type,
               s.name as shift_name, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        WHERE ${whereConds.join(' AND ')}
        ORDER BY e.nik ASC
      `)
      .all(...empParams);

    const attRows = db
      .prepare(`
        SELECT employee_id, date, status, late_minutes, work_minutes
        FROM attendance
        WHERE date >= ? AND date <= ?
      `)
      .all(monthStart, monthLast);

    const otRows = db
      .prepare(`
        SELECT employee_id, SUM(duration_minutes) as total_ot
        FROM overtime_logs
        WHERE date >= ? AND date <= ? AND status = 'approved'
        GROUP BY employee_id
      `)
      .all(monthStart, monthLast);

    const reqRows = db
      .prepare(`
        SELECT employee_id, start_date, end_date
        FROM requests
        WHERE status = 'approved' AND start_date <= ? AND end_date >= ?
      `)
      .all(monthLast, monthStart);

    const attByEmp = new Map();
    for (const r of attRows) {
      if (!attByEmp.has(r.employee_id)) attByEmp.set(r.employee_id, []);
      attByEmp.get(r.employee_id).push(r);
    }
    const otMap = new Map(otRows.map((o) => [o.employee_id, Number(o.total_ot || 0)]));
    const reqByEmp = new Map();
    for (const r of reqRows) {
      if (!reqByEmp.has(r.employee_id)) reqByEmp.set(r.employee_id, []);
      reqByEmp.get(r.employee_id).push(r);
    }

    const summary = emps.map((emp) => {
      const list = attByEmp.get(emp.id) || [];
      let presentDays = 0;
      let onTimeDays = 0;
      let lateDays = 0;
      let totalLateMins = 0;
      let totalWorkMins = 0;
      const presentDates = new Set();

      for (const a of list) {
        if (a.status === 'Hadir' || a.status === 'Terlambat') {
          presentDays++;
          presentDates.add(a.date);
          if (a.status === 'Terlambat') {
            lateDays++;
            totalLateMins += Number(a.late_minutes || 0);
          } else {
            onTimeDays++;
          }
          totalWorkMins += Number(a.work_minutes || 0);
        }
      }

      const mask = normalizeWorkDaysMask(emp.work_days_mask, emp.work_days || 5);
      const expectedDays =
        effectiveEnd >= monthStart
          ? calcDaysInclusive(monthStart, effectiveEnd, mask, Boolean(emp.holiday_work))
          : 0;

      let leaveDays = 0;
      for (const rq of reqByEmp.get(emp.id) || []) {
        const s = rq.start_date > monthStart ? rq.start_date : monthStart;
        const e = rq.end_date < effectiveEnd ? rq.end_date : effectiveEnd;
        if (e >= s) {
          leaveDays += calcDaysInclusive(s, e, mask, Boolean(emp.holiday_work));
        }
      }

      const alphaDays = Math.max(0, expectedDays - presentDays - leaveDays);
      const totalCutiAll = Number(
        db
          .prepare("SELECT COALESCE(SUM(days_count), 0) as total FROM requests WHERE employee_id = ? AND type = 'Cuti Tahunan' AND status = 'approved'")
          .get(emp.id)?.total || 0
      );
      const quota = Number(emp.leave_quota ?? 12);
      const leaveBalance =
        (emp.payroll_type || 'BULANAN') === 'BULANAN' ? quota - totalCutiAll - alphaDays : quota - totalCutiAll;
      return {
        employee_id: emp.id,
        nik: emp.nik,
        name: emp.name,
        department: emp.department,
        role: emp.role,
        job_level: emp.job_level || 'KARYAWAN',
        payroll_type: emp.payroll_type || 'BULANAN',
        shift_name: emp.shift_name,
        present_days: presentDays,
        on_time_days: onTimeDays,
        late_days: lateDays,
        total_late_minutes: totalLateMins,
        total_work_minutes: totalWorkMins,
        approved_overtime_minutes: otMap.get(emp.id) || 0,
        leave_days: leaveDays,
        alpha_days: alphaDays,
        leave_quota: quota,
        leave_balance: leaveBalance,
      };
    });

    if (req.query.export === 'csv') {
      const headers = [
        'Bulan',
        'NIK',
        'Nama',
        'Departemen',
        'Jabatan',
        'Jenis Penggajian',
        'Shift',
        'Hadir (hari)',
        'Tepat Waktu (hari)',
        'Terlambat (hari)',
        'Total Terlambat (mnt)',
        'Total Kerja (jam)',
        'Lembur Disetujui (jam)',
        'Cuti/Izin (hari)',
        'Alpa (hari)',
      ];
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csvLines = [
        headers.join(','),
        ...summary.map((r) =>
          [
            targetMonth,
            r.nik,
            r.name,
            r.department,
            r.role,
            r.payroll_type || 'BULANAN',
            r.shift_name,
            r.present_days,
            r.on_time_days,
            r.late_days,
            r.total_late_minutes,
            (r.total_work_minutes / 60).toFixed(1),
            (r.approved_overtime_minutes / 60).toFixed(1),
            r.leave_days,
            r.alpha_days,
          ]
            .map(esc)
            .join(',')
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="rekap-bulanan-${targetMonth}.csv"`);
      return res.send('\uFEFF' + csvLines.join('\r\n'));
    }

    return res.json({ month: targetMonth, rows: summary });
  });

  router.get('/attendance/export', requirePortalPermission('attendance'), (req, res) => {
    const { whereSql, params } = buildAttendanceFilters(req.query);
    const rows = db
      .prepare(`
        SELECT a.date, e.nik, e.name, e.department, e.role, a.work_mode, a.clock_in, a.clock_out, a.status, a.late_minutes, a.work_minutes, a.overtime_minutes, a.method_in, a.face_confidence, a.location_in
        FROM attendance a JOIN employees e ON e.id = a.employee_id
        WHERE ${whereSql}
        ORDER BY a.date DESC, e.nik ASC LIMIT 3000
      `)
      .all(...params);

    const headers = ['Tanggal', 'NIK', 'Nama', 'Departemen', 'Jabatan', 'Mode', 'Jam Masuk', 'Jam Pulang', 'Status', 'Terlambat (mnt)', 'Durasi Kerja (mnt)', 'Lembur (mnt)', 'Metode', 'Akurasi Wajah (%)', 'Lokasi'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csvLines = [
      headers.join(','),
      ...rows.map((r) =>
        [r.date, r.nik, r.name, r.department, r.role, r.work_mode, r.clock_in || '-', r.clock_out || '-', r.status, r.late_minutes, r.work_minutes, r.overtime_minutes, r.method_in || '-', r.face_confidence || 0, r.location_in || '-']
          .map(esc)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rekap-absensi-${start_date || 'semua'}.csv"`);
    res.send('\uFEFF' + csvLines.join('\r\n'));
  });

  // --- Overtime Logs (Hanya Diinput oleh HR atau Atasan; khusus karyawan berhak lembur / SPL) ---
  router.get('/overtime/team-employees', requireSupervisorOrHr, (req, res) => {
    const reqUser = req.authUser;
    const reqRank = JOB_RANK[reqUser.job_level || 'KARYAWAN'] || 1;
    const all = db
      .prepare("SELECT id, nik, name, department, role, job_level, supervisor_id, avatar_color FROM employees WHERE status = 'active' AND COALESCE(is_overtime_eligible, 1) = 1 ORDER BY name ASC")
      .all();

    if (isSuperAdminUser(reqUser) || hasPortalPermission(reqUser, 'overtime')) {
      return res.json(all.filter((e) => e.id !== reqUser.id || isSuperAdminUser(reqUser)));
    }
    const filtered = all.filter((e) => {
      if (e.id === reqUser.id) return false;
      if (e.supervisor_id === reqUser.id) return true;
      if (reqUser.job_level === 'PIMPINAN_DEPT' && e.department === reqUser.department) {
        return (JOB_RANK[e.job_level || 'KARYAWAN'] || 1) < reqRank;
      }
      return false;
    });
    res.json(filtered);
  });

  router.get('/overtime', requireAuth, (req, res) => {
    const reqUser = req.authUser;
    const canSeePortalOt = isSuperAdminUser(reqUser) || hasPortalPermission(reqUser, 'overtime');
    const reqRank = JOB_RANK[reqUser.job_level || 'KARYAWAN'] || 1;
    const isSupervisor = reqRank >= JOB_RANK.PIMPINAN_DEPT || countSubordinates(reqUser.id) > 0;
    const { employee_id, status } = req.query;
    const scopedEmpId = canSeePortalOt ? employee_id : (isSupervisor ? (employee_id || '') : reqUser.id);
    const key = `ot:${reqUser.id}:${canSeePortalOt ? 'portal' : (isSupervisor ? 'sup' : 'self')}:${scopedEmpId || 'all'}:${status || 'all'}`;
    cachedJson(req, res, { key, ttlMs: 15000, tags: ['overtime'] }, () => {
      const conds = ['1=1'];
      const params = [];
      if (!canSeePortalOt && isSupervisor) {
        conds.push('(e.supervisor_id = ? OR e.department = ? OR o.employee_id = ?)');
        params.push(reqUser.id, reqUser.department, reqUser.id);
      }
      if (scopedEmpId) {
        conds.push('o.employee_id = ?');
        params.push(Number(scopedEmpId));
      }
      if (status && status !== 'ALL') {
        conds.push('o.status = ?');
        params.push(String(status));
      }
      return db
        .prepare(`
          SELECT o.*, e.nik, e.name, e.department, e.role, e.avatar_color
          FROM overtime_logs o
          JOIN employees e ON e.id = o.employee_id
          WHERE ${conds.join(' AND ')}
          ORDER BY CASE WHEN o.status = 'pending' THEN 0 ELSE 1 END, o.date DESC, o.id DESC
        `)
        .all(...params);
    });
  });

  function isAllowedToAssignOvertimeFor(requester, targetEmp) {
    if (!targetEmp) return false;
    if (isSuperAdminUser(requester) || hasPortalPermission(requester, 'overtime')) {
      return true;
    }
    if (targetEmp.supervisor_id === requester.id) return true;
    const reqRank = JOB_RANK[requester.job_level || 'KARYAWAN'] || 1;
    const tgtRank = JOB_RANK[targetEmp.job_level || 'KARYAWAN'] || 1;
    return requester.job_level === 'PIMPINAN_DEPT' && targetEmp.department === requester.department && tgtRank < reqRank;
  }

  router.post('/overtime', requireSupervisorOrHr, (req, res) => {
    const { employee_id, date, start_time, end_time, task_description, status } = req.body || {};
    if (!employee_id || !date || !start_time || !end_time || !task_description) {
      return res.status(400).json({ error: 'Semua field lembur wajib diisi' });
    }
    const targetEmp = db
      .prepare("SELECT id, nik, name, department, job_level, supervisor_id, COALESCE(is_overtime_eligible, 1) as is_overtime_eligible FROM employees WHERE id = ? AND status = 'active'")
      .get(Number(employee_id));
    if (!isAllowedToAssignOvertimeFor(req.authUser, targetEmp)) {
      return res.status(403).json({ error: 'Anda hanya dapat menginput lembur untuk karyawan di bawah koordinasi Anda.' });
    }
    if (!targetEmp.is_overtime_eligible) {
      return res.status(400).json({ error: `${targetEmp.name} tidak dicentang berhak menerima lembur (SPL) di Data Karyawan.` });
    }

    const canReview = isSuperAdminUser(req.authUser) || hasPortalPermission(req.authUser, 'overtime');
    // Atasan langsung mengajukan lembur => otomatis ter-approve!
    const initialStatus = status === 'pending' && canReview ? 'pending' : 'approved';
    const sourceLabel = canReview ? 'PORTAL_INPUT' : 'ATASAN_MOBILE';
    const submittedBy = `${req.authUser.name} (${req.authUser.job_level || 'Atasan'})`;
    const reviewedBy = initialStatus === 'approved' ? submittedBy : null;

    let duration = parseHHMMToMinutes(end_time.slice(0, 5)) - parseHHMMToMinutes(start_time.slice(0, 5));
    if (duration <= 0) duration += 1440;
    duration = Math.max(1, duration);

    const info = db
      .prepare(`
        INSERT INTO overtime_logs (employee_id, date, start_time, end_time, duration_minutes, task_description, source, status, submitted_by, reviewed_by, reviewed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${initialStatus === 'approved' ? "datetime('now')" : 'NULL'})
      `)
      .run(
        Number(employee_id),
        date,
        start_time,
        end_time,
        duration,
        String(task_description).trim(),
        sourceLabel,
        initialStatus,
        submittedBy,
        reviewedBy
      );

    syncAttendanceOvertimeMinutes(Number(employee_id), date);
    hotCache.invalidateTags(['overtime', 'attendance', 'dashboard', 'bundle']);
    broadcastEvent('overtime_updated', { action: 'CREATE', id: info.lastInsertRowid });
    res.status(201).json({ ok: true, id: info.lastInsertRowid, status: initialStatus });
  });

  // Multi-employee Overtime Batch Submission (Auto-Approved by Atasan)
  router.post('/overtime/batch', requireSupervisorOrHr, (req, res) => {
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal 1 karyawan lembur.' });
    }
    const canReview = isSuperAdminUser(req.authUser) || hasPortalPermission(req.authUser, 'overtime');
    const sourceLabel = canReview ? 'PORTAL_INPUT' : 'ATASAN_MOBILE';
    const submittedBy = `${req.authUser.name} (${req.authUser.job_level || 'Atasan'})`;

    const validated = [];
    for (const item of items) {
      const empId = Number(item.employee_id);
      if (!empId || !item.date || !item.start_time || !item.end_time || !String(item.task_description || '').trim()) {
        return res.status(400).json({ error: 'Semua karyawan yang dipilih wajib memiliki tanggal, jam mulai, jam selesai, dan uraian.' });
      }
      const targetEmp = db
        .prepare("SELECT id, nik, name, department, job_level, supervisor_id, COALESCE(is_overtime_eligible, 1) as is_overtime_eligible FROM employees WHERE id = ? AND status = 'active'")
        .get(empId);
      if (!isAllowedToAssignOvertimeFor(req.authUser, targetEmp)) {
        return res.status(403).json({ error: `Tidak berwenang menginput lembur untuk ${targetEmp?.name || empId}.` });
      }
      if (!targetEmp.is_overtime_eligible) {
        return res.status(400).json({ error: `${targetEmp.name} tidak berhak menerima lembur (SPL).` });
      }
      let duration = parseHHMMToMinutes(String(item.end_time).slice(0, 5)) - parseHHMMToMinutes(String(item.start_time).slice(0, 5));
      if (duration <= 0) duration += 1440;
      validated.push({
        employee_id: empId,
        date: String(item.date),
        start_time: String(item.start_time),
        end_time: String(item.end_time),
        duration: Math.max(1, duration),
        task_description: String(item.task_description).trim(),
      });
    }

    const ins = db.prepare(`
      INSERT INTO overtime_logs (employee_id, date, start_time, end_time, duration_minutes, task_description, source, status, submitted_by, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, datetime('now'))
    `);
    db.exec('BEGIN');
    try {
      for (const v of validated) {
        ins.run(v.employee_id, v.date, v.start_time, v.end_time, v.duration, v.task_description, sourceLabel, submittedBy, submittedBy);
        syncAttendanceOvertimeMinutes(v.employee_id, v.date);
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      return res.status(500).json({ error: err?.message || 'Gagal menyimpan data lembur tim' });
    }

    hotCache.invalidateTags(['overtime', 'attendance', 'dashboard', 'bundle']);
    broadcastEvent('overtime_updated', { action: 'BATCH_CREATE', count: validated.length });
    res.status(201).json({ ok: true, count: validated.length, status: 'approved' });
  });

  router.patch('/overtime/:id', requirePortalPermission('overtime'), (req, res) => {
    const id = Number(req.params.id);
    const { status, reviewed_by } = req.body || {};
    if (!['approved', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Status lembur tidak valid' });
    }
    const existing = db.prepare('SELECT employee_id, date FROM overtime_logs WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Data lembur tidak ditemukan' });

    const reviewer = reviewed_by || req.authUser?.name || 'HR Admin';
    db.prepare(`
      UPDATE overtime_logs SET status = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?
    `).run(status, reviewer, id);

    syncAttendanceOvertimeMinutes(existing.employee_id, existing.date);
    hotCache.invalidateTags(['overtime', 'attendance', 'dashboard', 'bundle']);
    broadcastEvent('overtime_updated', { action: 'REVIEW', id, status });
    res.json({ ok: true });
  });

  router.delete('/overtime/:id', requirePortalPermission('overtime'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT employee_id, date FROM overtime_logs WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Data lembur tidak ditemukan' });
    db.prepare('DELETE FROM overtime_logs WHERE id = ?').run(id);
    syncAttendanceOvertimeMinutes(existing.employee_id, existing.date);
    hotCache.invalidateTags(['overtime', 'attendance', 'dashboard', 'bundle']);
    broadcastEvent('overtime_updated', { action: 'DELETE', id });
    res.json({ ok: true });
  });

  // --- Master Departemen ---
  router.get('/departments', requireHrAdmin, (req, res) => {
    cachedJson(req, res, { key: 'departments:all', ttlMs: 30000, tags: ['departments', 'employees'] }, () => {
      return db
        .prepare(`
          SELECT d.*, e.name as head_name, e.nik as head_nik,
                 (SELECT COUNT(*) FROM employees emp WHERE (emp.department_id = d.id OR LOWER(emp.department) = LOWER(d.name)) AND emp.status = 'active') as employee_count
          FROM departments d
          LEFT JOIN employees e ON e.id = d.head_employee_id
          ORDER BY d.name ASC
        `)
        .all();
    });
  });

  router.post('/departments', requirePortalPermission('employees'), (req, res) => {
    const { name, code, description = '', head_employee_id = null } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) return res.status(400).json({ error: 'Nama departemen wajib diisi.' });
    const cleanCode = String(code || '').trim().toUpperCase() || cleanName.replace(/[^A-Za-z0-9]+/g, '').slice(0, 6).toUpperCase() || 'DEPT';
    try {
      const info = db
        .prepare('INSERT INTO departments (name, code, description, head_employee_id) VALUES (?, ?, ?, ?)')
        .run(cleanName, cleanCode, String(description || ''), head_employee_id ? Number(head_employee_id) : null);
      hotCache.invalidateTags(['departments', 'employees', 'bundle']);
      res.status(201).json({ ok: true, id: info.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'Departemen dengan nama tersebut sudah ada.' });
    }
  });

  router.patch('/departments/:id', requirePortalPermission('employees'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Departemen tidak ditemukan' });
    const { name, code, description, head_employee_id } = req.body || {};
    const nextName = name !== undefined && String(name).trim() ? String(name).trim() : existing.name;
    const nextCode = code !== undefined && String(code).trim() ? String(code).trim().toUpperCase() : existing.code;
    const nextHead = head_employee_id !== undefined ? (head_employee_id ? Number(head_employee_id) : null) : existing.head_employee_id;

    try {
      db.exec('BEGIN');
      db.prepare('UPDATE departments SET name = ?, code = ?, description = ?, head_employee_id = ? WHERE id = ?')
        .run(nextName, nextCode, description ?? existing.description, nextHead, id);
      if (nextName !== existing.name) {
        db.prepare('UPDATE employees SET department = ?, department_id = ? WHERE department_id = ? OR LOWER(department) = LOWER(?)')
          .run(nextName, id, id, existing.name);
      }
      if (nextHead) {
        db.prepare('UPDATE employees SET supervisor_id = ? WHERE (department_id = ? OR LOWER(department) = LOWER(?)) AND id != ? AND supervisor_id IS NULL')
          .run(nextHead, id, nextName, nextHead);
      }
      db.exec('COMMIT');
    } catch {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      return res.status(409).json({ error: 'Nama departemen sudah digunakan.' });
    }

    hotCache.invalidateTags(['departments', 'employees', 'bundle']);
    broadcastEvent('employee_updated', { action: 'DEPT_UPDATED', id });
    res.json({ ok: true });
  });

  router.delete('/departments/:id', requirePortalPermission('employees'), (req, res) => {
    const id = Number(req.params.id);
    const dept = db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
    if (!dept) return res.status(404).json({ error: 'Departemen tidak ditemukan' });
    const count = db.prepare("SELECT COUNT(*) as c FROM employees WHERE (department_id = ? OR LOWER(department) = LOWER(?)) AND status = 'active'").get(id, dept.name).c;
    if (count > 0) {
      return res.status(400).json({ error: `Masih ada ${count} karyawan aktif di departemen ini.` });
    }
    db.prepare('DELETE FROM departments WHERE id = ?').run(id);
    hotCache.invalidateTags(['departments', 'employees', 'bundle']);
    res.json({ ok: true });
  });

  // --- Portal Access & Permissions (Hanya Direktur & Super User A001; khusus karyawan berstatus Admin Terminal) ---
  router.get('/portal-access', requireDirectorOrSuperAdmin, (req, res) => {
    const viewerIsSuper = isSuperAdminUser(req.authUser);
    const rows = db
      .prepare(`
        SELECT id, nik, name, department, role, job_level, system_role, is_terminal_admin, can_access_portal, portal_permissions, super_permissions, avatar_color, status
        FROM employees
        WHERE status = 'active'
          AND (is_terminal_admin = 1 OR job_level IN ('DIREKTUR_UTAMA', 'DIREKTUR_OPS'))
        ORDER BY
          CASE WHEN job_level IN ('DIREKTUR_UTAMA', 'DIREKTUR_OPS') THEN 0 ELSE 1 END,
          id ASC
      `)
      .all();
    const mapped = rows
      .filter((e) => viewerIsSuper || !isSuperAdminUser(e))
      .map((e) => ({
        id: e.id,
        nik: e.nik,
        name: e.name,
        department: e.department,
        role: e.role,
        job_level: e.job_level || 'KARYAWAN',
        avatar_color: e.avatar_color,
        is_director: isDirectorUser(e) && !isSuperAdminUser(e),
        is_super_admin: isSuperAdminUser(e),
        can_access_portal: Boolean(e.can_access_portal),
        portal_permissions: parsePortalPermissions(e.portal_permissions),
        ...(viewerIsSuper && !isSuperAdminUser(e)
          ? { super_permissions: parseSuperPermissions(e.super_permissions) }
          : {}),
      }));
    res.json(mapped);
  });

  router.patch('/portal-access/:employeeId', requireDirectorOrSuperAdmin, (req, res) => {
    const empId = Number(req.params.employeeId);
    const target = db.prepare('SELECT * FROM employees WHERE id = ?').get(empId);
    if (!target) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    if (isSuperAdminUser(target) && !isSuperAdminUser(req.authUser)) {
      return res.status(403).json({ error: 'Tidak dapat mengubah hak akses karyawan ini.' });
    }
    if (isDirectorUser(target) && !isSuperAdminUser(req.authUser)) {
      return res.status(403).json({ error: 'Hanya Super User yang dapat mengatur hak akses Direktur.' });
    }
    if (!target.is_terminal_admin && !isSuperAdminUser(target) && !isDirectorUser(target)) {
      return res.status(400).json({ error: 'Centang Admin Terminal pada Data Karyawan terlebih dahulu sebelum memberi akses Portal.' });
    }
    const { can_access_portal, portal_permissions } = req.body || {};
    const nextAccess =
      can_access_portal !== undefined
        ? (can_access_portal ? 1 : 0)
        : (target.can_access_portal ? 1 : 0);
    const nextPerms =
      portal_permissions !== undefined
        ? parsePortalPermissions(portal_permissions)
        : parsePortalPermissions(target.portal_permissions);

    db.prepare('UPDATE employees SET can_access_portal = ?, portal_permissions = ? WHERE id = ?')
      .run(nextAccess, JSON.stringify(nextPerms), empId);

    audit(
      req,
      'UPDATE_PORTAL_ACCESS',
      'employee',
      empId,
      `Mengatur hak akses Portal ${target.nik} (${target.name}): akses=${nextAccess ? 'ON' : 'OFF'}`,
      { can_access_portal: Boolean(target.can_access_portal) },
      { can_access_portal: Boolean(nextAccess), portal_permissions: nextPerms }
    );
    hotCache.invalidateTags(['employees', 'bundle']);
    broadcastEvent('employee_updated', { action: 'PORTAL_ACCESS', id: empId });
    res.json({ ok: true });
  });

  // --- Otorisasi Fitur Khusus Super User (MUTLAK HANYA SUPER USER A001 — tidak dapat didelegasikan hak pemberi izinnya) ---
  router.get('/super-access', requireSuperAdmin, (_req, res) => {
    const rows = db
      .prepare(`
        SELECT id, nik, name, department, role, job_level, is_terminal_admin, can_access_portal, super_permissions, avatar_color
        FROM employees
        WHERE status = 'active'
          AND UPPER(nik) != 'A001'
          AND (
            job_level IN ('DIREKTUR_UTAMA', 'DIREKTUR_OPS')
            OR can_access_portal = 1
            OR is_terminal_admin = 1
          )
        ORDER BY
          CASE WHEN job_level IN ('DIREKTUR_UTAMA', 'DIREKTUR_OPS') THEN 0 ELSE 1 END,
          can_access_portal DESC,
          id ASC
      `)
      .all();
    res.json(
      rows.map((e) => ({
        id: e.id,
        nik: e.nik,
        name: e.name,
        department: e.department,
        role: e.role,
        job_level: e.job_level || 'KARYAWAN',
        avatar_color: e.avatar_color,
        is_director: isDirectorUser(e),
        can_access_portal: Boolean(e.can_access_portal),
        super_permissions: parseSuperPermissions(e.super_permissions),
      }))
    );
  });

  router.patch('/super-access/:employeeId', requireSuperAdmin, (req, res) => {
    const empId = Number(req.params.employeeId);
    const target = db.prepare('SELECT * FROM employees WHERE id = ?').get(empId);
    if (!target) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    if (isSuperAdminAccount(target)) {
      return res.status(400).json({ error: 'Akun Super User utama sudah memiliki seluruh hak akses secara permanen.' });
    }
    if (!target.can_access_portal) {
      return res.status(400).json({
        error: 'Akun ini belum memiliki akses buka Portal. Aktifkan terlebih dahulu pada tabel Akses & Role Portal di atas.',
      });
    }
    const { super_permissions } = req.body || {};
    const prevPerms = parseSuperPermissions(target.super_permissions);
    const nextPerms =
      super_permissions !== undefined ? parseSuperPermissions(super_permissions) : prevPerms;

    db.prepare('UPDATE employees SET super_permissions = ? WHERE id = ?')
      .run(JSON.stringify(nextPerms), empId);

    const enabledList = ALL_SUPER_PERMS.filter((k) => nextPerms[k]);
    audit(
      req,
      'UPDATE_SUPER_ACCESS',
      'employee',
      empId,
      `Mengatur otorisasi fitur Super User untuk ${target.nik} (${target.name}): ${enabledList.length ? enabledList.join(', ') : 'tidak ada'}`,
      { super_permissions: prevPerms },
      { super_permissions: nextPerms }
    );
    hotCache.invalidateTags(['employees', 'bundle']);
    broadcastEvent('employee_updated', { action: 'SUPER_ACCESS', id: empId });
    res.json({ ok: true, super_permissions: nextPerms });
  });

  // --- Employees CRUD ---
  router.get('/employees', requireHrAdmin, (req, res) => {
    const viewerIsSuper = isSuperAdminUser(req.authUser);
    const viewerCanSeePortalGrant = viewerIsSuper || isDirectorUser(req.authUser);
    const key = `employees:v2:${viewerIsSuper ? 'sa' : (viewerCanSeePortalGrant ? 'dir' : 'staff')}`;
    cachedJson(req, res, { key, ttlMs: 30000, tags: ['employees', 'departments'] }, () => {
      return db
        .prepare(`
          SELECT e.id, e.nik, e.name, e.email, e.department, e.department_id, e.role, e.shift_id,
                 e.avatar_color, e.phone, e.gender, e.leave_quota, e.is_terminal_admin,
                 COALESCE(e.is_overtime_eligible, 1) as is_overtime_eligible, e.system_role,
                 COALESCE(e.job_level, 'KARYAWAN') as job_level, e.supervisor_id,
                 sup.name as supervisor_name, sup.nik as supervisor_nik,
                 e.can_access_portal, e.portal_permissions,
                 COALESCE(e.payroll_type, 'BULANAN') as payroll_type, e.attendance_mode, e.location_id,
                 e.face_photo, e.face_enrolled_at, e.status,
                 CASE WHEN e.face_descriptor IS NOT NULL THEN 1 ELSE 0 END as face_enrolled,
                 s.name as shift_name, COALESCE(s.category, 'Umum') as shift_category, s.start_time, s.end_time, s.grace_minutes, s.is_flexible, s.required_work_minutes, s.work_days,
                 s.work_days_mask, s.holiday_work, s.rules_json,
                 l.name as location_name, l.lat as location_lat, l.lng as location_lng, l.radius_meters as location_radius
          FROM employees e
          JOIN shifts s ON s.id = e.shift_id
          LEFT JOIN employees sup ON sup.id = e.supervisor_id
          LEFT JOIN locations l ON l.id = e.location_id
          ORDER BY e.id ASC
        `)
        .all()
        .map((e) => serializeEmployeeForViewer(e, req.authUser));
    });
  });

  router.post('/employees', requireTerminalOrHrAdmin, (req, res) => {
    const {
      nik,
      name,
      email,
      department,
      department_id,
      role,
      pin = '1234',
      shift_id = 1,
      avatar_color = '#1F1629',
      phone = '',
      gender = 'L',
      leave_quota = 12,
      is_terminal_admin = false,
      is_overtime_eligible = true,
      job_level = 'KARYAWAN',
      supervisor_id = null,
      payroll_type = 'BULANAN',
      attendance_mode = 'TERMINAL_FACE',
      location_id = 1,
    } = req.body || {};
    if (!nik || !name || (!department && !department_id) || !role) {
      return res.status(400).json({ error: 'NIK, Nama, Departemen, dan Jabatan wajib diisi' });
    }
    const deptObj = resolveDepartmentFields({ department_id, department });
    const cleanJobLevel = JOB_LEVELS.includes(job_level) ? job_level : 'KARYAWAN';
    const resolvedSupervisorId =
      supervisor_id !== undefined && supervisor_id !== null && supervisor_id !== ''
        ? Number(supervisor_id)
        : (deptObj?.head_employee_id || null);

    const cleanEmail = email && String(email).trim() ? String(email).trim().toLowerCase() : null;
    const cleanMode = ['TERMINAL_FACE', 'MOBILE_GPS', 'BOTH'].includes(attendance_mode)
      ? attendance_mode
      : 'TERMINAL_FACE';
    const cleanPayroll = ['BULANAN', 'HARIAN', 'BORONGAN'].includes(payroll_type)
      ? payroll_type
      : 'BULANAN';
    const initialPortal = isDirectorUser({ job_level: cleanJobLevel }) ? 1 : 0;
    const initialPerms = initialPortal
      ? JSON.stringify(Object.fromEntries(ALL_PORTAL_PERMS.map((k) => [k, true])))
      : '{}';

    try {
      const info = db
        .prepare(`
          INSERT INTO employees (nik, name, email, department, department_id, role, pin, shift_id, avatar_color, phone, gender, leave_quota, is_terminal_admin, is_overtime_eligible, system_role, job_level, supervisor_id, can_access_portal, portal_permissions, payroll_type, attendance_mode, location_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USER', ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          nik.trim().toUpperCase(),
          name.trim(),
          cleanEmail,
          deptObj ? deptObj.name : department,
          deptObj ? deptObj.id : null,
          role,
          hashPin(String(pin)),
          Number(shift_id),
          avatar_color,
          phone,
          gender === 'P' ? 'P' : 'L',
          Number(leave_quota),
          is_terminal_admin ? 1 : 0,
          is_overtime_eligible ? 1 : 0,
          cleanJobLevel,
          resolvedSupervisorId,
          initialPortal,
          initialPerms,
          cleanPayroll,
          cleanMode,
          location_id ? Number(location_id) : 1
        );

      hotCache.invalidateTags(['employees', 'departments', 'dashboard', 'bundle']);
      broadcastEvent('employee_updated', { action: 'CREATE', id: info.lastInsertRowid });
      const newEmp = db.prepare('SELECT * FROM employees WHERE id = ?').get(info.lastInsertRowid);
      const ttsKeys = parseGeminiKeys(getRawSetting('gemini_tts_keys'));
      if (newEmp && ttsKeys.length > 0) {
        const charMode = getRawSetting('voice_character_mode', 'cross');
        void voiceManager.ensureEmployeeVoiceCached(newEmp, charMode, ttsKeys);
      }
      res.status(201).json({ ok: true, id: info.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'NIK atau Email sudah terdaftar' });
    }
  });

  router.patch('/employees/:id', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });

    if (isSuperAdminUser(emp) && !isSuperAdminUser(req.authUser)) {
      return res.status(403).json({ error: 'Data akun ini tidak dapat diubah.' });
    }

    const {
      name,
      email,
      department,
      department_id,
      role,
      pin,
      shift_id,
      status,
      phone,
      gender,
      leave_quota,
      is_terminal_admin,
      is_overtime_eligible,
      job_level,
      supervisor_id,
      payroll_type,
      attendance_mode,
      location_id,
    } = req.body || {};

    const deptObj =
      department_id !== undefined || department !== undefined
        ? resolveDepartmentFields({ department_id, department: department ?? emp.department })
        : null;
    const nextJobLevel = job_level && JOB_LEVELS.includes(job_level) ? job_level : (emp.job_level || 'KARYAWAN');
    // Only Super Admin or Director can promote someone to Director level
    if (
      job_level !== undefined &&
      job_level !== emp.job_level &&
      isDirectorUser({ job_level: nextJobLevel }) &&
      !isSuperAdminUser(req.authUser) &&
      !isDirectorUser(req.authUser)
    ) {
      return res.status(403).json({ error: 'Hanya Direktur atau Super User yang dapat menetapkan level Direktur.' });
    }

    const nextSupervisor =
      supervisor_id !== undefined
        ? (supervisor_id ? Number(supervisor_id) : null)
        : emp.supervisor_id;

    const nextMode =
      attendance_mode && ['TERMINAL_FACE', 'MOBILE_GPS', 'BOTH'].includes(attendance_mode)
        ? attendance_mode
        : emp.attendance_mode || 'TERMINAL_FACE';
    const nextPayroll =
      payroll_type && ['BULANAN', 'HARIAN', 'BORONGAN'].includes(payroll_type)
        ? payroll_type
        : (['BULANAN', 'HARIAN', 'BORONGAN'].includes(emp.payroll_type) ? emp.payroll_type : 'BULANAN');
    const nextEmail =
      email !== undefined
        ? String(email || '').trim()
          ? String(email).trim().toLowerCase()
          : null
        : emp.email;

    const nextIsTerminalAdmin = isSuperAdminUser(emp)
      ? 1
      : is_terminal_admin !== undefined
        ? (is_terminal_admin ? 1 : 0)
        : emp.is_terminal_admin;
    const nextCanAccessPortal =
      !nextIsTerminalAdmin && !isSuperAdminUser(emp) && !isDirectorUser({ job_level: nextJobLevel })
        ? 0
        : emp.can_access_portal;

    const nextIsOvertimeEligible =
      is_overtime_eligible !== undefined
        ? (is_overtime_eligible ? 1 : 0)
        : (emp.is_overtime_eligible !== undefined && emp.is_overtime_eligible !== null ? emp.is_overtime_eligible : 1);

    try {
      db.prepare(`
        UPDATE employees
        SET name = ?, email = ?, department = ?, department_id = ?, role = ?, pin = ?, shift_id = ?, status = ?,
            phone = ?, gender = ?, leave_quota = ?, is_terminal_admin = ?, is_overtime_eligible = ?, can_access_portal = ?, job_level = ?, supervisor_id = ?,
            payroll_type = ?, attendance_mode = ?, location_id = ?
        WHERE id = ?
      `).run(
        name ?? emp.name,
        nextEmail,
        deptObj ? deptObj.name : (department ?? emp.department),
        deptObj ? deptObj.id : emp.department_id,
        role ?? emp.role,
        pin !== undefined && String(pin).trim() && !String(pin).trim().startsWith('scrypt$')
          ? hashPin(String(pin).trim())
          : emp.pin,
        shift_id !== undefined ? Number(shift_id) : emp.shift_id,
        isSuperAdminUser(emp) ? 'active' : (status ?? emp.status),
        phone ?? emp.phone,
        gender ? (gender === 'P' ? 'P' : 'L') : emp.gender,
        leave_quota !== undefined ? Number(leave_quota) : emp.leave_quota,
        nextIsTerminalAdmin,
        nextIsOvertimeEligible,
        nextCanAccessPortal,
        nextJobLevel,
        nextSupervisor === id ? null : nextSupervisor,
        nextPayroll,
        nextMode,
        location_id !== undefined ? Number(location_id) : (emp.location_id ?? 1),
        id
      );
    } catch {
      return res.status(409).json({ error: 'Email sudah digunakan karyawan lain' });
    }

    audit(
      req,
      'UPDATE_EMPLOYEE',
      'employee',
      id,
      `Memperbarui data karyawan ${emp.nik} (${name ?? emp.name})`,
      { name: emp.name, department: emp.department, role: emp.role, shift_id: emp.shift_id, status: emp.status },
      { name: name ?? emp.name, department: deptObj ? deptObj.name : (department ?? emp.department), role: role ?? emp.role, shift_id: shift_id !== undefined ? Number(shift_id) : emp.shift_id, status: status ?? emp.status }
    );
    hotCache.invalidateTags(['employees', 'departments', 'face', 'dashboard', 'bundle']);
    broadcastEvent('employee_updated', { action: 'UPDATE', id });
    res.json({ ok: true });
  });

  router.delete('/employees/:id', requirePortalPermission('employees'), (req, res) => {
    const id = Number(req.params.id);
    const emp = db.prepare('SELECT id, nik, name, job_level, system_role FROM employees WHERE id = ?').get(id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    if (isSuperAdminUser(emp)) {
      return res.status(400).json({ error: 'Akun ini tidak dapat dihapus.' });
    }
    if (isDirectorUser(emp) && !isSuperAdminUser(req.authUser) && !isDirectorUser(req.authUser)) {
      return res.status(403).json({ error: 'Hanya Direktur atau atasan berwenang yang dapat menghapus level Direktur.' });
    }

    try {
      db.exec('BEGIN');
      db.prepare('DELETE FROM attendance WHERE employee_id = ?').run(id);
      db.prepare('DELETE FROM overtime_logs WHERE employee_id = ?').run(id);
      db.prepare('DELETE FROM requests WHERE employee_id = ?').run(id);
      db.prepare('DELETE FROM employee_salaries WHERE employee_id = ?').run(id);
      db.prepare('DELETE FROM payslips WHERE employee_id = ?').run(id);
      db.prepare('UPDATE departments SET head_employee_id = NULL WHERE head_employee_id = ?').run(id);
      db.prepare('UPDATE employees SET supervisor_id = NULL WHERE supervisor_id = ?').run(id);
      db.prepare('DELETE FROM employees WHERE id = ?').run(id);
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      return res.status(500).json({ error: err?.message || 'Gagal menghapus data karyawan' });
    }

    for (const charId of ['kabayan', 'iteung']) {
      const p = getClipFilePath(`emp_${id}_${charId}`);
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore cleanup warning
        }
      }
    }

    hotCache.invalidateTags(['employees', 'face', 'attendance', 'overtime', 'requests', 'dashboard', 'bundle']);
    broadcastEvent('employee_updated', { action: 'DELETE', id, name: emp.name });
    res.json({ ok: true, id, name: emp.name });
  });

  function normalizeShiftTabs(rawTabs, fallbackRules, holidayWork = false) {
    let parsed = rawTabs;
    if (typeof rawTabs === 'string' && rawTabs.trim()) {
      try {
        parsed = JSON.parse(rawTabs);
      } catch {
        parsed = null;
      }
    }
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((t, idx) => {
        const slot = Number(t?.slot) || idx + 1;
        const tabRules = normalizeShiftRules(t?.rules, t || {});
        return {
          slot,
          label: String(t?.label || `Shift ${slot}`).trim() || `Shift ${slot}`,
          rules: tabRules,
          holiday_work: Boolean(t?.holiday_work ?? holidayWork),
        };
      });
    }
    return [
      {
        slot: 1,
        label: 'Shift 1',
        rules: fallbackRules,
        holiday_work: Boolean(holidayWork),
      },
    ];
  }

  // --- Shifts ---
  router.get('/shifts', (req, res) => {
    cachedJson(req, res, { key: 'shifts:all', ttlMs: 60000, tags: ['shifts'] }, () => {
      return db
        .prepare('SELECT * FROM shifts ORDER BY id ASC')
        .all()
        .map((s) => {
          const hydrated = hydrateShiftFields(s);
          return {
            ...s,
            ...hydrated,
            shift_tabs: normalizeShiftTabs(s.shift_tabs_json, hydrated.rules, s.holiday_work),
          };
        });
    });
  });

  router.post('/shifts', requirePortalPermission('shifts_locations'), (req, res) => {
    const body = req.body || {};
    const { name, code, holiday_work = false, color = '#16a34a', category = 'Umum', short_code = '' } = body;
    const baseRules = normalizeShiftRules(body.rules, body);
    const shiftTabs = normalizeShiftTabs(body.shift_tabs, baseRules, holiday_work);
    const primaryRules = shiftTabs[0]?.rules || baseRules;
    const hydrated = hydrateShiftFields({ rules_json: JSON.stringify(primaryRules), holiday_work });
    if (!name || !code || hydrated.rules.length === 0) {
      return res.status(400).json({ error: 'Data shift belum lengkap' });
    }
    const cleanCat = String(category || 'Umum').trim() || 'Umum';
    const cleanShort = String(short_code || code).trim().toUpperCase();
    try {
      const info = db
        .prepare(
          'INSERT INTO shifts (name, code, start_time, end_time, grace_minutes, is_flexible, required_work_minutes, work_days, work_days_mask, holiday_work, rules_json, shift_tabs_json, category, short_code, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          name,
          code.toUpperCase(),
          hydrated.start_time,
          hydrated.end_time,
          hydrated.grace_minutes,
          hydrated.is_flexible ? 1 : 0,
          hydrated.required_work_minutes,
          hydrated.work_days,
          hydrated.work_days_mask,
          holiday_work ? 1 : 0,
          JSON.stringify(hydrated.rules),
          JSON.stringify(shiftTabs),
          cleanCat,
          cleanShort,
          color
        );
      hotCache.invalidateTags(['shifts', 'employees', 'face', 'bundle']);
      broadcastEvent('employee_updated', { action: 'SHIFT_CREATED', id: info.lastInsertRowid });
      res.status(201).json({ ok: true, id: info.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'Kode shift sudah digunakan' });
    }
  });

  router.patch('/shifts/:id', requirePortalPermission('shifts_locations'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM shifts WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Shift tidak ditemukan' });
    const body = req.body || {};
    const { name, code, holiday_work, category, short_code, color } = body;
    const baseRules = body.rules !== undefined
      ? normalizeShiftRules(body.rules, { ...existing, ...body })
      : normalizeShiftRules(existing.rules_json, { ...existing, ...body });
    const nextHolidayWork =
      holiday_work !== undefined ? (holiday_work ? 1 : 0) : Number(existing.holiday_work || 0);
    const shiftTabs = body.shift_tabs !== undefined
      ? normalizeShiftTabs(body.shift_tabs, baseRules, nextHolidayWork)
      : normalizeShiftTabs(existing.shift_tabs_json, baseRules, nextHolidayWork);
    const primaryRules = shiftTabs[0]?.rules || baseRules;
    const hydrated = hydrateShiftFields({
      rules_json: JSON.stringify(primaryRules),
      holiday_work: nextHolidayWork,
    });
    const nextCat = category !== undefined ? (String(category || 'Umum').trim() || 'Umum') : (existing.category || 'Umum');
    const nextShort = short_code !== undefined ? String(short_code || '').trim().toUpperCase() : (existing.short_code || existing.code);

    db.prepare(`
      UPDATE shifts
      SET name = ?, code = ?, start_time = ?, end_time = ?, grace_minutes = ?, is_flexible = ?, required_work_minutes = ?, work_days = ?, work_days_mask = ?, holiday_work = ?, rules_json = ?, shift_tabs_json = ?, category = ?, short_code = ?, color = ?
      WHERE id = ?
    `).run(
      name ?? existing.name,
      code ? code.toUpperCase() : existing.code,
      hydrated.start_time,
      hydrated.end_time,
      hydrated.grace_minutes,
      hydrated.is_flexible ? 1 : 0,
      hydrated.required_work_minutes,
      hydrated.work_days,
      hydrated.work_days_mask,
      nextHolidayWork,
      JSON.stringify(hydrated.rules),
      JSON.stringify(shiftTabs),
      nextCat,
      nextShort || (code ? code.toUpperCase() : existing.code),
      color ?? existing.color ?? '#16a34a',
      id
    );
    hotCache.invalidateTags(['shifts', 'employees', 'face', 'bundle', 'dashboard']);
    broadcastEvent('employee_updated', { action: 'SHIFT_UPDATED', id });
    res.json({ ok: true });
  });

  // --- Roster / Jadwal Shift Bulanan (Ketik 1, 2, 3, OFF + Import/Template Excel dengan Departemen) ---
  router.get('/roster', requireHrAdmin, (req, res) => {
    const today = getTodayStr();
    const monthParam = String(req.query.month || '').slice(0, 7);
    const month = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
    const department = String(req.query.department || 'ALL');
    const shiftIdFilter = String(req.query.shift_id || 'ALL');

    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const startDate = `${month}-01`;
    const endDate = `${month}-${String(daysInMonth).padStart(2, '0')}`;

    const shifts = db
      .prepare('SELECT id, name, code, short_code, category, start_time, end_time, color FROM shifts ORDER BY id ASC')
      .all()
      .map((s) => ({
        ...s,
        category: s.name,
        short_code: s.short_code || s.code,
      }));

    const conds = ["e.status = 'active'", "UPPER(e.nik) != 'A001'"];
    const params = [];
    if (department && department !== 'ALL') {
      conds.push('e.department = ?');
      params.push(department);
    }
    if (shiftIdFilter && shiftIdFilter !== 'ALL') {
      conds.push('e.shift_id = ?');
      params.push(Number(shiftIdFilter));
    }

    const employees = db
      .prepare(`
        SELECT e.id, e.nik, e.name, e.department, e.role, e.shift_id,
               s.name as shift_name, s.code as shift_code, COALESCE(NULLIF(s.short_code, ''), s.code) as shift_short_code,
               COALESCE(s.category, 'Umum') as shift_category, s.color as shift_color
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        WHERE ${conds.join(' AND ')}
        ORDER BY e.department ASC, e.name ASC
      `)
      .all(...params);

    const overrides = db
      .prepare(`
        SELECT o.employee_id, o.date, o.shift_id, o.shift_slot, COALESCE(o.is_off, 0) as is_off,
               COALESCE(CAST(o.shift_slot AS TEXT), NULLIF(s.short_code, ''), s.code) as short_code, s.color
        FROM shift_overrides o
        LEFT JOIN shifts s ON s.id = o.shift_id
        WHERE o.date >= ? AND o.date <= ?
      `)
      .all(startDate, endDate);

    res.json({ month, daysInMonth, shifts, employees, overrides });
  });

  function resolveShiftByRosterCode(rawCode, preferredCategory, allShifts, empShiftId = null) {
    const clean = String(rawCode || '').trim().toUpperCase();
    if (!clean) return { type: 'CLEAR' };
    if (['OFF', 'LIBUR', 'L', '-'].includes(clean)) return { type: 'OFF' };

    // 1) Numeric slot 1, 2, 3... -> matches Shift 1 / Shift 2 / Shift 3 tab on employee's operational shift!
    if (/^\d+$/.test(clean) && empShiftId) {
      const slotNum = Number(clean);
      const empShift = allShifts.find((s) => Number(s.id) === Number(empShiftId));
      if (empShift) {
        const tabs = normalizeShiftTabs(empShift.shift_tabs_json, normalizeShiftRules(empShift.rules_json, empShift), empShift.holiday_work);
        if (tabs.some((t) => Number(t.slot) === slotNum)) {
          return { type: 'SLOT', shift: empShift, slot: slotNum };
        }
      }
    }

    const catLower = String(preferredCategory || '').toLowerCase();
    const matchInCat = allShifts.find(
      (s) =>
        String(s.category || 'Umum').toLowerCase() === catLower &&
        (String(s.short_code || '').toUpperCase() === clean || String(s.code || '').toUpperCase() === clean)
    );
    if (matchInCat) return { type: 'SHIFT', shift: matchInCat };
    const matchAny = allShifts.find(
      (s) => String(s.short_code || '').toUpperCase() === clean || String(s.code || '').toUpperCase() === clean
    );
    if (matchAny) return { type: 'SHIFT', shift: matchAny };
    return { type: 'UNKNOWN', code: clean };
  }

  router.put('/roster/cell', requirePortalPermission('shifts_locations'), (req, res) => {
    const { employee_id, date, code = '' } = req.body || {};
    const empId = Number(employee_id || 0);
    if (!empId || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
      return res.status(400).json({ error: 'Karyawan dan tanggal wajib valid.' });
    }
    const emp = db
      .prepare("SELECT e.id, e.nik, e.name, e.shift_id, COALESCE(s.category, 'Umum') as shift_category FROM employees e JOIN shifts s ON s.id = e.shift_id WHERE e.id = ?")
      .get(empId);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });

    const allShifts = db.prepare('SELECT * FROM shifts').all();
    const resolved = resolveShiftByRosterCode(code, emp.shift_category, allShifts, emp.shift_id);
    if (resolved.type === 'UNKNOWN') {
      return res.status(400).json({ error: `Kode shift "${resolved.code}" tidak ditemukan.` });
    }

    if (resolved.type === 'CLEAR') {
      db.prepare('DELETE FROM shift_overrides WHERE employee_id = ? AND date = ?').run(empId, String(date));
    } else if (resolved.type === 'OFF') {
      db.prepare(`
        INSERT INTO shift_overrides (employee_id, date, shift_id, shift_slot, is_off, source)
        VALUES (?, ?, NULL, NULL, 1, 'SCHEDULE')
        ON CONFLICT(employee_id, date) DO UPDATE SET shift_id = NULL, shift_slot = NULL, is_off = 1, source = 'SCHEDULE'
      `).run(empId, String(date));
    } else if (resolved.type === 'SLOT') {
      db.prepare(`
        INSERT INTO shift_overrides (employee_id, date, shift_id, shift_slot, is_off, source)
        VALUES (?, ?, ?, ?, 0, 'SCHEDULE')
        ON CONFLICT(employee_id, date) DO UPDATE SET shift_id = excluded.shift_id, shift_slot = excluded.shift_slot, is_off = 0, source = 'SCHEDULE'
      `).run(empId, String(date), resolved.shift.id, resolved.slot);
    } else {
      db.prepare(`
        INSERT INTO shift_overrides (employee_id, date, shift_id, shift_slot, is_off, source)
        VALUES (?, ?, ?, NULL, 0, 'SCHEDULE')
        ON CONFLICT(employee_id, date) DO UPDATE SET shift_id = excluded.shift_id, shift_slot = NULL, is_off = 0, source = 'SCHEDULE'
      `).run(empId, String(date), resolved.shift.id);
    }

    hotCache.invalidateTags(['shifts', 'employees', 'face', 'bundle']);
    broadcastEvent('employee_updated', { action: 'ROSTER_UPDATED', date });
    res.json({
      ok: true,
      type: resolved.type,
      shift_id: resolved.shift ? resolved.shift.id : null,
      shift_slot: resolved.type === 'SLOT' ? resolved.slot : null,
      short_code: resolved.type === 'SLOT' ? String(resolved.slot) : resolved.type === 'SHIFT' ? (resolved.shift.short_code || resolved.shift.code) : resolved.type === 'OFF' ? 'OFF' : '',
      color: resolved.shift ? resolved.shift.color : null,
    });
  });

  router.get('/roster/import-template', requirePortalPermission('shifts_locations'), (req, res) => {
    const today = getTodayStr();
    const monthParam = String(req.query.month || '').slice(0, 7);
    const month = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
    const department = String(req.query.department || 'ALL');
    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();

    const conds = ["e.status = 'active'", "UPPER(e.nik) != 'A001'"];
    const params = [];
    if (department && department !== 'ALL') {
      conds.push('e.department = ?');
      params.push(department);
    }

    const emps = db
      .prepare(`
        SELECT e.nik, e.name, e.department, s.name as shift_name,
               COALESCE(NULLIF(s.short_code, ''), s.code) as short_code
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        WHERE ${conds.join(' AND ')}
        ORDER BY e.department ASC, e.name ASC
      `)
      .all(...params);

    const rosterRows = (emps.length ? emps : [{ nik: 'PKG-001', name: 'Contoh Karyawan', department: 'Operasional', shift_name: 'Reguler Kantor', short_code: '1' }]).map((e) => {
      const row = {
        NIK: e.nik,
        Nama: e.name,
        Departemen: e.department,
        Jadwal_Shift: e.shift_name,
      };
      for (let d = 1; d <= daysInMonth; d++) {
        row[String(d)] = '1';
      }
      return row;
    });

    const shiftRefRows = db
      .prepare('SELECT code as Kode_Shift, name as Nama_Shift, (start_time || \'-\' || end_time) as Jam FROM shifts ORDER BY id')
      .all();
    shiftRefRows.push({ Kode_Shift: '1 / 2 / 3', Nama_Shift: 'Tab Shift 1 / 2 / 3 sesuai Jadwal Shift karyawan', Jam: '-' });
    shiftRefRows.push({ Kode_Shift: 'OFF', Nama_Shift: 'Libur / Off', Jam: '-' });

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(rosterRows);
    const ws2 = XLSX.utils.json_to_sheet(shiftRefRows);
    XLSX.utils.book_append_sheet(wb, ws1, `Roster_${month}`);
    XLSX.utils.book_append_sheet(wb, ws2, 'Referensi_Kode_Shift');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const deptSlug = department && department !== 'ALL' ? `-${department.replace(/[^a-zA-Z0-9]+/g, '_')}` : '';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="template-roster-${month}${deptSlug}.xlsx"`);
    res.send(buf);
  });

  router.post('/roster/import', requirePortalPermission('shifts_locations'), (req, res) => {
    const { fileBase64, month: monthInput } = req.body || {};
    const today = getTodayStr();
    const month = /^\d{4}-\d{2}$/.test(String(monthInput || '').slice(0, 7))
      ? String(monthInput).slice(0, 7)
      : today.slice(0, 7);
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      return res.status(400).json({ error: 'File Excel/CSV wajib diunggah.' });
    }

    let rows = [];
    try {
      const cleanB64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
      const buf = Buffer.from(cleanB64, 'base64');
      const wb = XLSX.read(buf, { type: 'buffer' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) return res.status(400).json({ error: 'File Excel kosong.' });
      rows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
    } catch (err) {
      return res.status(400).json({ error: `Gagal membaca file: ${err?.message || 'format tidak valid'}` });
    }

    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const allShifts = db.prepare('SELECT * FROM shifts').all();
    const allEmps = db
      .prepare("SELECT e.id, e.nik, e.department, e.shift_id, COALESCE(s.category, 'Umum') as shift_category FROM employees e JOIN shifts s ON s.id = e.shift_id WHERE e.status = 'active'")
      .all();
    const empByNik = new Map(allEmps.map((e) => [String(e.nik).toUpperCase(), e]));

    const upsertShift = db.prepare(`
      INSERT INTO shift_overrides (employee_id, date, shift_id, shift_slot, is_off, source)
      VALUES (?, ?, ?, ?, 0, 'SCHEDULE_IMPORT')
      ON CONFLICT(employee_id, date) DO UPDATE SET shift_id = excluded.shift_id, shift_slot = excluded.shift_slot, is_off = 0, source = 'SCHEDULE_IMPORT'
    `);
    const upsertOff = db.prepare(`
      INSERT INTO shift_overrides (employee_id, date, shift_id, shift_slot, is_off, source)
      VALUES (?, ?, NULL, NULL, 1, 'SCHEDULE_IMPORT')
      ON CONFLICT(employee_id, date) DO UPDATE SET shift_id = NULL, shift_slot = NULL, is_off = 1, source = 'SCHEDULE_IMPORT'
    `);

    let updatedCells = 0;
    let employeesAffected = 0;
    const errors = [];

    db.exec('BEGIN');
    try {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const nik = String(r.NIK || r.nik || r.NIP || '').trim().toUpperCase();
        if (!nik) continue;
        const emp = empByNik.get(nik);
        if (!emp) {
          errors.push(`Baris ${i + 2}: NIK ${nik} tidak ditemukan.`);
          continue;
        }
        const rowCat = String(r.Kategori_Shift || r.kategori_shift || emp.shift_category || 'Umum').trim();
        let touched = false;
        for (let d = 1; d <= daysInMonth; d++) {
          const val = r[String(d)] ?? r[String(d).padStart(2, '0')];
          if (val === undefined || String(val).trim() === '') continue;
          const dateStr = `${month}-${String(d).padStart(2, '0')}`;
          const resolved = resolveShiftByRosterCode(val, rowCat, allShifts, emp.shift_id);
          if (resolved.type === 'OFF') {
            upsertOff.run(emp.id, dateStr);
            updatedCells++;
            touched = true;
          } else if (resolved.type === 'SLOT') {
            upsertShift.run(emp.id, dateStr, resolved.shift.id, resolved.slot);
            updatedCells++;
            touched = true;
          } else if (resolved.type === 'SHIFT') {
            upsertShift.run(emp.id, dateStr, resolved.shift.id, null);
            updatedCells++;
            touched = true;
          } else if (resolved.type === 'UNKNOWN') {
            errors.push(`${nik} tgl ${d}: kode "${resolved.code}" tidak dikenal.`);
          }
        }
        if (touched) employeesAffected++;
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      return res.status(500).json({ error: err?.message || 'Gagal mengimpor roster.' });
    }

    audit(req, 'IMPORT_ROSTER', 'shift', month, `Import roster ${month}: ${employeesAffected} karyawan, ${updatedCells} jadwal`);
    hotCache.invalidateTags(['shifts', 'employees', 'face', 'bundle']);
    broadcastEvent('employee_updated', { action: 'ROSTER_IMPORTED', month });
    res.json({ ok: true, month, employeesAffected, updatedCells, errors: errors.slice(0, 20) });
  });

  // --- Requests (Cuti / Izin / Sakit / Koreksi Absen -> ke Atasan Langsung & Portal) ---
  router.get('/requests', requireAuth, (req, res) => {
    const canSeeAll = isSuperAdminUser(req.authUser) || hasPortalPermission(req.authUser, 'requests');
    const { employee_id, status } = req.query;
    const key = `req:${req.authUser.id}:${canSeeAll ? 'portal' : 'self'}:${employee_id || 'all'}:${status || 'all'}`;
    cachedJson(req, res, { key, ttlMs: 15000, tags: ['requests'] }, () => {
      const conds = ['1=1'];
      const params = [];
      if (!canSeeAll) {
        conds.push('(r.employee_id = ? OR r.supervisor_id = ? OR e.supervisor_id = ?)');
        params.push(req.authUser.id, req.authUser.id, req.authUser.id);
      } else if (employee_id) {
        conds.push('r.employee_id = ?');
        params.push(Number(employee_id));
      }
      if (status && status !== 'ALL') {
        conds.push('r.status = ?');
        params.push(String(status));
      }
      return db
        .prepare(`
          SELECT r.*, e.nik, e.name, e.department, e.role, e.avatar_color,
                 sup.name as supervisor_name
          FROM requests r
          JOIN employees e ON e.id = r.employee_id
          LEFT JOIN employees sup ON sup.id = COALESCE(r.supervisor_id, e.supervisor_id)
          WHERE ${conds.join(' AND ')}
          ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.id DESC
        `)
        .all(...params);
    });
  });

  router.post('/requests', requireAuth, (req, res) => {
    const { employee_id, type, start_date, end_date, reason, attachment_note = '' } = req.body || {};
    if (!employee_id || !type || !start_date || !end_date || !reason) {
      return res.status(400).json({ error: 'Semua field pengajuan wajib diisi' });
    }
    const canSeeAll = isSuperAdminUser(req.authUser) || hasPortalPermission(req.authUser, 'requests');
    if (req.authUser.id !== Number(employee_id) && !canSeeAll) {
      return res.status(403).json({ error: 'Tidak dapat mengajukan izin/cuti atas nama karyawan lain.' });
    }
    const empRow = db
      .prepare(`
        SELECT e.supervisor_id, d.head_employee_id, s.work_days, s.work_days_mask, s.holiday_work
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        LEFT JOIN departments d ON d.id = e.department_id
        WHERE e.id = ?
      `)
      .get(Number(employee_id));
    const supervisorId = empRow?.supervisor_id || (empRow?.head_employee_id && empRow.head_employee_id !== Number(employee_id) ? empRow.head_employee_id : null);
    const initialStage = supervisorId ? 'SUPERVISOR' : 'HR';
    const mask = normalizeWorkDaysMask(empRow?.work_days_mask, empRow?.work_days || 5);
    const daysCount = calcDaysInclusive(start_date, end_date, mask, Boolean(empRow?.holiday_work));
    const info = db
      .prepare(`
        INSERT INTO requests (employee_id, supervisor_id, type, start_date, end_date, days_count, reason, attachment_note, approval_stage)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(Number(employee_id), supervisorId, type, start_date, end_date, daysCount, reason, attachment_note, initialStage);

    hotCache.invalidateTags(['requests', 'dashboard', 'bundle']);
    broadcastEvent('request_updated', { action: 'CREATE', id: info.lastInsertRowid });
    res.status(201).json({ ok: true, id: info.lastInsertRowid, supervisor_id: supervisorId, approval_stage: initialStage });
  });

  router.patch('/requests/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const { status, reviewed_by, rejection_reason = '', force_final = false } = req.body || {};
    if (!['approved', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Status tidak valid' });
    }
    const existing = db
      .prepare(`
        SELECT r.*, e.supervisor_id as emp_supervisor_id, e.department, e.job_level, e.name as emp_name, e.nik as emp_nik
        FROM requests r JOIN employees e ON e.id = r.employee_id WHERE r.id = ?
      `)
      .get(id);
    if (!existing) return res.status(404).json({ error: 'Pengajuan tidak ditemukan' });

    const reqUser = req.authUser;
    const isDirectSupervisor = existing.supervisor_id === reqUser.id || existing.emp_supervisor_id === reqUser.id;
    const isDeptHead = reqUser.job_level === 'PIMPINAN_DEPT' && reqUser.department === existing.department && reqUser.id !== existing.employee_id;
    const canPortalReview = isSuperAdminUser(reqUser) || hasPortalPermission(reqUser, 'requests');

    if (!isDirectSupervisor && !isDeptHead && !canPortalReview) {
      return res.status(403).json({ error: 'Hanya atasan langsung atau petugas Portal berwenang yang dapat memproses pengajuan ini.' });
    }

    const reviewer = reviewed_by || `${reqUser.name} (${reqUser.job_level || 'Atasan'})`;
    const currentStage = existing.approval_stage || (existing.status === 'pending' ? 'HR' : 'DONE');

    if (status === 'rejected') {
      db.prepare(`
        UPDATE requests
        SET status = 'rejected', approval_stage = 'DONE', rejection_reason = ?, reviewed_by = ?, reviewed_at = datetime('now')
        WHERE id = ?
      `).run(String(rejection_reason || ''), reviewer, id);
      audit(req, 'REJECT_REQUEST', 'request', id, `Menolak pengajuan ${existing.type} milik ${existing.emp_nik} (${existing.emp_name})`);
    } else if (status === 'approved') {
      // Multi-level: Level 1 Supervisor -> Level 2 HR/Portal Final
      if (currentStage === 'SUPERVISOR' && !force_final && !canPortalReview) {
        db.prepare(`
          UPDATE requests
          SET status = 'pending', approval_stage = 'HR',
              supervisor_approved_by = ?, supervisor_approved_at = datetime('now'),
              reviewed_by = ?, reviewed_at = datetime('now')
          WHERE id = ?
        `).run(reviewer, reviewer, id);
        audit(req, 'SUPERVISOR_APPROVE_REQUEST', 'request', id, `Atasan menyetujui tahap 1 (${existing.type}) milik ${existing.emp_nik}, diteruskan ke HR`);
        hotCache.invalidateTags(['requests', 'dashboard', 'bundle']);
        broadcastEvent('request_updated', { action: 'SUPERVISOR_APPROVED', id });
        return res.json({ ok: true, stage: 'HR', message: 'Disetujui Atasan — diteruskan ke HR untuk persetujuan final.' });
      }
      if (!canPortalReview && currentStage === 'HR') {
        return res.status(403).json({ error: 'Tahap 1 sudah disetujui Atasan. Menunggu persetujuan final HR/Portal.' });
      }
      db.prepare(`
        UPDATE requests
        SET status = 'approved', approval_stage = 'DONE',
            hr_approved_by = ?, hr_approved_at = datetime('now'),
            reviewed_by = ?, reviewed_at = datetime('now')
        WHERE id = ?
      `).run(reviewer, reviewer, id);
      audit(req, 'FINAL_APPROVE_REQUEST', 'request', id, `Persetujuan final pengajuan ${existing.type} milik ${existing.emp_nik} (${existing.emp_name})`);
    } else {
      db.prepare(`
        UPDATE requests SET status = 'pending', approval_stage = 'HR', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?
      `).run(reviewer, id);
    }

    hotCache.invalidateTags(['requests', 'dashboard', 'bundle']);
    broadcastEvent('request_updated', { action: 'REVIEW', id, status });
    res.json({ ok: true });
  });

  // --- Shift Swaps (Tukar Shift Lawan Shift + Approval Berjenjang) ---
  router.get('/shift-swaps', requireAuth, (req, res) => {
    const canSeeAll = isSuperAdminUser(req.authUser) || hasPortalPermission(req.authUser, 'requests') || hasPortalPermission(req.authUser, 'shifts_locations');
    const conds = ['1=1'];
    const params = [];
    if (!canSeeAll) {
      conds.push('(sw.requester_id = ? OR sw.target_employee_id = ? OR sw.supervisor_id = ? OR req.supervisor_id = ?)');
      params.push(req.authUser.id, req.authUser.id, req.authUser.id, req.authUser.id);
    }
    const rows = db
      .prepare(`
        SELECT sw.*,
               req.name as requester_name, req.nik as requester_nik, req.department as requester_department,
               tgt.name as target_name, tgt.nik as target_nik, tgt.department as target_department,
               rs.name as requester_shift_name, (rs.start_time || '-' || rs.end_time) as requester_shift_time,
               ts.name as target_shift_name, (ts.start_time || '-' || ts.end_time) as target_shift_time
        FROM shift_swaps sw
        JOIN employees req ON req.id = sw.requester_id
        JOIN employees tgt ON tgt.id = sw.target_employee_id
        JOIN shifts rs ON rs.id = sw.requester_shift_id
        JOIN shifts ts ON ts.id = sw.target_shift_id
        WHERE ${conds.join(' AND ')}
        ORDER BY CASE WHEN sw.status IN ('pending_target', 'pending_supervisor', 'pending_hr') THEN 0 ELSE 1 END, sw.id DESC
        LIMIT 100
      `)
      .all(...params);
    res.json(rows);
  });

  router.post('/shift-swaps', requireAuth, (req, res) => {
    const { target_employee_id, swap_date, reason = '' } = req.body || {};
    const requesterId = req.authUser.id;
    const targetId = Number(target_employee_id || 0);
    if (!targetId || !swap_date || !/^\d{4}-\d{2}-\d{2}$/.test(String(swap_date))) {
      return res.status(400).json({ error: 'Lawan shift dan tanggal tukar shift wajib diisi.' });
    }
    if (targetId === requesterId) {
      return res.status(400).json({ error: 'Tidak dapat menukar shift dengan diri sendiri.' });
    }
    const reqEmp = db
      .prepare(`
        SELECT e.*, d.head_employee_id, COALESCE(s.category, 'Umum') as shift_category
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        LEFT JOIN departments d ON d.id = e.department_id
        WHERE e.id = ? AND e.status = 'active'
      `)
      .get(requesterId);
    const tgtEmp = db
      .prepare("SELECT e.*, COALESCE(s.category, 'Umum') as shift_category FROM employees e JOIN shifts s ON s.id = e.shift_id WHERE e.id = ? AND e.status = 'active'")
      .get(targetId);
    if (!reqEmp || !tgtEmp) {
      return res.status(404).json({ error: 'Karyawan atau lawan shift tidak ditemukan.' });
    }
    if (String(reqEmp.shift_category || 'Umum').toLowerCase() !== String(tgtEmp.shift_category || 'Umum').toLowerCase()) {
      return res.status(400).json({
        error: `Kategori shift berbeda (${reqEmp.shift_category} vs ${tgtEmp.shift_category}). Tukar shift hanya untuk kategori sama.`,
      });
    }
    if (reqEmp.shift_id === tgtEmp.shift_id) {
      return res.status(400).json({ error: `Shift Anda dan ${tgtEmp.name} sama. Pilih rekan dengan shift berbeda.` });
    }
    const dup = db
      .prepare("SELECT id FROM shift_swaps WHERE requester_id = ? AND swap_date = ? AND status NOT IN ('rejected')")
      .get(requesterId, String(swap_date));
    if (dup) {
      return res.status(409).json({ error: 'Anda sudah memiliki pengajuan tukar shift di tanggal tersebut.' });
    }

    const supervisorId =
      reqEmp.supervisor_id ||
      (reqEmp.head_employee_id && reqEmp.head_employee_id !== requesterId ? reqEmp.head_employee_id : null);

    const info = db
      .prepare(`
        INSERT INTO shift_swaps (requester_id, target_employee_id, swap_date, requester_shift_id, target_shift_id, reason, status, supervisor_id)
        VALUES (?, ?, ?, ?, ?, ?, 'pending_target', ?)
      `)
      .run(requesterId, targetId, String(swap_date), reqEmp.shift_id, tgtEmp.shift_id, String(reason || '').trim() || 'Tukar shift', supervisorId);

    audit(req, 'CREATE_SHIFT_SWAP', 'shift_swap', info.lastInsertRowid, `${reqEmp.nik} mengajukan tukar shift tgl ${swap_date} dengan ${tgtEmp.nik}`);
    hotCache.invalidateTags(['bundle', 'requests', 'dashboard']);
    broadcastEvent('request_updated', { action: 'SHIFT_SWAP_CREATE', id: info.lastInsertRowid });
    res.status(201).json({ ok: true, id: info.lastInsertRowid, status: 'pending_target' });
  });

  router.patch('/shift-swaps/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const { action, rejection_reason = '' } = req.body || {};
    const sw = db
      .prepare(`
        SELECT sw.*, req.supervisor_id as req_sup_id, req.department as req_dept, req.nik as req_nik, tgt.nik as tgt_nik
        FROM shift_swaps sw
        JOIN employees req ON req.id = sw.requester_id
        JOIN employees tgt ON tgt.id = sw.target_employee_id
        WHERE sw.id = ?
      `)
      .get(id);
    if (!sw) return res.status(404).json({ error: 'Pengajuan tukar shift tidak ditemukan.' });

    const user = req.authUser;
    const reviewer = `${user.name} (${user.job_level || 'Atasan'})`;
    const isTarget = user.id === sw.target_employee_id;
    const isRequester = user.id === sw.requester_id;
    const isSupervisor =
      sw.supervisor_id === user.id ||
      sw.req_sup_id === user.id ||
      (user.job_level === 'PIMPINAN_DEPT' && user.department === sw.req_dept && user.id !== sw.requester_id);
    const isHr = isSuperAdminUser(user) || hasPortalPermission(user, 'requests') || hasPortalPermission(user, 'shifts_locations');

    const applyShiftOverrides = () => {
      const upsertOv = db.prepare(`
        INSERT INTO shift_overrides (employee_id, date, shift_id, source, ref_id)
        VALUES (?, ?, ?, 'SHIFT_SWAP', ?)
        ON CONFLICT(employee_id, date) DO UPDATE SET shift_id = excluded.shift_id, ref_id = excluded.ref_id
      `);
      upsertOv.run(sw.requester_id, sw.swap_date, sw.target_shift_id, id);
      upsertOv.run(sw.target_employee_id, sw.swap_date, sw.requester_shift_id, id);
    };

    if (action === 'target_accept') {
      if (!isTarget) return res.status(403).json({ error: 'Hanya lawan shift yang dituju yang dapat menyetujui.' });
      if (sw.status !== 'pending_target') return res.status(400).json({ error: 'Pengajuan ini tidak lagi menunggu konfirmasi lawan shift.' });
      const nextStatus = sw.supervisor_id || sw.req_sup_id ? 'pending_supervisor' : 'pending_hr';
      db.prepare("UPDATE shift_swaps SET status = ?, target_accepted_at = datetime('now') WHERE id = ?").run(nextStatus, id);
      audit(req, 'TARGET_ACCEPT_SHIFT_SWAP', 'shift_swap', id, `${sw.tgt_nik} menyetujui ajakan tukar shift ${sw.req_nik} tgl ${sw.swap_date}`);
    } else if (action === 'target_reject' || action === 'cancel') {
      if (!isTarget && !isRequester && !isHr) return res.status(403).json({ error: 'Tidak berwenang membatalkan/menolak pengajuan ini.' });
      db.prepare("UPDATE shift_swaps SET status = 'rejected', rejection_reason = ? WHERE id = ?").run(String(rejection_reason || 'Ditolak/Dibatalkan'), id);
      audit(req, 'REJECT_SHIFT_SWAP', 'shift_swap', id, `Tukar shift #${id} dibatalkan/ditolak oleh ${user.nik}`);
    } else if (action === 'approve') {
      if (!isSupervisor && !isHr) {
        return res.status(403).json({ error: 'Hanya Atasan atau HR yang dapat menyetujui tukar shift.' });
      }
      if (sw.status === 'pending_target') {
        return res.status(400).json({ error: 'Menunggu persetujuan lawan shift terlebih dahulu.' });
      }
      if (sw.status === 'pending_supervisor' && !isHr) {
        db.prepare(`
          UPDATE shift_swaps
          SET status = 'pending_hr', supervisor_status = 'approved',
              supervisor_reviewed_by = ?, supervisor_reviewed_at = datetime('now')
          WHERE id = ?
        `).run(reviewer, id);
        audit(req, 'SUPERVISOR_APPROVE_SHIFT_SWAP', 'shift_swap', id, `Atasan menyetujui tahap 1 tukar shift #${id} (${sw.req_nik} ↔ ${sw.tgt_nik})`);
        hotCache.invalidateTags(['bundle', 'requests', 'dashboard']);
        broadcastEvent('request_updated', { action: 'SHIFT_SWAP_SUPERVISOR', id });
        return res.json({ ok: true, status: 'pending_hr', message: 'Disetujui Atasan — diteruskan ke HR untuk finalisasi jadwal.' });
      }
      // Final approval (HR / Director / Super Admin)
      db.exec('BEGIN');
      try {
        db.prepare(`
          UPDATE shift_swaps
          SET status = 'approved', hr_status = 'approved',
              hr_reviewed_by = ?, hr_reviewed_at = datetime('now')
          WHERE id = ?
        `).run(reviewer, id);
        applyShiftOverrides();
        db.exec('COMMIT');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* ignore */ }
        return res.status(500).json({ error: err?.message || 'Gagal menerapkan jadwal tukar shift.' });
      }
      audit(req, 'FINAL_APPROVE_SHIFT_SWAP', 'shift_swap', id, `Tukar shift #${id} (${sw.req_nik} ↔ ${sw.tgt_nik} tgl ${sw.swap_date}) disetujui final & jadwal diterapkan`);
    } else if (action === 'reject') {
      if (!isSupervisor && !isHr) return res.status(403).json({ error: 'Hanya Atasan atau HR yang dapat menolak tukar shift.' });
      db.prepare(`
        UPDATE shift_swaps
        SET status = 'rejected', rejection_reason = ?,
            supervisor_status = CASE WHEN status = 'pending_supervisor' THEN 'rejected' ELSE supervisor_status END,
            hr_status = CASE WHEN status = 'pending_hr' THEN 'rejected' ELSE hr_status END,
            hr_reviewed_by = ?, hr_reviewed_at = datetime('now')
        WHERE id = ?
      `).run(String(rejection_reason || 'Ditolak'), reviewer, id);
      audit(req, 'REJECT_SHIFT_SWAP', 'shift_swap', id, `Menolak tukar shift #${id} (${sw.req_nik} ↔ ${sw.tgt_nik})`);
    } else {
      return res.status(400).json({ error: 'Aksi tukar shift tidak valid.' });
    }

    hotCache.invalidateTags(['bundle', 'requests', 'dashboard', 'employees', 'face']);
    broadcastEvent('request_updated', { action: 'SHIFT_SWAP_UPDATE', id });
    broadcastEvent('employee_updated', { action: 'SHIFT_SWAP_UPDATE', id });
    res.json({ ok: true });
  });

  // --- Salary Config & Monthly Payslips (Ketat: Target Level < Requester Level, kecuali Direktur Utama / A001) ---
  router.get('/salaries', requirePortalPermission('payroll'), (req, res) => {
    const rows = db
      .prepare(`
        SELECT e.id as employee_id, e.nik, e.name, e.department, e.role,
               COALESCE(e.job_level, 'KARYAWAN') as job_level,
               COALESCE(e.payroll_type, 'BULANAN') as payroll_type,
               COALESCE(es.base_salary, 0) as base_salary,
               COALESCE(es.transport_allowance, 0) as transport_allowance,
               COALESCE(es.meal_allowance, 0) as meal_allowance,
               COALESCE(es.incentive_allowance, 0) as incentive_allowance,
               COALESCE(es.other_allowance, 0) as other_allowance,
               COALESCE(es.overtime_hourly_rate, 0) as overtime_hourly_rate,
               es.updated_by, es.updated_at
        FROM employees e
        LEFT JOIN employee_salaries es ON es.employee_id = e.id
        WHERE e.status = 'active'
        ORDER BY e.id ASC
      `)
      .all()
      .filter((r) => canAccessSalaryOf(req.authUser, r));
    res.json(rows);
  });

  router.put('/salaries/:employeeId', requirePortalPermission('payroll'), (req, res) => {
    const empId = Number(req.params.employeeId);
    const target = db.prepare("SELECT id, nik, name, job_level, payroll_type FROM employees WHERE id = ? AND status = 'active'").get(empId);
    if (!target) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    if (!canAccessSalaryOf(req.authUser, target)) {
      return res.status(403).json({ error: 'Akses ditolak: Anda hanya berwenang mengatur gaji jabatan di bawah level Anda.' });
    }

    const {
      base_salary = 0,
      transport_allowance = 0,
      meal_allowance = 0,
      incentive_allowance = 0,
      other_allowance = 0,
      overtime_hourly_rate = 0,
      payroll_type,
    } = req.body || {};

    const updatedBy = `${req.authUser.name} (${req.authUser.nik})`;
    db.prepare(`
      INSERT INTO employee_salaries (employee_id, base_salary, transport_allowance, meal_allowance, incentive_allowance, other_allowance, overtime_hourly_rate, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(employee_id) DO UPDATE SET
        base_salary = excluded.base_salary,
        transport_allowance = excluded.transport_allowance,
        meal_allowance = excluded.meal_allowance,
        incentive_allowance = excluded.incentive_allowance,
        other_allowance = excluded.other_allowance,
        overtime_hourly_rate = excluded.overtime_hourly_rate,
        updated_by = excluded.updated_by,
        updated_at = datetime('now')
    `).run(
      empId,
      Math.max(0, Math.round(Number(base_salary || 0))),
      Math.max(0, Math.round(Number(transport_allowance || 0))),
      Math.max(0, Math.round(Number(meal_allowance || 0))),
      Math.max(0, Math.round(Number(incentive_allowance || 0))),
      Math.max(0, Math.round(Number(other_allowance || 0))),
      Math.max(0, Math.round(Number(overtime_hourly_rate || 0))),
      updatedBy
    );

    if (payroll_type && ['BULANAN', 'HARIAN', 'BORONGAN'].includes(payroll_type)) {
      db.prepare('UPDATE employees SET payroll_type = ? WHERE id = ?').run(payroll_type, empId);
    }

    hotCache.invalidateTags(['employees', 'payroll', 'bundle']);
    res.json({ ok: true });
  });

  router.get('/payslips', requirePortalPermission('payroll'), (req, res) => {
    const today = getTodayStr();
    const targetMonth = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : today.slice(0, 7);
    const rows = db
      .prepare(`
        SELECT p.*, e.nik, e.name, e.department, e.role, COALESCE(e.job_level, 'KARYAWAN') as job_level
        FROM payslips p
        JOIN employees e ON e.id = p.employee_id
        WHERE p.month = ?
        ORDER BY e.nik ASC
      `)
      .all(targetMonth)
      .filter((r) => canAccessSalaryOf(req.authUser, r));
    res.json(rows);
  });

  router.post('/payslips/generate', requirePortalPermission('payroll'), (req, res) => {
    const today = getTodayStr();
    const monthParam = String(req.body?.month || '').slice(0, 7);
    const targetMonth = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
    const empIdsFilter = Array.isArray(req.body?.employee_ids) ? req.body.employee_ids.map(Number) : null;

    const emps = db
      .prepare(`
        SELECT e.*, s.name as shift_name, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json,
               COALESCE(es.base_salary, 0) as base_salary,
               COALESCE(es.transport_allowance, 0) as transport_allowance,
               COALESCE(es.meal_allowance, 0) as meal_allowance,
               COALESCE(es.incentive_allowance, 0) as incentive_allowance,
               COALESCE(es.other_allowance, 0) as other_allowance,
               COALESCE(es.overtime_hourly_rate, 0) as overtime_hourly_rate
        FROM employees e
        JOIN shifts s ON s.id = e.shift_id
        LEFT JOIN employee_salaries es ON es.employee_id = e.id
        WHERE e.status = 'active'
        ORDER BY e.nik ASC
      `)
      .all()
      .filter((e) => (!empIdsFilter || empIdsFilter.includes(e.id)) && canAccessSalaryOf(req.authUser, e));

    const upsertSlip = db.prepare(`
      INSERT INTO payslips (
        employee_id, month, payroll_type, work_days_expected, present_days, leave_days, alpha_days,
        approved_overtime_minutes, base_pay, transport_pay, meal_pay, incentive_pay, other_allowance_pay,
        overtime_pay, deduction_pay, total_pay, leave_balance_after, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'draft')
      ON CONFLICT(employee_id, month) DO UPDATE SET
        payroll_type = excluded.payroll_type,
        work_days_expected = excluded.work_days_expected,
        present_days = excluded.present_days,
        leave_days = excluded.leave_days,
        alpha_days = excluded.alpha_days,
        approved_overtime_minutes = excluded.approved_overtime_minutes,
        base_pay = excluded.base_pay,
        transport_pay = excluded.transport_pay,
        meal_pay = excluded.meal_pay,
        incentive_pay = excluded.incentive_pay,
        other_allowance_pay = excluded.other_allowance_pay,
        overtime_pay = excluded.overtime_pay,
        total_pay = excluded.base_pay + excluded.transport_pay + excluded.meal_pay + excluded.incentive_pay + excluded.other_allowance_pay + excluded.overtime_pay - payslips.deduction_pay,
        leave_balance_after = excluded.leave_balance_after
    `);

    db.exec('BEGIN');
    try {
      for (const emp of emps) {
        const m = computeMonthMetricsForEmployee(emp, targetMonth);
        const pType = emp.payroll_type === 'HARIAN' ? 'HARIAN' : 'BULANAN';
        const basePay = pType === 'HARIAN' ? Number(emp.base_salary) * m.presentDays : Number(emp.base_salary);
        // Allowances calculated per attendance day
        const transportPay = Number(emp.transport_allowance) * m.presentDays;
        const mealPay = Number(emp.meal_allowance) * m.presentDays;
        const incentivePay = Number(emp.incentive_allowance) * m.presentDays;
        const otherPay = Number(emp.other_allowance) * m.presentDays;
        const overtimePay = Math.round((m.approvedOtMins / 60) * Number(emp.overtime_hourly_rate));
        const totalPay = Math.max(0, basePay + transportPay + mealPay + incentivePay + otherPay + overtimePay);

        upsertSlip.run(
          emp.id,
          targetMonth,
          pType,
          m.expectedDays,
          m.presentDays,
          m.leaveDays,
          m.alphaDays,
          m.approvedOtMins,
          basePay,
          transportPay,
          mealPay,
          incentivePay,
          otherPay,
          overtimePay,
          totalPay,
          m.leaveBalance
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      return res.status(500).json({ error: err?.message || 'Gagal menghitung slip gaji' });
    }

    hotCache.invalidateTags(['payroll', 'bundle']);
    res.json({ ok: true, count: emps.length, month: targetMonth });
  });

  router.patch('/payslips/:id', requirePortalPermission('payroll'), (req, res) => {
    const id = Number(req.params.id);
    const slip = db
      .prepare('SELECT p.*, e.job_level, e.nik FROM payslips p JOIN employees e ON e.id = p.employee_id WHERE p.id = ?')
      .get(id);
    if (!slip) return res.status(404).json({ error: 'Slip gaji tidak ditemukan' });
    if (!canAccessSalaryOf(req.authUser, slip)) {
      return res.status(403).json({ error: 'Tidak berwenang mengubah slip gaji level ini.' });
    }
    const { incentive_pay, other_allowance_pay, deduction_pay, notes } = req.body || {};
    const nextInc = incentive_pay !== undefined ? Math.max(0, Math.round(Number(incentive_pay))) : slip.incentive_pay;
    const nextOther = other_allowance_pay !== undefined ? Math.max(0, Math.round(Number(other_allowance_pay))) : slip.other_allowance_pay;
    const nextDed = deduction_pay !== undefined ? Math.max(0, Math.round(Number(deduction_pay))) : slip.deduction_pay;
    const totalPay = Math.max(
      0,
      slip.base_pay + slip.transport_pay + slip.meal_pay + nextInc + nextOther + slip.overtime_pay - nextDed
    );

    db.prepare('UPDATE payslips SET incentive_pay = ?, other_allowance_pay = ?, deduction_pay = ?, total_pay = ?, notes = ? WHERE id = ?')
      .run(nextInc, nextOther, nextDed, totalPay, notes ?? slip.notes, id);
    hotCache.invalidateTags(['payroll', 'bundle']);
    res.json({ ok: true });
  });

  router.post('/payslips/:id/publish', requirePortalPermission('payroll'), (req, res) => {
    const id = Number(req.params.id);
    const slip = db
      .prepare('SELECT p.*, e.job_level, e.nik FROM payslips p JOIN employees e ON e.id = p.employee_id WHERE p.id = ?')
      .get(id);
    if (!slip) return res.status(404).json({ error: 'Slip gaji tidak ditemukan' });
    if (!canAccessSalaryOf(req.authUser, slip)) {
      return res.status(403).json({ error: 'Tidak berwenang menerbitkan slip gaji level ini.' });
    }
    const publisher = `${req.authUser.name} (${req.authUser.nik})`;
    db.prepare("UPDATE payslips SET status = 'published', published_by = ?, published_at = datetime('now') WHERE id = ?")
      .run(publisher, id);
    hotCache.invalidateTags(['payroll', 'bundle']);
    broadcastEvent('payslip_published', { month: slip.month, employee_id: slip.employee_id });
    res.json({ ok: true });
  });

  router.post('/payslips/publish-month', requirePortalPermission('payroll'), (req, res) => {
    const targetMonth = String(req.body?.month || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
      return res.status(400).json({ error: 'Format bulan wajib YYYY-MM' });
    }
    const rows = db
      .prepare('SELECT p.id, p.employee_id, e.job_level, e.nik FROM payslips p JOIN employees e ON e.id = p.employee_id WHERE p.month = ?')
      .all(targetMonth)
      .filter((r) => canAccessSalaryOf(req.authUser, r));

    const publisher = `${req.authUser.name} (${req.authUser.nik})`;
    const upd = db.prepare("UPDATE payslips SET status = 'published', published_by = ?, published_at = datetime('now') WHERE id = ?");
    db.exec('BEGIN');
    for (const r of rows) {
      upd.run(publisher, r.id);
    }
    db.exec('COMMIT');

    hotCache.invalidateTags(['payroll', 'bundle']);
    broadcastEvent('payslip_published', { month: targetMonth });
    res.json({ ok: true, count: rows.length });
  });

  router.post('/payslips/:id/unpublish', requirePortalPermission('payroll'), (req, res) => {
    const id = Number(req.params.id);
    const slip = db
      .prepare('SELECT p.*, e.job_level, e.nik FROM payslips p JOIN employees e ON e.id = p.employee_id WHERE p.id = ?')
      .get(id);
    if (!slip) return res.status(404).json({ error: 'Slip gaji tidak ditemukan' });
    if (!canAccessSalaryOf(req.authUser, slip)) {
      return res.status(403).json({ error: 'Tidak berwenang menarik slip gaji level ini.' });
    }
    db.prepare("UPDATE payslips SET status = 'draft', published_by = NULL, published_at = NULL WHERE id = ?").run(id);
    audit(req, 'UNPUBLISH_PAYSLIP', 'payroll', id, `Mengembalikan slip gaji ${slip.nik} bulan ${slip.month} ke status Draft`);
    hotCache.invalidateTags(['payroll', 'bundle']);
    broadcastEvent('payslip_published', { month: slip.month, employee_id: slip.employee_id, status: 'draft' });
    res.json({ ok: true });
  });

  router.get('/payslips/export-xlsx', requirePortalPermission('payroll'), (req, res) => {
    const today = getTodayStr();
    const monthParam = String(req.query.month || '').slice(0, 7);
    const targetMonth = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);

    const rows = db
      .prepare(`
        SELECT p.*, e.nik, e.name, e.department, e.role, e.job_level
        FROM payslips p
        JOIN employees e ON e.id = p.employee_id
        WHERE p.month = ?
        ORDER BY e.nik ASC
      `)
      .all(targetMonth)
      .filter((r) => canAccessSalaryOf(req.authUser, r));

    const sheetRows = rows.map((r) => ({
      NIK: r.nik,
      Nama: r.name,
      Departemen: r.department,
      Jabatan: r.role,
      Jenis_Gaji: r.payroll_type === 'HARIAN' ? 'Harian' : r.payroll_type === 'BORONGAN' ? 'Borongan' : 'Bulanan',
      Hari_Kerja: r.work_days_expected,
      Hadir: r.present_days,
      Cuti_Izin: r.leave_days,
      Alpa: r.alpha_days,
      Sisa_Cuti: r.leave_balance_after,
      Lembur_Jam: Number((Number(r.approved_overtime_minutes || 0) / 60).toFixed(2)),
      Gaji_Dasar: Number(r.base_pay || 0),
      Transport: Number(r.transport_pay || 0),
      Uang_Makan: Number(r.meal_pay || 0),
      Insentif: Number(r.incentive_pay || 0),
      Tunjangan_Lain: Number(r.other_allowance_pay || 0),
      Lembur_Rp: Number(r.overtime_pay || 0),
      Potongan_Rp: Number(r.deduction_pay || 0),
      Total_Diterima: Number(r.total_pay || 0),
      Status: r.status === 'published' ? 'Terbit' : 'Draft',
      Catatan: r.notes || '',
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(
      sheetRows.length ? sheetRows : [{ Info: `Belum ada data slip gaji untuk bulan ${targetMonth}` }]
    );
    XLSX.utils.book_append_sheet(wb, ws, `Payroll_${targetMonth}`);
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    audit(req, 'EXPORT_PAYROLL_EXCEL', 'payroll', targetMonth, `Mengunduh rekap payroll Excel bulan ${targetMonth} (${rows.length} karyawan)`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="rekap-gaji-pkg-${targetMonth}.xlsx"`);
    res.send(buf);
  });

  router.get('/my/payslips', requireAuth, (req, res) => {
    const rows = db
      .prepare(`
        SELECT p.*, e.nik, e.name, e.department, e.role, e.job_level
        FROM payslips p
        JOIN employees e ON e.id = p.employee_id
        WHERE p.employee_id = ? AND p.status = 'published'
        ORDER BY p.month DESC
      `)
      .all(req.authUser.id);
    res.json(rows);
  });

  // --- Settings ---
  router.get('/settings', (req, res) => {
    cachedJson(req, res, { key: 'settings:api', ttlMs: 60000, tags: ['settings'] }, () => getSettingsMap());
  });

  router.patch('/settings', requireAuth, (req, res) => {
    const updates = req.body || {};
    const keys = Object.keys(updates);
    if (
      updates.auto_update_enabled !== undefined &&
      !hasSuperPermission(req.authUser, 'system_maintenance')
    ) {
      return res.status(403).json({
        error: 'Hanya Super User atau akun terotorisasi Sistem yang dapat mengubah pengaturan Auto-Sync.',
      });
    }
    const testingOnlyKeys = new Set(['lock_checkout_to_shift', 'min_scan_gap_minutes']);
    const isTestingPatch = keys.length > 0 && keys.every((k) => testingOnlyKeys.has(k));
    const allowedSettings =
      hasPortalPermission(req.authUser, 'shifts_locations') ||
      (isTestingPatch && hasSuperPermission(req.authUser, 'attendance_testing'));
    if (!allowedSettings) {
      return res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki izin mengubah pengaturan ini.' });
    }
    const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    db.exec('BEGIN');
    for (const [k, v] of Object.entries(updates)) {
      upsert.run(k, String(v));
    }
    db.exec('COMMIT');
    audit(req, 'UPDATE_SETTINGS', 'settings', 'global', `Memperbarui pengaturan sistem (${Object.keys(updates).join(', ')})`, null, updates);
    hotCache.invalidateTags(['settings', 'bundle']);
    broadcastEvent('settings_updated', updates);
    res.json({ ok: true, settings: getSettingsMap() });
  });

  // --- Audit Logs (Super User & Penerima Otorisasi audit_logs) ---
  router.get('/audit-logs', requireSuperPermission('audit_logs'), (req, res) => {
    const { action, entity_type, search, limit = '200' } = req.query;
    const conds = ['1=1'];
    const params = [];
    if (action && action !== 'ALL') {
      conds.push('action = ?');
      params.push(String(action));
    }
    if (entity_type && entity_type !== 'ALL') {
      conds.push('entity_type = ?');
      params.push(String(entity_type));
    }
    if (search && String(search).trim()) {
      const q = `%${String(search).trim().toLowerCase()}%`;
      conds.push('(LOWER(actor_name) LIKE ? OR LOWER(actor_nik) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(action) LIKE ?)');
      params.push(q, q, q, q);
    }
    params.push(Math.min(500, Math.max(10, Number(limit) || 200)));
    const rows = db
      .prepare(`SELECT * FROM audit_logs WHERE ${conds.join(' AND ')} ORDER BY id DESC LIMIT ?`)
      .all(...params);
    res.json(rows);
  });

  // --- Import Massal Karyawan (Excel .xlsx / CSV) ---
  router.get('/employees/import-template', requirePortalPermission('employees'), (_req, res) => {
    const sampleRows = [
      {
        NIK: 'PKG-101',
        Nama: 'Budi Santoso',
        Email: 'budi@pkg.co.id',
        Departemen: 'Operasional',
        Jabatan: 'Staff Operasional',
        Gender: 'L',
        Shift_Code: 'REG',
        Mode_Absensi: 'TERMINAL_FACE',
        Tipe_Payroll: 'BULANAN',
        Level_Jabatan: 'KARYAWAN',
        No_HP: '081234567890',
        Kuota_Cuti: 12,
        PIN: '1234',
      },
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = [
      { wch: 12 }, { wch: 24 }, { wch: 24 }, { wch: 20 }, { wch: 22 },
      { wch: 8 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 16 },
      { wch: 16 }, { wch: 12 }, { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Karyawan');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="template-import-karyawan-pkg.xlsx"');
    res.send(buf);
  });

  router.post('/employees/import', requirePortalPermission('employees'), (req, res) => {
    const { fileBase64 } = req.body || {};
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      return res.status(400).json({ error: 'File Excel/CSV wajib diunggah.' });
    }
    let rows = [];
    try {
      const cleanB64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
      const buf = Buffer.from(cleanB64, 'base64');
      const wb = XLSX.read(buf, { type: 'buffer' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) return res.status(400).json({ error: 'File Excel kosong.' });
      rows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
    } catch (err) {
      return res.status(400).json({ error: `Gagal membaca file Excel/CSV: ${err?.message || 'format tidak valid'}` });
    }

    if (!rows.length) {
      return res.status(400).json({ error: 'Tidak ada baris data pada file.' });
    }

    const shifts = db.prepare('SELECT id, code, name FROM shifts').all();
    const firstShiftId = shifts[0]?.id || 1;
    const findShiftId = (val) => {
      const s = String(val || '').trim().toLowerCase();
      if (!s) return firstShiftId;
      const found = shifts.find((x) => x.code.toLowerCase() === s || x.name.toLowerCase() === s);
      return found ? found.id : firstShiftId;
    };

    const pick = (obj, keys) => {
      for (const k of keys) {
        if (obj[k] !== undefined && String(obj[k]).trim() !== '') return String(obj[k]).trim();
      }
      return '';
    };

    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    const errors = [];

    db.exec('BEGIN');
    try {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const rowNum = i + 2;
        const nik = pick(r, ['NIK', 'nik', 'Nip', 'NIP']).toUpperCase();
        const name = pick(r, ['Nama', 'nama', 'Name', 'name', 'NAMA']);
        const deptName = pick(r, ['Departemen', 'departemen', 'Department', 'department']) || 'Operasional';
        const role = pick(r, ['Jabatan', 'jabatan', 'Role', 'role']) || 'Staff';
        if (!nik || !name) {
          skipped++;
          errors.push(`Baris ${rowNum}: NIK dan Nama wajib diisi.`);
          continue;
        }
        if (nik === 'A001') {
          skipped++;
          errors.push(`Baris ${rowNum}: NIK A001 tidak dapat ditimpa via import.`);
          continue;
        }

        const emailRaw = pick(r, ['Email', 'email']);
        const cleanEmail = emailRaw ? emailRaw.toLowerCase() : null;
        const genderRaw = pick(r, ['Gender', 'gender', 'JK', 'Jenis_Kelamin']).toUpperCase();
        const gender = genderRaw === 'P' || genderRaw === 'WANITA' || genderRaw === 'PEREMPUAN' ? 'P' : 'L';
        const shiftId = findShiftId(pick(r, ['Shift_Code', 'Shift', 'shift_code', 'shift']));
        const modeRaw = pick(r, ['Mode_Absensi', 'attendance_mode', 'Mode']).toUpperCase();
        const mode = ['TERMINAL_FACE', 'MOBILE_GPS', 'BOTH'].includes(modeRaw) ? modeRaw : 'TERMINAL_FACE';
        const payrollRaw = pick(r, ['Tipe_Payroll', 'payroll_type', 'Payroll']).toUpperCase();
        const payrollType = ['BULANAN', 'HARIAN', 'BORONGAN'].includes(payrollRaw) ? payrollRaw : 'BULANAN';
        const levelRaw = pick(r, ['Level_Jabatan', 'job_level', 'Level']).toUpperCase();
        const jobLevel = JOB_LEVELS.includes(levelRaw) ? levelRaw : 'KARYAWAN';
        const phone = pick(r, ['No_HP', 'HP', 'phone', 'Phone']);
        const quota = Number(pick(r, ['Kuota_Cuti', 'leave_quota'])) || 12;
        const pin = pick(r, ['PIN', 'pin']) || '1234';

        const deptObj = resolveDepartmentFields({ department: deptName });
        const existing = db.prepare('SELECT id FROM employees WHERE UPPER(nik) = ?').get(nik);
        if (existing) {
          db.prepare(`
            UPDATE employees
            SET name = ?, email = COALESCE(?, email), department = ?, department_id = ?, role = ?,
                shift_id = ?, phone = ?, gender = ?, leave_quota = ?, job_level = ?, payroll_type = ?, attendance_mode = ?
            WHERE id = ?
          `).run(name, cleanEmail, deptObj ? deptObj.name : deptName, deptObj ? deptObj.id : null, role, shiftId, phone, gender, quota, jobLevel, payrollType, mode, existing.id);
          updated++;
        } else {
          db.prepare(`
            INSERT INTO employees (nik, name, email, department, department_id, role, pin, shift_id, avatar_color, phone, gender, leave_quota, system_role, job_level, payroll_type, attendance_mode, location_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, '#1F1629', ?, ?, ?, 'USER', ?, ?, ?, 1)
          `).run(nik, name, cleanEmail, deptObj ? deptObj.name : deptName, deptObj ? deptObj.id : null, role, hashPin(pin), shiftId, phone, gender, quota, jobLevel, payrollType, mode);
          inserted++;
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      return res.status(500).json({ error: err?.message || 'Gagal mengimpor data karyawan.' });
    }

    audit(req, 'IMPORT_EMPLOYEES', 'employee', 'bulk', `Import massal karyawan: ${inserted} baru, ${updated} diperbarui, ${skipped} dilewati`);
    hotCache.invalidateTags(['employees', 'departments', 'dashboard', 'bundle']);
    broadcastEvent('employee_updated', { action: 'IMPORT', inserted, updated });
    res.json({ ok: true, inserted, updated, skipped, errors: errors.slice(0, 20) });
  });

  // --- Export Laporan Excel (.xlsx) Multi-Sheet ---
  router.get('/attendance/export-xlsx', requirePortalPermission('attendance'), (req, res) => {
    const today = getTodayStr();
    const monthParam = String(req.query.month || '').slice(0, 7);
    const targetMonth = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
    const startDate = String(req.query.start_date || `${targetMonth}-01`);
    const endDate = String(req.query.end_date || `${targetMonth}-31`);

    const emps = db
      .prepare(`
        SELECT e.*, s.name as shift_name, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json
        FROM employees e JOIN shifts s ON s.id = e.shift_id
        WHERE e.status = 'active'
        ORDER BY e.nik ASC
      `)
      .all();

    const summarySheetRows = emps.map((emp) => {
      const m = computeMonthMetricsForEmployee(emp, targetMonth);
      return {
        NIK: emp.nik,
        Nama: emp.name,
        Departemen: emp.department,
        Jabatan: emp.role,
        Shift: emp.shift_name,
        Hari_Kerja: m.expectedDays,
        Hadir: m.presentDays,
        Tepat_Waktu: m.onTimeDays,
        Terlambat: m.lateDays,
        Total_Telat_Menit: m.totalLateMins,
        Cuti_Izin: m.leaveDays,
        Alpa: m.alphaDays,
        Lembur_Disetujui_Jam: Number((m.approvedOtMins / 60).toFixed(2)),
        Sisa_Cuti: m.leaveBalance,
      };
    });

    const attRows = db
      .prepare(`
        SELECT a.date, e.nik, e.name, e.department, s.name as shift_name,
               a.clock_in, a.clock_out, a.status, a.work_mode, a.method_in,
               a.late_minutes, a.work_minutes, a.overtime_minutes, a.face_confidence, a.location_in, a.notes
        FROM attendance a
        JOIN employees e ON e.id = a.employee_id
        JOIN shifts s ON s.id = e.shift_id
        WHERE a.date >= ? AND a.date <= ?
        ORDER BY a.date DESC, e.nik ASC
      `)
      .all(startDate, endDate)
      .map((r) => ({
        Tanggal: r.date,
        NIK: r.nik,
        Nama: r.name,
        Departemen: r.department,
        Shift: r.shift_name,
        Jam_Masuk: r.clock_in || '-',
        Jam_Pulang: r.clock_out || '-',
        Status: r.status,
        Mode: r.work_mode,
        Metode: r.method_in || '-',
        Telat_Menit: r.late_minutes || 0,
        Kerja_Menit: r.work_minutes || 0,
        Lembur_Menit: r.overtime_minutes || 0,
        Akurasi_Wajah: r.face_confidence || 0,
        Lokasi: r.location_in || '-',
        Catatan: r.notes || '',
      }));

    const otRows = db
      .prepare(`
        SELECT o.date, e.nik, e.name, e.department, o.start_time, o.end_time,
               o.duration_minutes, o.task_description, o.status, o.submitted_by, o.reviewed_by
        FROM overtime_logs o
        JOIN employees e ON e.id = o.employee_id
        WHERE o.date >= ? AND o.date <= ?
        ORDER BY o.date DESC, o.id DESC
      `)
      .all(startDate, endDate)
      .map((o) => ({
        Tanggal: o.date,
        NIK: o.nik,
        Nama: o.name,
        Departemen: o.department,
        Mulai: o.start_time,
        Selesai: o.end_time || '-',
        Durasi_Menit: o.duration_minutes || 0,
        Uraian: o.task_description,
        Status: o.status,
        Diajukan_Oleh: o.submitted_by || '-',
        Disetujui_Oleh: o.reviewed_by || '-',
      }));

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(summarySheetRows.length ? summarySheetRows : [{ Info: 'Tidak ada data' }]);
    const ws2 = XLSX.utils.json_to_sheet(attRows.length ? attRows : [{ Info: 'Tidak ada data absensi' }]);
    const ws3 = XLSX.utils.json_to_sheet(otRows.length ? otRows : [{ Info: 'Tidak ada data lembur' }]);
    XLSX.utils.book_append_sheet(wb, ws1, `Rekap_${targetMonth}`);
    XLSX.utils.book_append_sheet(wb, ws2, 'Detail_Absensi');
    XLSX.utils.book_append_sheet(wb, ws3, 'Lembur');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    audit(req, 'EXPORT_EXCEL', 'attendance', targetMonth, `Mengunduh laporan Excel absensi periode ${startDate} s/d ${endDate}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="laporan-absensi-pkg-${targetMonth}.xlsx"`);
    res.send(buf);
  });

  // --- Holidays / Tanggal Merah ---
  router.get('/holidays', (req, res) => {
    cachedJson(req, res, { key: 'holidays:all', ttlMs: 60000, tags: ['holidays'] }, () => {
      return db.prepare('SELECT date, name FROM holidays ORDER BY date ASC').all();
    });
  });

  router.post('/holidays', requirePortalPermission('shifts_locations'), (req, res) => {
    const { date, name } = req.body || {};
    if (!date || !name) {
      return res.status(400).json({ error: 'Tanggal dan nama hari libur wajib diisi' });
    }
    db.prepare('INSERT INTO holidays (date, name) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET name = excluded.name')
      .run(String(date).slice(0, 10), String(name).trim());
    hotCache.invalidateTags(['holidays', 'bundle']);
    broadcastEvent('settings_updated', { action: 'HOLIDAY_ADDED', date });
    res.status(201).json({ ok: true });
  });

  router.delete('/holidays/:date', requirePortalPermission('shifts_locations'), (req, res) => {
    db.prepare('DELETE FROM holidays WHERE date = ?').run(String(req.params.date).slice(0, 10));
    hotCache.invalidateTags(['holidays', 'bundle']);
    broadcastEvent('settings_updated', { action: 'HOLIDAY_REMOVED', date: req.params.date });
    res.json({ ok: true });
  });

  // --- Papan Pengumuman Internal ---
  router.get('/announcements', requireAuth, (req, res) => {
    const showAll = req.query.all === '1' && canOpenPortal(req.authUser);
    const today = getTodayStr();
    const rows = showAll
      ? db.prepare('SELECT * FROM announcements ORDER BY is_pinned DESC, id DESC').all()
      : db
          .prepare(`
            SELECT * FROM announcements
            WHERE is_active = 1 AND (expires_at IS NULL OR TRIM(expires_at) = '' OR expires_at >= ?)
            ORDER BY is_pinned DESC, id DESC
            LIMIT 20
          `)
          .all(today);
    res.json(rows.map((a) => ({ ...a, is_pinned: Boolean(a.is_pinned), is_active: Boolean(a.is_active) })));
  });

  router.post('/announcements', requireHrAdmin, (req, res) => {
    const { title, content, category = 'INFO', is_pinned = false, is_active = true, expires_at = null } = req.body || {};
    if (!title || !String(title).trim() || !content || !String(content).trim()) {
      return res.status(400).json({ error: 'Judul dan isi pengumuman wajib diisi.' });
    }
    const cat = ['INFO', 'PENTING', 'LIBUR', 'PAYROLL'].includes(String(category).toUpperCase())
      ? String(category).toUpperCase()
      : 'INFO';
    const exp = expires_at && String(expires_at).trim() ? String(expires_at).trim().slice(0, 10) : null;
    const creator = `${req.authUser.name} (${req.authUser.nik})`;
    const info = db
      .prepare(`
        INSERT INTO announcements (title, content, category, is_pinned, is_active, expires_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(String(title).trim(), String(content).trim(), cat, is_pinned ? 1 : 0, is_active ? 1 : 0, exp, creator);
    audit(req, 'CREATE_ANNOUNCEMENT', 'announcement', info.lastInsertRowid, `Membuat pengumuman "${String(title).trim()}" (${cat})`);
    hotCache.invalidateTags(['announcement', 'bundle']);
    broadcastEvent('announcement_updated', { action: 'CREATE', id: info.lastInsertRowid });
    res.status(201).json({ ok: true, id: info.lastInsertRowid });
  });

  router.patch('/announcements/:id', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
    const { title, content, category, is_pinned, is_active, expires_at } = req.body || {};
    const cat =
      category && ['INFO', 'PENTING', 'LIBUR', 'PAYROLL'].includes(String(category).toUpperCase())
        ? String(category).toUpperCase()
        : existing.category;
    const exp =
      expires_at !== undefined
        ? expires_at && String(expires_at).trim()
          ? String(expires_at).trim().slice(0, 10)
          : null
        : existing.expires_at;
    db.prepare(`
      UPDATE announcements
      SET title = ?, content = ?, category = ?, is_pinned = ?, is_active = ?, expires_at = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      title !== undefined ? String(title).trim() : existing.title,
      content !== undefined ? String(content).trim() : existing.content,
      cat,
      is_pinned !== undefined ? (is_pinned ? 1 : 0) : existing.is_pinned,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      exp,
      id
    );
    audit(req, 'UPDATE_ANNOUNCEMENT', 'announcement', id, `Memperbarui pengumuman #${id}`);
    hotCache.invalidateTags(['announcement', 'bundle']);
    broadcastEvent('announcement_updated', { action: 'UPDATE', id });
    res.json({ ok: true });
  });

  router.delete('/announcements/:id', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
    db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
    audit(req, 'DELETE_ANNOUNCEMENT', 'announcement', id, `Menghapus pengumuman "${existing.title}"`);
    hotCache.invalidateTags(['announcement', 'bundle']);
    broadcastEvent('announcement_updated', { action: 'DELETE', id });
    res.json({ ok: true });
  });

  // --- Locations & Radius Geofence ---
  router.get('/locations', (req, res) => {
    cachedJson(req, res, { key: 'locations:all', ttlMs: 60000, tags: ['locations'] }, () => {
      return db
        .prepare('SELECT * FROM locations ORDER BY id ASC')
        .all()
        .map((l) => ({ ...l, is_active: Boolean(l.is_active) }));
    });
  });

  router.post('/locations', requirePortalPermission('shifts_locations'), (req, res) => {
    const { name, address = '', lat, lng, radius_meters = 150 } = req.body || {};
    if (!name || lat === undefined || lng === undefined) {
      return res.status(400).json({ error: 'Nama tempat, latitude, dan longitude wajib diisi' });
    }
    const info = db
      .prepare('INSERT INTO locations (name, address, lat, lng, radius_meters, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run(String(name).trim(), String(address).trim(), Number(lat), Number(lng), Math.max(20, Number(radius_meters || 150)));
    hotCache.invalidateTags(['locations', 'employees', 'bundle']);
    broadcastEvent('settings_updated', { action: 'LOCATION_CREATED', id: info.lastInsertRowid });
    res.status(201).json({ ok: true, id: info.lastInsertRowid });
  });

  router.patch('/locations/:id', requirePortalPermission('shifts_locations'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM locations WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Lokasi tidak ditemukan' });
    const { name, address, lat, lng, radius_meters, is_active } = req.body || {};
    db.prepare(`
      UPDATE locations SET name = ?, address = ?, lat = ?, lng = ?, radius_meters = ?, is_active = ? WHERE id = ?
    `).run(
      name ?? existing.name,
      address ?? existing.address,
      lat !== undefined ? Number(lat) : existing.lat,
      lng !== undefined ? Number(lng) : existing.lng,
      radius_meters !== undefined ? Math.max(20, Number(radius_meters)) : existing.radius_meters,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      id
    );
    hotCache.invalidateTags(['locations', 'employees', 'bundle']);
    broadcastEvent('settings_updated', { action: 'LOCATION_UPDATED', id });
    res.json({ ok: true });
  });

  router.delete('/locations/:id', requirePortalPermission('shifts_locations'), (req, res) => {
    const id = Number(req.params.id);
    if (id === 1) {
      return res.status(400).json({ error: 'Lokasi utama kantor tidak dapat dihapus' });
    }
    db.prepare('UPDATE employees SET location_id = 1 WHERE location_id = ?').run(id);
    db.prepare('DELETE FROM locations WHERE id = ?').run(id);
    hotCache.invalidateTags(['locations', 'employees', 'bundle']);
    broadcastEvent('settings_updated', { action: 'LOCATION_DELETED', id });
    res.json({ ok: true });
  });

  function extractMapsUrlInfo(rawUrl) {
    let lat = null;
    let lng = null;
    let name = '';

    const exactPin = rawUrl.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    const atCoord = rawUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const qpCoord = rawUrl.match(/[?&](?:q|ll|query|destination|center)=(-?\d+\.\d+)[,%2C+\s]+(-?\d+\.\d+)/i);

    if (exactPin) {
      lat = Number(exactPin[1]);
      lng = Number(exactPin[2]);
    } else if (atCoord) {
      lat = Number(atCoord[1]);
      lng = Number(atCoord[2]);
    } else if (qpCoord) {
      lat = Number(qpCoord[1]);
      lng = Number(qpCoord[2]);
    }

    const placeMatch = rawUrl.match(/\/maps\/place\/([^/@?]+)/i);
    if (placeMatch) {
      try {
        name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
      } catch {
        name = placeMatch[1].replace(/\+/g, ' ').trim();
      }
    } else {
      try {
        const u = new URL(rawUrl);
        const q = u.searchParams.get('q') || '';
        if (q && !/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(q)) {
          name = q.trim();
        }
      } catch {
        // ignore URL parse error
      }
    }

    return { lat, lng, name };
  }

  async function reverseGeocodeNominatim(lat, lng) {
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&accept-language=id`,
        { headers: { 'User-Agent': 'PKGAbsensi/1.0' } }
      );
      if (!r.ok) return { name: '', address: '' };
      const j = await r.json();
      const shortAddr = [
        j.address?.road,
        j.address?.suburb || j.address?.village || j.address?.neighbourhood,
        j.address?.city || j.address?.town || j.address?.county || j.address?.state,
      ]
        .filter(Boolean)
        .join(', ');
      const placeTitle =
        j.name ||
        j.address?.building ||
        j.address?.office ||
        j.address?.amenity ||
        j.address?.road ||
        '';
      return { name: placeTitle, address: shortAddr || j.display_name || '' };
    } catch {
      return { name: '', address: '' };
    }
  }

  // Resolve Google Maps link (including maps.app.goo.gl shortlinks), coordinates, or place name search
  router.post('/locations/resolve-gmaps', requireHrAdmin, async (req, res) => {
    let searchQuery = String(req.body?.query || '').trim();
    const rawQuery = searchQuery;
    if (!rawQuery) {
      return res.status(400).json({ error: 'Masukkan link Google Maps atau nama tempat.' });
    }

    // 1. Direct "lat, lng" input
    const coordMatch = rawQuery.match(/^(-?\d+\.\d+)\s*[,\s]\s*(-?\d+\.\d+)$/);
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lng = Number(coordMatch[2]);
      const geo = await reverseGeocodeNominatim(lat, lng);
      return res.json({
        results: [
          {
            name: geo.name || 'Lokasi GPS',
            address: geo.address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
            lat,
            lng,
            source: 'COORDS',
          },
        ],
      });
    }

    // 2. Google Maps URL (full link or maps.app.goo.gl short share link)
    if (/^https?:\/\//i.test(rawQuery)) {
      let parsedUrl;
      try {
        parsedUrl = new URL(rawQuery);
      } catch {
        return res.status(400).json({ error: 'Format link URL tidak valid.' });
      }
      const host = parsedUrl.hostname.toLowerCase();
      const allowedHost =
        host === 'maps.app.goo.gl' ||
        host === 'goo.gl' ||
        host === 'maps.google.com' ||
        host.endsWith('.google.com') ||
        host.endsWith('.google.co.id');
      if (!allowedHost) {
        return res.status(400).json({
          error: 'Gunakan link resmi Google Maps (google.com/maps atau maps.app.goo.gl).',
        });
      }

      let resolvedUrl = rawQuery;
      let parsed = extractMapsUrlInfo(resolvedUrl);
      let htmlMetaTitle = '';

      if (parsed.lat === null || parsed.lng === null || host === 'maps.app.goo.gl' || host === 'goo.gl') {
        try {
          const resp = await fetch(rawQuery, {
            redirect: 'follow',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            },
          });
          if (resp.url) {
            resolvedUrl = resp.url;
            parsed = extractMapsUrlInfo(resolvedUrl);
          }
          if (parsed.lat === null || parsed.lng === null || !parsed.name) {
            const html = await resp.text();
            const htmlPin = html.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || html.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
            const llMatch = html.match(/center=(-?\d+\.\d+)%2C(-?\d+\.\d+)/i);
            if (parsed.lat === null && htmlPin) {
              parsed.lat = Number(htmlPin[1]);
              parsed.lng = Number(htmlPin[2]);
            } else if (parsed.lat === null && llMatch) {
              parsed.lat = Number(llMatch[1]);
              parsed.lng = Number(llMatch[2]);
            }
            const ogTitle = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i);
            if (ogTitle && ogTitle[1]) {
              htmlMetaTitle = ogTitle[1]
                .replace(/\s*·\s*Google Maps.*$/i, '')
                .replace(/\s*-\s*Google Maps.*$/i, '')
                .trim();
            }
          }
        } catch {
          // fallback below
        }
      }

      if (parsed.lat !== null && parsed.lng !== null && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) {
        const geo = await reverseGeocodeNominatim(parsed.lat, parsed.lng);
        const finalName = parsed.name || htmlMetaTitle || geo.name || 'Titik Google Maps';
        return res.json({
          results: [
            {
              name: finalName,
              address: geo.address || '',
              lat: parsed.lat,
              lng: parsed.lng,
              source: 'GOOGLE_MAPS_LINK',
            },
          ],
        });
      }

      // Fallback: if link carried only place name or title, search via Nominatim
      const fallbackText = parsed.name || htmlMetaTitle;
      if (!fallbackText) {
        return res.status(422).json({
          error: 'Koordinat tidak terbaca dari link pendek tersebut. Salin URL panjang dari address bar browser Google Maps atau cari nama tempat.',
        });
      }
      searchQuery = fallbackText;
    }

    // 3. Fast Autocomplete Search (Google Places API if configured, otherwise Photon + Nominatim fallback)
    const gmapsKey = (getSettingsMap().google_maps_api_key || '').trim();
    const qEncoded = encodeURIComponent(searchQuery);

    if (gmapsKey) {
      try {
        const gpResp = await fetch(
          `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${qEncoded}&region=id&language=id&key=${encodeURIComponent(gmapsKey)}`
        );
        if (gpResp.ok) {
          const gpData = await gpResp.json();
          if (Array.isArray(gpData.results) && gpData.results.length > 0) {
            return res.json({
              results: gpData.results.slice(0, 6).map((p) => ({
                name: p.name || searchQuery,
                address: p.formatted_address || '',
                lat: Number(p.geometry?.location?.lat || 0),
                lng: Number(p.geometry?.location?.lng || 0),
                source: 'GOOGLE_PLACES',
              })),
            });
          }
        }
      } catch {
        // fallback cleanly
      }
    }

    try {
      // Photon API: very responsive type-ahead geocoder biased around Indonesia
      const phResp = await fetch(
        `https://photon.komoot.io/api/?q=${qEncoded}&limit=8&lat=-6.2297&lon=106.8295`
      );
      let results = [];
      if (phResp.ok) {
        const phJson = await phResp.json();
        const feats = Array.isArray(phJson.features) ? phJson.features : [];
        results = feats
          .filter((f) => !f.properties?.countrycode || f.properties.countrycode === 'ID')
          .slice(0, 6)
          .map((f) => {
            const p = f.properties || {};
            const coords = f.geometry?.coordinates || [0, 0];
            const addr = [p.street, p.locality, p.district, p.city || p.county, p.state]
              .filter(Boolean)
              .join(', ');
            return {
              name: p.name || p.street || searchQuery,
              address: addr || p.country || '',
              lat: Number(coords[1]),
              lng: Number(coords[0]),
              source: 'MAP_AUTOCOMPLETE',
            };
          })
          .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.lat !== 0);
      }

      // Fallback to Nominatim if Photon returned empty
      if (results.length === 0) {
        const nomResp = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=id&limit=6&accept-language=id&q=${qEncoded}`,
          { headers: { 'User-Agent': 'PKGAbsensi/1.0' } }
        );
        if (nomResp.ok) {
          const list = await nomResp.json();
          results = (Array.isArray(list) ? list : []).map((item) => {
            const shortAddr = [
              item.address?.road,
              item.address?.suburb || item.address?.village,
              item.address?.city || item.address?.town || item.address?.county || item.address?.state,
            ]
              .filter(Boolean)
              .join(', ');
            return {
              name:
                item.name ||
                item.address?.building ||
                item.address?.amenity ||
                item.display_name?.split(',')[0] ||
                searchQuery,
              address: shortAddr || item.display_name || '',
              lat: Number(item.lat),
              lng: Number(item.lon),
              source: 'MAP_AUTOCOMPLETE',
            };
          });
        }
      }

      return res.json({ results });
    } catch {
      return res.status(502).json({ error: 'Gagal menghubungi layanan pencarian peta.' });
    }
  });

  // --- System Self-Update via GitHub ---
  let updateInProgress = false;

  async function runCmd(bin, args, timeoutMs = 60000) {
    const resolvedBin =
      bin === 'npm' && process.platform === 'win32' ? 'npm.cmd' : bin;
    return execFileAsync(resolvedBin, args, {
      cwd: REPO_ROOT,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      shell: process.platform === 'win32' && resolvedBin.endsWith('.cmd'),
    });
  }

  router.get('/system/backup', requireSuperPermission('system_maintenance'), (_req, res) => {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    const tmpFile = path.join(os.tmpdir(), `absensi-pkg-backup-${stamp}-${Date.now()}.db`);
    try {
      const safePath = tmpFile.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${safePath}'`);
      res.download(tmpFile, `absensi-pkg-backup-${stamp}.db`, () => {
        try {
          if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
        } catch {
          // ignore temp cleanup
        }
      });
    } catch (err) {
      res.status(500).json({ error: err?.message || 'Gagal membuat backup database SQLite.' });
    }
  });

  router.get('/system/update-status', requireSuperPermission('system_maintenance'), async (req, res) => {
    const checkRemote = req.query.checkRemote === '1';
    try {
      const [{ stdout: hashOut }, { stdout: msgOut }, { stdout: dateOut }, { stdout: branchOut }, { stdout: remoteOut }] =
        await Promise.all([
          runCmd('git', ['rev-parse', '--short', 'HEAD']),
          runCmd('git', ['log', '-1', '--pretty=%s']),
          runCmd('git', ['log', '-1', '--pretty=%ci']),
          runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
          runCmd('git', ['config', '--get', 'remote.origin.url']).catch(() => ({ stdout: '' })),
        ]);

      const branch = branchOut.trim() || 'main';
      let remoteError = null;
      let pendingCommits = [];

      if (checkRemote) {
        try {
          await runCmd('git', ['fetch', 'origin', branch], 20000);
          const { stdout: logOut } = await runCmd('git', [
            'log',
            `HEAD..origin/${branch}`,
            '--pretty=%h|%s|%ci',
          ]);
          pendingCommits = logOut
            .trim()
            .split('\n')
            .filter(Boolean)
            .map((line) => {
              const [hash, message, date] = line.split('|');
              return { hash, message, date };
            });
        } catch (err) {
          remoteError =
            err?.stderr?.trim() ||
            err?.message ||
            'Gagal menghubungi remote GitHub (cek koneksi/izin repo private di server).';
        }
      }

      const autoUpdateEnabled = getRawSetting('auto_update_enabled', 'true') === 'true';

      res.json({
        ok: true,
        commit: hashOut.trim(),
        message: msgOut.trim(),
        date: dateOut.trim(),
        branch,
        remoteUrl: remoteOut.trim().replace(/\/\/[^@]+@/, '//'),
        updatesAvailableCount: pendingCommits.length,
        pendingCommits,
        remoteError,
        updating: updateInProgress,
        autoUpdateEnabled,
        isProduction: process.env.NODE_ENV === 'production',
      });
    } catch (err) {
      res.status(500).json({
        error: err?.message || 'Direktori ini belum terhubung ke Git repository.',
      });
    }
  });

  async function executeSystemUpdate() {
    if (updateInProgress) {
      return { ok: false, status: 409, error: 'Proses update sedang berjalan, tunggu sebentar.' };
    }
    updateInProgress = true;
    const steps = [];
    try {
      const { stdout: branchOut } = await runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
      const branch = branchOut.trim() || 'main';
      const { stdout: oldHashOut } = await runCmd('git', ['rev-parse', 'HEAD']);
      const oldHash = oldHashOut.trim();

      await runCmd('git', ['fetch', 'origin', branch], 30000);
      const { stdout: remoteHashOut } = await runCmd('git', ['rev-parse', `origin/${branch}`]);
      const remoteHash = remoteHashOut.trim();
      const updated = oldHash !== remoteHash;

      let backendChanged = false;
      let frontendChanged = false;
      if (updated) {
        const { stdout: diffOut } = await runCmd('git', ['diff', '--name-only', oldHash, remoteHash]);
        const changedFiles = diffOut.trim().split('\n').filter(Boolean);
        backendChanged = changedFiles.some((f) => f.startsWith('server/'));
        frontendChanged = changedFiles.some(
          (f) => f.startsWith('apps/') || f.startsWith('packages/')
        );
        const depsChanged = changedFiles.some(
          (f) => f.endsWith('package.json') || f === 'package-lock.json'
        );
        const dockerChanged = changedFiles.some(
          (f) => f === 'Dockerfile' || f === 'docker-compose.yml'
        );

        await runCmd('git', ['reset', '--hard', `origin/${branch}`], 20000);
        steps.push(`git sync: diperbarui ke origin/${branch} (${remoteHash.slice(0, 7)})`);

        try {
          if (depsChanged) {
            await runCmd('npm', ['install', '--include=dev'], 180000);
            steps.push('npm install: dependensi diperbarui');
          }
          // Syntax & integrity verification before accepting update
          const serverFiles = ['server/src/index.js', 'server/src/routes.js', 'server/src/db.js', 'server/src/auth.js'];
          for (const sf of serverFiles) {
            await runCmd('node', ['--check', sf], 15000);
          }
          steps.push('verifikasi syntax backend: lolos (node --check)');

          if (frontendChanged || depsChanged) {
            await runCmd('npm', ['run', 'build'], 180000);
            steps.push('npm run build: Portal HR & Mobile Karyawan selesai di-build');
          }
          db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('last_update_error', '')").run();
        } catch (verifyErr) {
          const reason = verifyErr?.stderr?.trim() || verifyErr?.message || 'Build/verifikasi gagal';
          steps.push(`GAGAL verifikasi/build: ${reason}`);
          // Automatic rollback to previous working commit
          await runCmd('git', ['reset', '--hard', oldHash], 20000);
          steps.push(`ROLLBACK otomatis ke commit stabil sebelumnya (${oldHash.slice(0, 7)})`);
          if (frontendChanged || depsChanged) {
            await runCmd('npm', ['run', 'build'], 180000).catch(() => {});
          }
          db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('last_update_error', ?)").run(
            `${new Date().toISOString()} — Rollback ke ${oldHash.slice(0, 7)}: ${reason.slice(0, 300)}`
          );
          writeAuditLog({
            actor: { id: null, nik: 'SYSTEM', name: 'Auto-Update Guard' },
            action: 'AUTO_UPDATE_ROLLBACK',
            entityType: 'system',
            entityId: remoteHash.slice(0, 7),
            summary: `Auto-update gagal & di-rollback ke ${oldHash.slice(0, 7)}: ${reason.slice(0, 200)}`,
          });
          hotCache.invalidateTags(['settings']);
          return {
            ok: false,
            status: 500,
            rolledBack: true,
            commit: oldHash.slice(0, 7),
            error: `Update dibatalkan & otomatis di-rollback ke versi stabil (${oldHash.slice(0, 7)}): ${reason}`,
            steps,
          };
        }

        if (dockerChanged) {
          steps.push('Catatan: Dockerfile/docker-compose.yml ikut berubah (rebuild container disarankan jika ada paket OS baru).');
        }
        if (backendChanged) {
          steps.push('Backend diperbarui — server akan restart otomatis untuk memuat perubahan.');
        }
        writeAuditLog({
          actor: { id: null, nik: 'SYSTEM', name: 'Auto-Update' },
          action: 'SYSTEM_UPDATE',
          entityType: 'system',
          entityId: remoteHash.slice(0, 7),
          summary: `Sistem berhasil diperbarui ke commit ${remoteHash.slice(0, 7)}`,
        });
      } else {
        steps.push('Tidak ada commit baru di GitHub (sudah versi terbaru)');
      }

      const { stdout: shortNew } = await runCmd('git', ['rev-parse', '--short', 'HEAD']);
      const { stdout: newMsg } = await runCmd('git', ['log', '-1', '--pretty=%s']);
      hotCache.invalidateTags(['settings']);
      broadcastEvent('system_updated', {
        commit: shortNew.trim(),
        updated,
        backendChanged,
      });

      if (updated && backendChanged) {
        setTimeout(() => {
          console.log('♻️ Auto-restarting server after backend update...');
          process.exit(0);
        }, 900);
      }

      return {
        ok: true,
        status: 200,
        updated,
        backendChanged,
        restarting: updated && backendChanged,
        commit: shortNew.trim(),
        message: newMsg.trim(),
        steps,
      };
    } catch (err) {
      return {
        ok: false,
        status: 500,
        error:
          err?.stderr?.trim() ||
          err?.message ||
          'Gagal melakukan update dari GitHub.',
        steps,
      };
    } finally {
      updateInProgress = false;
    }
  }

  router.post('/system/update', requireSuperPermission('system_maintenance'), async (_req, res) => {
    const result = await executeSystemUpdate();
    return res.status(result.status || 200).json(result);
  });

  // Background auto-update check every 2 minutes in production Docker
  if (process.env.NODE_ENV === 'production') {
    const autoCheckTimer = setInterval(async () => {
      try {
        if (updateInProgress) return;
        if (getRawSetting('auto_update_enabled', 'true') !== 'true') return;
        const { stdout: branchOut } = await runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
        const branch = branchOut.trim() || 'main';
        await runCmd('git', ['fetch', 'origin', branch], 20000);
        const [{ stdout: localOut }, { stdout: remoteOut }] = await Promise.all([
          runCmd('git', ['rev-parse', 'HEAD']),
          runCmd('git', ['rev-parse', `origin/${branch}`]),
        ]);
        if (localOut.trim() !== remoteOut.trim()) {
          console.log(`🔄 Auto-update mendeteksi commit baru (${remoteOut.trim().slice(0, 7)}), memulai update...`);
          await executeSystemUpdate();
        }
      } catch {
        // ignore transient network check errors in background
      }
    }, 120000);
    autoCheckTimer.unref?.();
  }

  // --- Sundanese Voice Engine (Gemini TTS Multi-Key Failover + Local WAV Cache) ---
  router.get('/voice/status', requirePortalPermission('shifts_locations'), (_req, res) => {
    const employees = db
      .prepare("SELECT id, nik, name, gender FROM employees WHERE status = 'active' ORDER BY id ASC")
      .all();
    const rawKeys = getRawSetting('gemini_tts_keys');
    const keys = parseGeminiKeys(rawKeys);
    const characterMode = getRawSetting('voice_character_mode', 'cross');
    const engineMode = getRawSetting('voice_engine_mode', 'gemini_sunda');
    const summary = voiceManager.getCacheSummary(employees, characterMode);
    res.json({
      ...summary,
      engineMode,
      characterMode,
      keyCount: keys.length,
      maskedKeys: keys.map((k, idx) => ({ index: idx + 1, masked: maskApiKey(k) })),
      characters: Object.values(VOICE_CHARACTERS).map(({ id, label, voiceName }) => ({
        id,
        label,
        voiceName,
      })),
    });
  });

  router.get('/voice/inventory', requirePortalPermission('shifts_locations'), (req, res) => {
    const charId = req.query.charId === 'kabayan' ? 'kabayan' : 'iteung';
    const inv = getSyllableInventory().map((s) => ({
      token: s.token,
      spoken: s.spoken || s.token,
      lenGroup: s.lenGroup || (s.spoken || s.token).length,
      cached: hasCachedClip(`syl_${charId}_${s.token}`),
    }));
    res.json({ charId, items: inv });
  });

  router.post('/voice/config', requirePortalPermission('shifts_locations'), (req, res) => {
    const { apiKeys, appendKeys, characterMode, engineMode } = req.body || {};
    const upsert = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );

    if (typeof apiKeys === 'string') {
      const normalized = parseGeminiKeys(apiKeys).join('\n');
      upsert.run('gemini_tts_keys', normalized);
    } else if (typeof appendKeys === 'string' && appendKeys.trim()) {
      const merged = parseGeminiKeys(`${getRawSetting('gemini_tts_keys')}\n${appendKeys}`).join('\n');
      upsert.run('gemini_tts_keys', merged);
    }

    if (characterMode && ['cross', 'kabayan', 'iteung'].includes(characterMode)) {
      upsert.run('voice_character_mode', characterMode);
    }
    if (engineMode && ['gemini_sunda', 'browser_tts'].includes(engineMode)) {
      upsert.run('voice_engine_mode', engineMode);
    }

    hotCache.invalidateTags(['settings', 'bundle']);
    broadcastEvent('settings_updated', { voiceUpdated: true });
    const keys = parseGeminiKeys(getRawSetting('gemini_tts_keys'));
    res.json({
      ok: true,
      keyCount: keys.length,
      maskedKeys: keys.map((k, idx) => ({ index: idx + 1, masked: maskApiKey(k) })),
      characterMode: getRawSetting('voice_character_mode', 'cross'),
      engineMode: getRawSetting('voice_engine_mode', 'gemini_sunda'),
    });
  });

  router.post('/voice/generate', requirePortalPermission('shifts_locations'), async (req, res) => {
    const { pack = 'core', force = false, apiKeys, characterMode } = req.body || {};
    const upsert = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    if (typeof apiKeys === 'string' && apiKeys.trim()) {
      upsert.run('gemini_tts_keys', parseGeminiKeys(apiKeys).join('\n'));
      hotCache.invalidateTags(['settings', 'bundle']);
    }
    if (characterMode && ['cross', 'kabayan', 'iteung'].includes(characterMode)) {
      upsert.run('voice_character_mode', characterMode);
      hotCache.invalidateTags(['settings', 'bundle']);
    }

    const keys = parseGeminiKeys(getRawSetting('gemini_tts_keys'));
    const charMode = getRawSetting('voice_character_mode', 'cross');
    const employees = db
      .prepare("SELECT id, nik, name, gender FROM employees WHERE status = 'active' ORDER BY id ASC")
      .all();

    const started = await voiceManager.startBatch({
      pack,
      keys,
      employees,
      characterMode: charMode,
      force: Boolean(force),
      onProgress: (job) => {
        broadcastEvent('voice_progress', {
          running: job.running,
          done: job.done,
          total: job.total,
          generated: job.generated,
          failed: job.failed,
        });
      },
    });

    if (!started.started) {
      return res.status(400).json({ error: started.error || 'Gagal memulai generate suara.' });
    }
    return res.status(202).json({ ok: true, ...started });
  });

  router.post('/voice/test', requirePortalPermission('shifts_locations'), async (req, res) => {
    const { charId = 'kabayan', text, apiKeys } = req.body || {};
    if (typeof apiKeys === 'string' && apiKeys.trim()) {
      db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      ).run('gemini_tts_keys', parseGeminiKeys(apiKeys).join('\n'));
      hotCache.invalidateTags(['settings', 'bundle']);
    }
    const keys = parseGeminiKeys(getRawSetting('gemini_tts_keys'));
    const sampleText =
      String(text || '').trim() ||
      (charId === 'iteung'
        ? 'Sampurasun Kang! Mangga jempolna atuh, absen enjing-enjing supados lancar sadayana.'
        : 'Wilujeng sumping Teh! Mangga dua ramona atuh, sumanget damel dinten ieu nya!');

    const result = await voiceManager.ensureDynamicSentence({
      text: sampleText,
      charId: charId === 'iteung' ? 'iteung' : 'kabayan',
      keys,
    });
    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }
    return res.json({
      ok: true,
      clipId: result.clipId,
      clipUrl: `/api/voice/clip/${result.clipId}`,
      cached: result.cached,
      text: sampleText,
    });
  });

  router.post('/voice/test-bank', requirePortalPermission('shifts_locations'), (req, res) => {
    const { text = '', charId = 'iteung' } = req.body || {};
    const resolvedChar = charId === 'kabayan' ? 'kabayan' : 'iteung';
    const employees = db
      .prepare("SELECT id, nik, name, gender FROM employees WHERE status = 'active' ORDER BY id ASC")
      .all();
    const result = voiceManager.resolveBankTestForText({
      text,
      charId: resolvedChar,
      employees,
    });
    return res.status(result.ok ? 200 : 400).json(result);
  });

  router.post('/voice/resolve', (req, res) => {
    const { employeeId, nik, name, gender = 'L', actionType = 'greeting' } = req.body || {};
    const engineMode = getRawSetting('voice_engine_mode', 'gemini_sunda');
    const characterMode = getRawSetting('voice_character_mode', 'cross');

    let emp = null;
    if (employeeId) {
      emp = db.prepare('SELECT id, nik, name, gender FROM employees WHERE id = ?').get(Number(employeeId));
    } else if (nik) {
      emp = db.prepare('SELECT id, nik, name, gender FROM employees WHERE nik = ?').get(String(nik));
    }

    if (engineMode !== 'gemini_sunda') {
      const firstName = String(emp?.name || name || '').trim().split(/\s+/)[0] || '';
      const resolvedGender = emp?.gender || gender;
      const fallbackText =
        actionType === 'greeting'
          ? resolvedGender === 'P'
            ? `Halo Teh ${firstName}, dua ramona atuh!`
            : `Halo Kang ${firstName}, jempolna atuh!`
          : actionType === 'locked_20h'
            ? resolvedGender === 'P'
              ? `Punten Teh ${firstName}, akses absen terkunci lebih dari 20 jam belum absen pulang. Silakan konfirmasi ke Admin dulu ya.`
              : `Punten Kang ${firstName}, akses absen terkunci lebih dari 20 jam belum absen pulang. Silakan konfirmasi ke Admin dulu ya.`
            : '';
      return res.json({ mode: 'browser_tts', text: fallbackText });
    }

    const plan = voiceManager.resolvePlaybackPlan({
      employee: emp,
      gender,
      name,
      actionType,
      characterMode,
    });

    // If employee greeting wasn't cached yet and API keys exist, generate in background for future scans
    if (
      actionType === 'greeting' &&
      emp &&
      plan.mode !== 'clip' &&
      !voiceManager.job.running
    ) {
      const keys = parseGeminiKeys(getRawSetting('gemini_tts_keys'));
      if (keys.length > 0) {
        void voiceManager.ensureEmployeeVoiceCached(emp, characterMode, keys);
      }
    }

    return res.json(plan);
  });

  router.get('/voice/clip/:clipId', (req, res) => {
    const clipId = req.params.clipId;
    if (!hasCachedClip(clipId)) {
      return res.status(404).json({ error: 'Audio cache tidak ditemukan' });
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return fs.createReadStream(getClipFilePath(clipId)).pipe(res);
  });

  router.delete('/voice/cache', requirePortalPermission('shifts_locations'), (_req, res) => {
    const removed = voiceManager.clearCache();
    res.json({ ok: true, removed });
  });

  return router;
}
