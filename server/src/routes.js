import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { hotCache, cachedJson } from './cache.js';
import { signAuthToken, createAuthMiddleware } from './auth.js';
import {
  voiceManager,
  parseGeminiKeys,
  maskApiKey,
  getClipFilePath,
  hasCachedClip,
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
  const { requireAuth, requireHrAdmin, requireSuperAdmin, requireSupervisorOrHr, requireTerminalOrHrAdmin } =
    createAuthMiddleware({
      db,
      getAuthSecret: () => getRawSetting('auth_secret', 'pkg-fallback-secret'),
    });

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

  // --- Biometric Face Descriptors (Terminal Kiosk) ---
  router.get('/face/descriptors', (req, res) => {
    cachedJson(req, res, { key: 'face:descriptors', ttlMs: 60000, tags: ['employees', 'face'] }, () => {
      const rows = db
        .prepare(`
          SELECT e.id, e.nik, e.name, e.department, e.role, e.avatar_color, e.gender, e.is_terminal_admin,
                 e.attendance_mode, e.location_id,
                 e.face_descriptor, e.face_photo, s.start_time, s.end_time, s.name as shift_name,
                 s.grace_minutes, s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json
          FROM employees e
          JOIN shifts s ON s.id = e.shift_id
          WHERE e.status = 'active' AND e.face_descriptor IS NOT NULL
        `)
        .all();
      return rows.map((r) => {
        const hydrated = hydrateShiftFields(r);
        return {
          ...r,
          ...hydrated,
          attendance_mode: r.attendance_mode || 'TERMINAL_FACE',
          gender: r.gender === 'P' ? 'P' : 'L',
          is_terminal_admin: Boolean(r.is_terminal_admin),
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

  router.delete('/employees/:id/face', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const target = db.prepare('SELECT id, system_role FROM employees WHERE id = ?').get(id);
    if (!target) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    if (target.system_role === 'SUPER_ADMIN' && req.authUser.system_role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Admin HR tidak diizinkan mengubah wajah Super Admin.' });
    }
    db.prepare(`
      UPDATE employees SET face_descriptor = NULL, face_photo = NULL, face_enrolled_at = NULL WHERE id = ?
    `).run(id);
    hotCache.invalidateTags(['employees', 'face', 'dashboard', 'bundle']);
    broadcastEvent('employee_updated', { action: 'FACE_REMOVED', id });
    res.json({ ok: true });
  });

  // --- Quick Employee List & Auth ---
  router.get('/employees/quick-list', (req, res) => {
    cachedJson(req, res, { key: 'employees:quick', ttlMs: 30000, tags: ['employees'] }, () => {
      return db
        .prepare(`
          SELECT e.id, e.nik, e.name, e.email, e.department, e.role, e.avatar_color,
                 e.gender, e.leave_quota, e.is_terminal_admin, e.attendance_mode, e.location_id,
                 e.face_photo, e.face_enrolled_at,
                 CASE WHEN e.face_descriptor IS NOT NULL THEN 1 ELSE 0 END as face_enrolled,
                 s.name as shift_name, s.start_time, s.end_time, s.grace_minutes, s.is_flexible, s.required_work_minutes, s.work_days,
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

    if (!emp || emp.pin !== String(pin).trim()) {
      return res.status(401).json({ error: 'NIK/Email atau PIN tidak sesuai' });
    }

    const sysRole = emp.system_role || 'USER';
    if (requirePortalRole && sysRole !== 'SUPER_ADMIN' && sysRole !== 'HR_ADMIN') {
      return res.status(403).json({
        error: 'Akun Anda berstatus Karyawan biasa. Hanya Admin HR / Super Admin yang dapat membuka Portal HR.',
      });
    }

    const token = signAuthToken(
      { id: emp.id, nik: emp.nik, system_role: sysRole },
      getRawSetting('auth_secret', 'pkg-fallback-secret')
    );

    const { pin: _hidden, face_descriptor: fd, ...safeEmp } = emp;
    res.json({
      token,
      employee: {
        ...safeEmp,
        ...hydrateShiftFields(safeEmp),
        system_role: sysRole,
        attendance_mode: safeEmp.attendance_mode || 'TERMINAL_FACE',
        is_terminal_admin: Boolean(safeEmp.is_terminal_admin),
        face_enrolled: Boolean(fd),
      },
    });
  });

  router.post('/auth/login-face', (req, res) => {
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
      return res.status(401).json({ error: 'Wajah tidak dikenali atau belum terdaftar.' });
    }

    const sysRole = bestMatch.system_role || 'USER';
    if (requirePortalRole && sysRole !== 'SUPER_ADMIN' && sysRole !== 'HR_ADMIN') {
      return res.status(403).json({
        error: `${bestMatch.name} (${bestMatch.nik}) tidak memiliki akses Portal HR.`,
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
      employee: {
        ...safeEmp,
        ...hydrateShiftFields(safeEmp),
        system_role: sysRole,
        attendance_mode: safeEmp.attendance_mode || 'TERMINAL_FACE',
        is_terminal_admin: Boolean(safeEmp.is_terminal_admin),
        face_enrolled: true,
      },
    });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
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
      employee: {
        ...safeEmp,
        ...hydrateShiftFields(safeEmp),
        system_role: safeEmp.system_role || 'USER',
        attendance_mode: safeEmp.attendance_mode || 'TERMINAL_FACE',
        is_terminal_admin: Boolean(safeEmp.is_terminal_admin),
        face_enrolled: Boolean(fd),
      },
    });
  });

  router.post('/auth/change-pin', requireAuth, (req, res) => {
    const { currentPin, newPin } = req.body || {};
    const cleanNew = String(newPin || '').trim();
    if (!currentPin || cleanNew.length < 4 || cleanNew.length > 12) {
      return res.status(400).json({ error: 'PIN baru wajib 4–12 karakter.' });
    }
    const row = db.prepare('SELECT id, pin FROM employees WHERE id = ?').get(req.authUser.id);
    if (!row || row.pin !== String(currentPin).trim()) {
      return res.status(400).json({ error: 'PIN saat ini tidak sesuai.' });
    }
    db.prepare('UPDATE employees SET pin = ? WHERE id = ?').run(cleanNew, req.authUser.id);
    hotCache.invalidateTags(['employees', 'bundle']);
    res.json({ ok: true, message: 'PIN pribadi berhasil diperbarui.' });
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

    const hydratedShift = hydrateShiftFields(emp);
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

      const openWeekday = new Date(`${openRecord.date}T00:00:00`).getDay();
      const openHolidayRow = db.prepare('SELECT date, name FROM holidays WHERE date = ?').get(openRecord.date);
      const openActiveWeekdays = new Set(parseWorkDaysMask(hydratedShift.work_days_mask, hydratedShift.work_days));
      const isOpenScheduledOff =
        !openActiveWeekdays.has(openWeekday) || (Boolean(openHolidayRow) && !hydratedShift.holiday_work);

      const openRule = resolveRuleForWeekday(hydratedShift.rules, openWeekday) || {
        is_flexible: hydratedShift.is_flexible,
        start_time: hydratedShift.start_time,
        end_time: hydratedShift.end_time,
        grace_minutes: hydratedShift.grace_minutes,
        duration_minutes: hydratedShift.required_work_minutes,
      };
      const isOpenFlexible = Boolean(openRule.is_flexible);
      const openRequiredWorkMins = Math.max(30, Number(openRule.duration_minutes || 480));
      const openRuleEndTime = openRule.end_time || emp.end_time;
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

      if (lockToShift && !isOpenFlexible && !isOpenScheduledOff && openRecord.date === today && nowMins < openShiftEndMins) {
        return {
          httpStatus: 403,
          body: {
            locked: true,
            error: `Belum waktunya pulang. Jam pulang ${emp.shift_name} hari ini adalah pukul ${openRuleEndTime}.`,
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
  router.post('/attendance/clock', (req, res) => {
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

    const result = executeClockForEmployee(emp, {
      method,
      selfie_in,
      face_confidence,
      notes,
      overtimeSource: 'TERMINAL_FACE',
    });
    return res.status(result.httpStatus).json(result.body);
  });

  // --- Mobile GPS + Photo Clock with Geofence & Anti-Fake-GPS Guard ---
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
      method: 'MOBILE_GPS_PHOTO',
      selfie_in,
      face_confidence: 0,
      notes: notes || `GPS Verified (±${Math.round(Number(accuracy))}m) • Jarak ${Math.round(distMeters)}m`,
      locationLabel: `${workLoc.name} (${Math.round(distMeters)}m)`,
      distanceMeters: distMeters,
      lat: Number(lat),
      lng: Number(lng),
      gpsAccuracy: Math.round(Number(accuracy)),
      gpsGuardStatus: 'VERIFIED_GPS',
      overtimeSource: 'MOBILE_GPS_PHOTO',
    });
    return res.status(result.httpStatus).json({
      ...result.body,
      distanceMeters: Math.round(distMeters),
      workLocation: workLoc,
    });
  });

  // --- Complete Employee Bundle (Bulan Ini + Bulan Lalu + Lemburan + Cuti/Izin) ---
  router.get('/employee/bundle/:employeeId', requireAuth, (req, res) => {
    const empId = Number(req.params.employeeId);
    const requester = req.authUser;
    if (
      requester.id !== empId &&
      requester.system_role !== 'HR_ADMIN' &&
      requester.system_role !== 'SUPER_ADMIN'
    ) {
      return res.status(403).json({ error: 'Tidak diizinkan melihat data karyawan lain.' });
    }
    const today = getTodayStr();
    cachedJson(
      req,
      res,
      { key: `bundle:${empId}:${today}`, ttlMs: 15000, tags: ['bundle', 'attendance', 'overtime', 'requests', 'employees', 'settings'] },
      () => {
        const emp = db
          .prepare(`
            SELECT e.id, e.nik, e.name, e.email, e.department, e.role, e.shift_id, e.avatar_color,
                   e.phone, e.leave_quota, e.is_terminal_admin, e.system_role, COALESCE(e.payroll_type, 'BULANAN') as payroll_type, e.attendance_mode, e.location_id,
                   e.face_photo, e.face_enrolled_at, e.status,
                   CASE WHEN e.face_descriptor IS NOT NULL THEN 1 ELSE 0 END as face_enrolled,
                   s.name as shift_name, s.code as shift_code, s.start_time, s.end_time, s.grace_minutes,
                   s.is_flexible, s.required_work_minutes, s.work_days, s.work_days_mask, s.holiday_work, s.rules_json,
                   l.name as location_name, l.lat as location_lat, l.lng as location_lng, l.radius_meters as location_radius
            FROM employees e
            JOIN shifts s ON s.id = e.shift_id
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

        const leaveQuota = emp.leave_quota || 12;
        const totalOtMins = overtimeLogs.reduce((acc, o) => acc + (o.duration_minutes || 0), 0);
        const approvedOtMins = overtimeLogs
          .filter((o) => o.status === 'approved')
          .reduce((acc, o) => acc + (o.duration_minutes || 0), 0);

        return {
          employee: {
            ...emp,
            is_terminal_admin: Boolean(emp.is_terminal_admin),
            face_enrolled: Boolean(emp.face_enrolled),
          },
          today,
          todayRecord: todayRecord || null,
          activeOvertime: activeOvertime || null,
          unclosedLock,
          history,
          overtimeLogs,
          requests,
          holidays,
          workLocation,
          settings: settingsMap,
          summary: {
            presentDays: history.length,
            onTimeDays: history.filter((h) => h.status === 'Hadir').length,
            lateDays: history.filter((h) => h.status === 'Terlambat').length,
            totalWorkHours: Number((history.reduce((acc, h) => acc + (h.work_minutes || 0), 0) / 60).toFixed(1)),
            totalOvertimeHours: Number((totalOtMins / 60).toFixed(1)),
            approvedOvertimeHours: Number((approvedOtMins / 60).toFixed(1)),
            leaveQuota,
            leaveUsed: approvedLeaveDays,
            leaveRemaining: Math.max(0, leaveQuota - approvedLeaveDays),
          },
        };
      }
    );
  });

  // --- Dashboard (HR Portal) ---
  router.get('/dashboard', (req, res) => {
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
            `SELECT date, clock_in FROM attendance WHERE clock_in IS NOT NULL AND (clock_out IS NULL OR TRIM(clock_out) = '')`
          )
          .all();
        const unclosedCount = openUnclosedRows.length;
        const overdueUnclosedCount = openUnclosedRows.filter(
          (r) => calcElapsedMinutesFromDateTime(r.date, r.clock_in) >= OVERDUE_LOCK_MINUTES
        ).length;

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
  router.get('/attendance', (req, res) => {
    const { date, start_date, end_date, employee_id, department, status, search, limit = '150' } = req.query;
    const cacheKey = `att:${date || ''}:${start_date || ''}:${end_date || ''}:${employee_id || ''}:${department || 'all'}:${status || 'all'}:${search || ''}:${limit}`;

    cachedJson(req, res, { key: cacheKey, ttlMs: 15000, tags: ['attendance'] }, () => {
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
      if (search) {
        conditions.push('(LOWER(e.name) LIKE ? OR LOWER(e.nik) LIKE ?)');
        const q = `%${String(search).toLowerCase()}%`;
        params.push(q, q);
      }

      const sql = `
        SELECT a.*, e.nik, e.name, e.department, e.role, e.avatar_color, s.name as shift_name
        FROM attendance a
        JOIN employees e ON e.id = a.employee_id
        JOIN shifts s ON s.id = e.shift_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY a.date DESC, a.clock_in DESC
        LIMIT ?
      `;
      params.push(Math.min(500, Number(limit) || 150));
      return db.prepare(sql).all(...params);
    });
  });

  router.post('/attendance/manual', requireHrAdmin, (req, res) => {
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

    hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
    broadcastEvent('attendance_updated', { action: 'MANUAL', employee_id, date });
    res.status(201).json({ ok: true });
  });

  router.patch('/attendance/:id', requireHrAdmin, (req, res) => {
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

  router.delete('/attendance/:id', requireSuperAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM attendance WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Data absensi tidak ditemukan' });

    db.prepare('DELETE FROM attendance WHERE id = ?').run(id);
    hotCache.invalidateTags(['attendance', 'dashboard', 'bundle']);
    broadcastEvent('attendance_updated', { action: 'DELETE', id });
    res.json({ ok: true });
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
        SELECT e.id, e.nik, e.name, e.department, e.role, COALESCE(e.payroll_type, 'BULANAN') as payroll_type,
               s.name as shift_name, s.work_days, s.work_days_mask, s.holiday_work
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
      return {
        employee_id: emp.id,
        nik: emp.nik,
        name: emp.name,
        department: emp.department,
        role: emp.role,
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

  router.get('/attendance/export', requireHrAdmin, (req, res) => {
    const { start_date, end_date } = req.query;
    const conds = ['1=1'];
    const params = [];
    if (start_date) {
      conds.push('a.date >= ?');
      params.push(String(start_date));
    }
    if (end_date) {
      conds.push('a.date <= ?');
      params.push(String(end_date));
    }
    const rows = db
      .prepare(`
        SELECT a.date, e.nik, e.name, e.department, e.role, a.work_mode, a.clock_in, a.clock_out, a.status, a.late_minutes, a.work_minutes, a.overtime_minutes, a.method_in, a.face_confidence, a.location_in
        FROM attendance a JOIN employees e ON e.id = a.employee_id
        WHERE ${conds.join(' AND ')}
        ORDER BY a.date DESC, e.nik ASC LIMIT 1500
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

  // --- Overtime Logs (Hanya Diinput oleh HR atau Atasan) ---
  router.get('/overtime/team-employees', requireSupervisorOrHr, (req, res) => {
    const rows = db
      .prepare(`
        SELECT id, nik, name, department, role, avatar_color, system_role
        FROM employees
        WHERE status = 'active'
        ORDER BY name ASC
      `)
      .all();
    res.json(rows);
  });

  router.get('/overtime', requireAuth, (req, res) => {
    const sysRole = req.authUser.system_role;
    const isHr = sysRole === 'HR_ADMIN' || sysRole === 'SUPER_ADMIN';
    const isAtasan = sysRole === 'ATASAN';
    const { employee_id, status } = req.query;
    const scopedEmpId = isHr ? employee_id : (isAtasan ? (employee_id || '') : req.authUser.id);
    const key = `ot:${sysRole}:${req.authUser.id}:${scopedEmpId || 'all'}:${status || 'all'}`;
    cachedJson(req, res, { key, ttlMs: 15000, tags: ['overtime'] }, () => {
      const conds = ['1=1'];
      const params = [];
      if (isAtasan && !isHr) {
        conds.push('(e.department = ? OR o.employee_id = ?)');
        params.push(req.authUser.department, req.authUser.id);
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

  router.post('/overtime', requireSupervisorOrHr, (req, res) => {
    const { employee_id, date, start_time, end_time, task_description, status } = req.body || {};
    if (!employee_id || !date || !start_time || !end_time || !task_description) {
      return res.status(400).json({ error: 'Semua field lembur wajib diisi' });
    }
    const sysRole = req.authUser.system_role;
    const isHr = sysRole === 'HR_ADMIN' || sysRole === 'SUPER_ADMIN';
    const initialStatus = isHr && status === 'pending' ? 'pending' : (isHr ? 'approved' : 'pending');
    const sourceLabel = isHr ? 'HR_INPUT' : 'ATASAN_INPUT';
    const submittedBy = `${req.authUser.name} (${isHr ? 'HR' : 'Atasan'})`;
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

  router.patch('/overtime/:id', requireHrAdmin, (req, res) => {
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

  router.delete('/overtime/:id', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT employee_id, date FROM overtime_logs WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Data lembur tidak ditemukan' });
    db.prepare('DELETE FROM overtime_logs WHERE id = ?').run(id);
    syncAttendanceOvertimeMinutes(existing.employee_id, existing.date);
    hotCache.invalidateTags(['overtime', 'attendance', 'dashboard', 'bundle']);
    broadcastEvent('overtime_updated', { action: 'DELETE', id });
    res.json({ ok: true });
  });

  // --- Employees CRUD ---
  router.get('/employees', requireHrAdmin, (req, res) => {
    cachedJson(req, res, { key: 'employees:all', ttlMs: 30000, tags: ['employees'] }, () => {
      return db
        .prepare(`
          SELECT e.id, e.nik, e.name, e.email, e.department, e.role, e.pin, e.shift_id,
                 e.avatar_color, e.phone, e.gender, e.leave_quota, e.is_terminal_admin, e.system_role, COALESCE(e.payroll_type, 'BULANAN') as payroll_type, e.attendance_mode, e.location_id,
                 e.face_photo, e.face_enrolled_at, e.status,
                 CASE WHEN e.face_descriptor IS NOT NULL THEN 1 ELSE 0 END as face_enrolled,
                 s.name as shift_name, s.start_time, s.end_time, s.grace_minutes, s.is_flexible, s.required_work_minutes, s.work_days,
                 s.work_days_mask, s.holiday_work, s.rules_json,
                 l.name as location_name, l.lat as location_lat, l.lng as location_lng, l.radius_meters as location_radius
          FROM employees e
          JOIN shifts s ON s.id = e.shift_id
          LEFT JOIN locations l ON l.id = e.location_id
          ORDER BY e.id ASC
        `)
        .all()
        .map((e) => ({
          ...e,
          ...hydrateShiftFields(e),
          system_role: e.system_role || 'USER',
          payroll_type: e.payroll_type || 'BULANAN',
          attendance_mode: e.attendance_mode || 'TERMINAL_FACE',
          is_terminal_admin: Boolean(e.is_terminal_admin),
          face_enrolled: Boolean(e.face_enrolled),
        }));
    });
  });

  router.post('/employees', requireTerminalOrHrAdmin, (req, res) => {
    const {
      nik,
      name,
      email,
      department,
      role,
      pin = '1234',
      shift_id = 1,
      avatar_color = '#1F1629',
      phone = '',
      gender = 'L',
      leave_quota = 12,
      is_terminal_admin = false,
      system_role = 'USER',
      payroll_type = 'BULANAN',
      attendance_mode = 'TERMINAL_FACE',
      location_id = 1,
    } = req.body || {};
    if (!nik || !name || !department || !role) {
      return res.status(400).json({ error: 'NIK, Nama, Departemen, dan Jabatan wajib diisi' });
    }
    const requesterRole = req.authUser?.system_role;
    const requestedSysRole = ['SUPER_ADMIN', 'HR_ADMIN', 'ATASAN', 'USER'].includes(system_role)
      ? system_role
      : 'USER';
    const finalSysRole =
      requesterRole === 'SUPER_ADMIN'
        ? requestedSysRole
        : ['ATASAN', 'USER'].includes(requestedSysRole)
          ? requestedSysRole
          : 'USER';

    const cleanEmail = email && String(email).trim() ? String(email).trim().toLowerCase() : null;
    const cleanMode = ['TERMINAL_FACE', 'MOBILE_GPS', 'BOTH'].includes(attendance_mode)
      ? attendance_mode
      : 'TERMINAL_FACE';
    const cleanPayroll = ['BULANAN', 'HARIAN', 'BORONGAN'].includes(payroll_type)
      ? payroll_type
      : 'BULANAN';
    try {
      const info = db
        .prepare(`
          INSERT INTO employees (nik, name, email, department, role, pin, shift_id, avatar_color, phone, gender, leave_quota, is_terminal_admin, system_role, payroll_type, attendance_mode, location_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          nik.trim().toUpperCase(),
          name.trim(),
          cleanEmail,
          department,
          role,
          String(pin),
          Number(shift_id),
          avatar_color,
          phone,
          gender === 'P' ? 'P' : 'L',
          Number(leave_quota),
          is_terminal_admin ? 1 : 0,
          finalSysRole,
          cleanPayroll,
          cleanMode,
          location_id ? Number(location_id) : 1
        );

      hotCache.invalidateTags(['employees', 'dashboard', 'bundle']);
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

    if (emp.system_role === 'SUPER_ADMIN' && req.authUser.system_role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Hanya Super Admin yang dapat mengubah data Super Admin.' });
    }

    const {
      name,
      email,
      department,
      role,
      pin,
      shift_id,
      status,
      phone,
      gender,
      leave_quota,
      is_terminal_admin,
      system_role,
      payroll_type,
      attendance_mode,
      location_id,
    } = req.body || {};

    let nextSysRole = emp.system_role || 'USER';
    if (system_role !== undefined && system_role !== nextSysRole) {
      const canHrAssign =
        req.authUser.system_role === 'HR_ADMIN' &&
        ['USER', 'ATASAN'].includes(nextSysRole) &&
        ['USER', 'ATASAN'].includes(system_role);
      if (req.authUser.system_role !== 'SUPER_ADMIN' && !canHrAssign) {
        return res.status(403).json({ error: 'Hanya Super Admin yang dapat mengubah role Admin HR / Super Admin.' });
      }
      if (emp.nik === 'A001' && system_role !== 'SUPER_ADMIN') {
        return res.status(400).json({ error: 'Akun Super User A001 harus tetap SUPER_ADMIN.' });
      }
      if (['SUPER_ADMIN', 'HR_ADMIN', 'ATASAN', 'USER'].includes(system_role)) {
        nextSysRole = system_role;
      }
    }

    const nextMode =
      attendance_mode && ['TERMINAL_FACE', 'MOBILE_GPS', 'BOTH'].includes(attendance_mode)
        ? attendance_mode
        : emp.attendance_mode || 'TERMINAL_FACE';
    const nextPayroll =
      payroll_type && ['BULANAN', 'HARIAN', 'BORONGAN'].includes(payroll_type)
        ? payroll_type
        : emp.payroll_type || 'BULANAN';
    const nextEmail =
      email !== undefined
        ? String(email || '').trim()
          ? String(email).trim().toLowerCase()
          : null
        : emp.email;

    try {
      db.prepare(`
        UPDATE employees SET name = ?, email = ?, department = ?, role = ?, pin = ?, shift_id = ?, status = ?, phone = ?, gender = ?, leave_quota = ?, is_terminal_admin = ?, system_role = ?, payroll_type = ?, attendance_mode = ?, location_id = ?
        WHERE id = ?
      `).run(
        name ?? emp.name,
        nextEmail,
        department ?? emp.department,
        role ?? emp.role,
        pin !== undefined && String(pin).trim() ? String(pin).trim() : emp.pin,
        shift_id !== undefined ? Number(shift_id) : emp.shift_id,
        emp.nik === 'A001' ? 'active' : (status ?? emp.status),
        phone ?? emp.phone,
        gender ? (gender === 'P' ? 'P' : 'L') : emp.gender,
        leave_quota !== undefined ? Number(leave_quota) : emp.leave_quota,
        is_terminal_admin !== undefined ? (is_terminal_admin ? 1 : 0) : emp.is_terminal_admin,
        nextSysRole,
        nextPayroll,
        nextMode,
        location_id !== undefined ? Number(location_id) : (emp.location_id ?? 1),
        id
      );
    } catch {
      return res.status(409).json({ error: 'Email sudah digunakan karyawan lain' });
    }

    hotCache.invalidateTags(['employees', 'face', 'dashboard', 'bundle']);
    broadcastEvent('employee_updated', { action: 'UPDATE', id });
    res.json({ ok: true });
  });

  router.delete('/employees/:id', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const emp = db.prepare('SELECT id, nik, name, system_role FROM employees WHERE id = ?').get(id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    if (emp.nik === 'A001') {
      return res.status(400).json({ error: 'Akun Super User utama (A001) tidak dapat dihapus.' });
    }
    if (emp.system_role === 'SUPER_ADMIN' && req.authUser.system_role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Hanya Super Admin yang dapat menghapus akun Super Admin.' });
    }

    try {
      db.exec('BEGIN');
      db.prepare('DELETE FROM attendance WHERE employee_id = ?').run(id);
      db.prepare('DELETE FROM overtime_logs WHERE employee_id = ?').run(id);
      db.prepare('DELETE FROM requests WHERE employee_id = ?').run(id);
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

  // --- Shifts ---
  router.get('/shifts', (req, res) => {
    cachedJson(req, res, { key: 'shifts:all', ttlMs: 60000, tags: ['shifts'] }, () => {
      return db
        .prepare('SELECT * FROM shifts ORDER BY id ASC')
        .all()
        .map((s) => ({
          ...s,
          ...hydrateShiftFields(s),
        }));
    });
  });

  router.post('/shifts', requireHrAdmin, (req, res) => {
    const body = req.body || {};
    const { name, code, holiday_work = false, color = '#16a34a' } = body;
    const rules = normalizeShiftRules(body.rules, body);
    const hydrated = hydrateShiftFields({ rules_json: JSON.stringify(rules), holiday_work });
    if (!name || !code || hydrated.rules.length === 0) {
      return res.status(400).json({ error: 'Data shift belum lengkap' });
    }
    try {
      const info = db
        .prepare(
          'INSERT INTO shifts (name, code, start_time, end_time, grace_minutes, is_flexible, required_work_minutes, work_days, work_days_mask, holiday_work, rules_json, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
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
          color
        );
      hotCache.invalidateTags(['shifts', 'employees', 'face', 'bundle']);
      broadcastEvent('employee_updated', { action: 'SHIFT_CREATED', id: info.lastInsertRowid });
      res.status(201).json({ ok: true, id: info.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'Kode shift sudah digunakan' });
    }
  });

  router.patch('/shifts/:id', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM shifts WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Shift tidak ditemukan' });
    const body = req.body || {};
    const { name, code, holiday_work } = body;
    const rules = body.rules !== undefined
      ? normalizeShiftRules(body.rules, { ...existing, ...body })
      : normalizeShiftRules(existing.rules_json, { ...existing, ...body });
    const nextHolidayWork =
      holiday_work !== undefined ? (holiday_work ? 1 : 0) : Number(existing.holiday_work || 0);
    const hydrated = hydrateShiftFields({
      rules_json: JSON.stringify(rules),
      holiday_work: nextHolidayWork,
    });

    db.prepare(`
      UPDATE shifts
      SET name = ?, code = ?, start_time = ?, end_time = ?, grace_minutes = ?, is_flexible = ?, required_work_minutes = ?, work_days = ?, work_days_mask = ?, holiday_work = ?, rules_json = ?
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
      id
    );
    hotCache.invalidateTags(['shifts', 'employees', 'face', 'bundle', 'dashboard']);
    broadcastEvent('employee_updated', { action: 'SHIFT_UPDATED', id });
    res.json({ ok: true });
  });

  // --- Requests (Cuti / Izin / Sakit / Koreksi Absen) ---
  router.get('/requests', requireAuth, (req, res) => {
    const isHr = req.authUser.system_role === 'HR_ADMIN' || req.authUser.system_role === 'SUPER_ADMIN';
    const { employee_id, status } = req.query;
    const scopedEmpId = isHr ? employee_id : req.authUser.id;
    const key = `req:${scopedEmpId || 'all'}:${status || 'all'}`;
    cachedJson(req, res, { key, ttlMs: 15000, tags: ['requests'] }, () => {
      const conds = ['1=1'];
      const params = [];
      if (scopedEmpId) {
        conds.push('r.employee_id = ?');
        params.push(Number(scopedEmpId));
      }
      if (status && status !== 'ALL') {
        conds.push('r.status = ?');
        params.push(String(status));
      }
      return db
        .prepare(`
          SELECT r.*, e.nik, e.name, e.department, e.role, e.avatar_color
          FROM requests r
          JOIN employees e ON e.id = r.employee_id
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
    const isHr = req.authUser.system_role === 'HR_ADMIN' || req.authUser.system_role === 'SUPER_ADMIN';
    if (req.authUser.id !== Number(employee_id) && !isHr) {
      return res.status(403).json({ error: 'Tidak dapat mengajukan izin/cuti atas nama karyawan lain.' });
    }
    const empRow = db
      .prepare('SELECT s.work_days, s.work_days_mask, s.holiday_work FROM employees e JOIN shifts s ON s.id = e.shift_id WHERE e.id = ?')
      .get(Number(employee_id));
    const mask = normalizeWorkDaysMask(empRow?.work_days_mask, empRow?.work_days || 5);
    const daysCount = calcDaysInclusive(start_date, end_date, mask, Boolean(empRow?.holiday_work));
    const info = db
      .prepare(`
        INSERT INTO requests (employee_id, type, start_date, end_date, days_count, reason, attachment_note)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(Number(employee_id), type, start_date, end_date, daysCount, reason, attachment_note);

    hotCache.invalidateTags(['requests', 'dashboard', 'bundle']);
    broadcastEvent('request_updated', { action: 'CREATE', id: info.lastInsertRowid });
    res.status(201).json({ ok: true, id: info.lastInsertRowid });
  });

  router.patch('/requests/:id', requireHrAdmin, (req, res) => {
    const id = Number(req.params.id);
    const { status, reviewed_by = 'HR Admin' } = req.body || {};
    if (!['approved', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Status tidak valid' });
    }
    db.prepare(`
      UPDATE requests SET status = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?
    `).run(status, reviewed_by, id);

    hotCache.invalidateTags(['requests', 'dashboard', 'bundle']);
    broadcastEvent('request_updated', { action: 'REVIEW', id, status });
    res.json({ ok: true });
  });

  // --- Settings ---
  router.get('/settings', (req, res) => {
    cachedJson(req, res, { key: 'settings:api', ttlMs: 60000, tags: ['settings'] }, () => getSettingsMap());
  });

  router.patch('/settings', requireHrAdmin, (req, res) => {
    const updates = req.body || {};
    const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    db.exec('BEGIN');
    for (const [k, v] of Object.entries(updates)) {
      upsert.run(k, String(v));
    }
    db.exec('COMMIT');
    hotCache.invalidateTags(['settings', 'bundle']);
    broadcastEvent('settings_updated', updates);
    res.json({ ok: true, settings: getSettingsMap() });
  });

  // --- Holidays / Tanggal Merah ---
  router.get('/holidays', (req, res) => {
    cachedJson(req, res, { key: 'holidays:all', ttlMs: 60000, tags: ['holidays'] }, () => {
      return db.prepare('SELECT date, name FROM holidays ORDER BY date ASC').all();
    });
  });

  router.post('/holidays', requireHrAdmin, (req, res) => {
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

  router.delete('/holidays/:date', requireHrAdmin, (req, res) => {
    db.prepare('DELETE FROM holidays WHERE date = ?').run(String(req.params.date).slice(0, 10));
    hotCache.invalidateTags(['holidays', 'bundle']);
    broadcastEvent('settings_updated', { action: 'HOLIDAY_REMOVED', date: req.params.date });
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

  router.post('/locations', requireHrAdmin, (req, res) => {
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

  router.patch('/locations/:id', requireHrAdmin, (req, res) => {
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

  router.delete('/locations/:id', requireHrAdmin, (req, res) => {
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

  router.get('/system/backup', requireSuperAdmin, (_req, res) => {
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

  router.get('/system/update-status', requireSuperAdmin, async (req, res) => {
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

        if (depsChanged) {
          await runCmd('npm', ['install', '--include=dev'], 180000);
          steps.push('npm install: dependensi diperbarui');
        }
        if (frontendChanged || depsChanged) {
          await runCmd('npm', ['run', 'build'], 180000);
          steps.push('npm run build: Portal HR & Mobile Karyawan selesai di-build');
        }
        if (dockerChanged) {
          steps.push('Catatan: Dockerfile/docker-compose.yml ikut berubah (rebuild container disarankan jika ada paket OS baru).');
        }
        if (backendChanged) {
          steps.push('Backend diperbarui — server akan restart otomatis untuk memuat perubahan.');
        }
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

  router.post('/system/update', requireSuperAdmin, async (_req, res) => {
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
  router.get('/voice/status', requireHrAdmin, (_req, res) => {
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

  router.post('/voice/config', requireHrAdmin, (req, res) => {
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

  router.post('/voice/generate', requireHrAdmin, async (req, res) => {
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

  router.post('/voice/test', requireHrAdmin, async (req, res) => {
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

  router.delete('/voice/cache', requireHrAdmin, (_req, res) => {
    const removed = voiceManager.clearCache();
    res.json({ ok: true, removed });
  });

  return router;
}
