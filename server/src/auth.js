import crypto from 'node:crypto';

const TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

// --- PIN Hashing (scrypt) ---
export function isHashedPin(stored) {
  return typeof stored === 'string' && stored.startsWith('scrypt$');
}

export function hashPin(plainPin) {
  const clean = String(plainPin || '').trim();
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPin(plainPin, storedPin) {
  const clean = String(plainPin || '').trim();
  if (!clean || !storedPin) return false;
  if (isHashedPin(storedPin)) {
    const parts = storedPin.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    try {
      const derived = crypto.scryptSync(clean, salt, 32);
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  return storedPin === clean;
}

// --- In-memory Login Rate Limiter (Brute-Force Guard) ---
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const loginAttempts = new Map();

export function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

export function checkLoginRateLimit(req, identifier = '') {
  const key = `${getClientIp(req)}::${String(identifier || '').trim().toLowerCase()}`;
  const now = Date.now();
  const rec = loginAttempts.get(key);
  if (!rec) return { blocked: false, remaining: LOGIN_MAX_ATTEMPTS };
  if (now > rec.resetAt) {
    loginAttempts.delete(key);
    return { blocked: false, remaining: LOGIN_MAX_ATTEMPTS };
  }
  if (rec.count >= LOGIN_MAX_ATTEMPTS) {
    const retrySec = Math.max(1, Math.ceil((rec.resetAt - now) / 1000));
    return { blocked: true, retrySec, remaining: 0 };
  }
  return { blocked: false, remaining: Math.max(0, LOGIN_MAX_ATTEMPTS - rec.count) };
}

export function recordLoginFailure(req, identifier = '') {
  const key = `${getClientIp(req)}::${String(identifier || '').trim().toLowerCase()}`;
  const now = Date.now();
  const rec = loginAttempts.get(key);
  if (!rec || now > rec.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    rec.count += 1;
  }
}

export function clearLoginFailures(req, identifier = '') {
  const key = `${getClientIp(req)}::${String(identifier || '').trim().toLowerCase()}`;
  loginAttempts.delete(key);
}

export const JOB_LEVELS = ['KARYAWAN', 'STAFF', 'PIMPINAN_DEPT', 'DIREKTUR_OPS', 'DIREKTUR_UTAMA'];
export const JOB_RANK = {
  KARYAWAN: 1,
  STAFF: 2,
  PIMPINAN_DEPT: 3,
  DIREKTUR_OPS: 4,
  DIREKTUR_UTAMA: 5,
};
export const ALL_PORTAL_PERMS = [
  'attendance',
  'overtime',
  'requests',
  'employees',
  'shifts_locations',
  'payroll',
];

export const ALL_SUPER_PERMS = [
  'audit_logs',
  'attendance_testing',
  'system_maintenance',
  'kiosk_rotate_key',
];

export function isSuperAdminUser(user) {
  if (!user || user.acting_as_employee) return false;
  return String(user.nik || '').trim().toUpperCase() === 'A001';
}

export function isSuperAdminAccount(user) {
  return Boolean(user && String(user.nik || '').trim().toUpperCase() === 'A001');
}

export function isDirectorUser(user) {
  return Boolean(user && (user.job_level === 'DIREKTUR_UTAMA' || user.job_level === 'DIREKTUR_OPS'));
}

function parsePermissionFlags(raw, allowedKeys) {
  let obj = {};
  if (raw && typeof raw === 'object') {
    obj = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') obj = parsed;
    } catch {
      obj = {};
    }
  }
  const out = {};
  for (const key of allowedKeys) {
    out[key] = Boolean(obj[key]);
  }
  return out;
}

export function parsePortalPermissions(raw) {
  return parsePermissionFlags(raw, ALL_PORTAL_PERMS);
}

export function parseSuperPermissions(raw) {
  return parsePermissionFlags(raw, ALL_SUPER_PERMS);
}

export function canOpenPortal(user) {
  if (!user) return false;
  if (isSuperAdminUser(user) || isDirectorUser(user)) return true;
  return Boolean(user.can_access_portal);
}

export function hasPortalPermission(user, perm) {
  if (!user) return false;
  if (isSuperAdminUser(user) || isDirectorUser(user)) return true;
  if (!user.can_access_portal) return false;
  const perms = parsePortalPermissions(user.portal_permissions);
  return Boolean(perms[perm]);
}

export function hasSuperPermission(user, perm) {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  if (!canOpenPortal(user)) return false;
  const perms = parseSuperPermissions(user.super_permissions);
  return Boolean(perms[perm]);
}

export function canAccessSalaryOf(requester, target) {
  if (!requester || !target) return false;
  if (isSuperAdminUser(requester)) return true;
  if (!hasPortalPermission(requester, 'payroll')) return false;
  if (requester.job_level === 'DIREKTUR_UTAMA') return true;
  const reqRank = JOB_RANK[requester.job_level || 'KARYAWAN'] || 1;
  const tgtRank = JOB_RANK[target.job_level || 'KARYAWAN'] || 1;
  return tgtRank < reqRank;
}

export function signAuthToken(employee, secret) {
  const payload = {
    id: Number(employee.id),
    nik: String(employee.nik),
    role: String(employee.system_role || 'USER'),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', String(secret)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyAuthToken(token, secret) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', String(secret)).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed || !parsed.id || !parsed.exp || Date.now() > Number(parsed.exp)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req) {
  const auth = req.headers?.authorization || '';
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  if (typeof req.query?.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export function extractKioskKey(req) {
  const hdr = req.headers?.['x-kiosk-key'];
  if (typeof hdr === 'string' && hdr.trim()) return hdr.trim();
  if (typeof req.query?.kioskKey === 'string' && req.query.kioskKey.trim()) {
    return req.query.kioskKey.trim();
  }
  return null;
}

export function extractPortalRole(req) {
  const hdr = req.headers?.['x-portal-role'];
  if (typeof hdr === 'string' && hdr.trim().toUpperCase() === 'EMPLOYEE') {
    return 'EMPLOYEE';
  }
  return 'SUPER_USER';
}

export function createAuthMiddleware({ db, getAuthSecret, getKioskSecret }) {
  const loadActiveUser = (req) => {
    if (req._authResolved) return req.authUser || null;
    req._authResolved = true;
    const token = extractBearerToken(req);
    if (!token) return null;
    const parsed = verifyAuthToken(token, getAuthSecret());
    if (!parsed) return null;

    const emp = db
      .prepare(
        "SELECT id, nik, name, department, department_id, role, system_role, job_level, supervisor_id, can_access_portal, portal_permissions, super_permissions, is_terminal_admin, status FROM employees WHERE id = ? AND status = 'active'"
      )
      .get(Number(parsed.id));
    if (!emp) return null;
    const isSuperAcct = isSuperAdminAccount(emp);
    const parsedPerms = parsePortalPermissions(emp.portal_permissions);
    const parsedSuperPerms = parseSuperPermissions(emp.super_permissions);
    const empCanPortal = Boolean(emp.can_access_portal);
    const requestedRole = extractPortalRole(req);
    const actingAsEmployee = isSuperAcct && requestedRole === 'EMPLOYEE' && empCanPortal;
    const effectiveSuper = isSuperAcct && !actingAsEmployee;
    req.authUser = {
      ...emp,
      system_role: effectiveSuper ? 'SUPER_ADMIN' : (emp.system_role || 'USER'),
      job_level: emp.job_level || 'KARYAWAN',
      can_access_portal: Boolean(empCanPortal || effectiveSuper || isDirectorUser(emp)),
      portal_permissions: effectiveSuper || isDirectorUser(emp)
        ? Object.fromEntries(ALL_PORTAL_PERMS.map((k) => [k, true]))
        : parsedPerms,
      super_permissions: effectiveSuper
        ? Object.fromEntries(ALL_SUPER_PERMS.map((k) => [k, true]))
        : actingAsEmployee
          ? {}
          : parsedSuperPerms,
      employee_can_access_portal: empCanPortal,
      employee_portal_permissions: parsedPerms,
      is_super_admin: effectiveSuper,
      is_super_admin_account: isSuperAcct,
      acting_as_employee: actingAsEmployee,
      active_portal_role: actingAsEmployee ? 'EMPLOYEE' : 'SUPER_USER',
      is_terminal_admin: Boolean(emp.is_terminal_admin),
    };
    return req.authUser;
  };

  const requireAuth = (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Sesi login tidak valid atau telah berakhir.' });
    }
    return next();
  };

  const requireHrAdmin = (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login Portal terlebih dahulu.' });
    }
    if (!canOpenPortal(user)) {
      return res.status(403).json({ error: 'Akses ditolak: akun Anda belum diberi hak akses Portal.' });
    }
    return next();
  };

  const requirePortalPermission = (perm) => (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login Portal terlebih dahulu.' });
    }
    if (!hasPortalPermission(user, perm)) {
      return res.status(403).json({ error: `Akses ditolak: Anda tidak memiliki izin fitur "${perm}".` });
    }
    return next();
  };

  const requireDirectorOrSuperAdmin = (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
    }
    if (!isSuperAdminUser(user) && !isDirectorUser(user)) {
      return res.status(403).json({ error: 'Akses ditolak: hanya Direktur atau Super User yang berwenang.' });
    }
    return next();
  };

  const requireSuperAdmin = (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login Super Admin terlebih dahulu.' });
    }
    if (!isSuperAdminUser(user)) {
      return res.status(403).json({ error: 'Akses ditolak: khusus Super User A001.' });
    }
    return next();
  };

  const requireSuperPermission = (perm) => (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login Portal terlebih dahulu.' });
    }
    if (!hasSuperPermission(user, perm)) {
      return res.status(403).json({ error: 'Akses ditolak: otorisasi khusus Super User diperlukan untuk fitur ini.' });
    }
    return next();
  };

  const requireSupervisorOrHr = (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
    }
    const subCount = db
      .prepare("SELECT COUNT(*) as c FROM employees WHERE supervisor_id = ? AND status = 'active'")
      .get(user.id).c;
    const isAtasanLevel = (JOB_RANK[user.job_level || 'KARYAWAN'] || 1) >= JOB_RANK.PIMPINAN_DEPT;
    if (isSuperAdminUser(user) || isAtasanLevel || subCount > 0 || hasPortalPermission(user, 'overtime')) {
      return next();
    }
    return res.status(403).json({ error: 'Akses ditolak: hanya Atasan/Pimpinan atau petugas berwenang yang dapat menginput lembur.' });
  };

  const requireTerminalOrHrAdmin = (req, res, next) => {
    const user = loadActiveUser(req);
    if (user && canOpenPortal(user)) {
      return next();
    }
    const verifierId = Number(req.body?.adminVerifierId || 0);
    if (verifierId > 0) {
      const verifier = db
        .prepare("SELECT id, is_terminal_admin FROM employees WHERE id = ? AND status = 'active'")
        .get(verifierId);
      if (verifier && verifier.is_terminal_admin) {
        return next();
      }
    }
    return res.status(403).json({
      error: 'Akses ditolak: butuh login Admin HR atau verifikasi wajah Admin Terminal.',
    });
  };

  const isValidKioskRequest = (req) => {
    const supplied = extractKioskKey(req);
    if (!supplied) return false;
    // 1. Check trusted_terminals persistent device_token
    try {
      const term = db
        .prepare(`
          SELECT t.*, l.name as location_name
          FROM trusted_terminals t
          LEFT JOIN locations l ON l.id = t.location_id
          WHERE t.device_token = ? AND t.is_active = 1
          LIMIT 1
        `)
        .get(supplied);
      if (term) {
        req.terminal = term;
        db.prepare("UPDATE trusted_terminals SET last_seen_at = datetime('now') WHERE id = ?").run(term.id);
        return true;
      }
    } catch {
      // ignore if table not ready
    }
    // 2. Fallback to global kiosk_secret
    if (!getKioskSecret) return false;
    const expected = String(getKioskSecret() || '').trim();
    if (!expected) return false;
    const a = Buffer.from(supplied);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  const requireAuthOrKiosk = (req, res, next) => {
    if (isValidKioskRequest(req)) {
      req.isKiosk = true;
      return next();
    }
    const user = loadActiveUser(req);
    if (user) return next();
    return res.status(401).json({
      error: 'Akses ditolak: butuh login atau aktivasi kunci Kiosk Terminal.',
      code: 'KIOSK_OR_AUTH_REQUIRED',
    });
  };

  return {
    loadActiveUser,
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
  };
}
