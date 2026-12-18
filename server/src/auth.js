import crypto from 'node:crypto';

const TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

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

export function isSuperAdminUser(user) {
  return Boolean(user && String(user.nik || '').trim().toUpperCase() === 'A001');
}

export function isDirectorUser(user) {
  return Boolean(user && (user.job_level === 'DIREKTUR_UTAMA' || user.job_level === 'DIREKTUR_OPS'));
}

export function parsePortalPermissions(raw) {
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
  for (const key of ALL_PORTAL_PERMS) {
    out[key] = Boolean(obj[key]);
  }
  return out;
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

export function createAuthMiddleware({ db, getAuthSecret }) {
  const loadActiveUser = (req) => {
    if (req._authResolved) return req.authUser || null;
    req._authResolved = true;
    const token = extractBearerToken(req);
    if (!token) return null;
    const parsed = verifyAuthToken(token, getAuthSecret());
    if (!parsed) return null;

    const emp = db
      .prepare(
        "SELECT id, nik, name, department, department_id, role, system_role, job_level, supervisor_id, can_access_portal, portal_permissions, is_terminal_admin, status FROM employees WHERE id = ? AND status = 'active'"
      )
      .get(Number(parsed.id));
    if (!emp) return null;
    const isSuper = isSuperAdminUser(emp);
    const parsedPerms = parsePortalPermissions(emp.portal_permissions);
    req.authUser = {
      ...emp,
      system_role: isSuper ? 'SUPER_ADMIN' : (emp.system_role || 'USER'),
      job_level: emp.job_level || 'KARYAWAN',
      can_access_portal: Boolean(emp.can_access_portal || isSuper || isDirectorUser(emp)),
      portal_permissions: isSuper || isDirectorUser(emp)
        ? Object.fromEntries(ALL_PORTAL_PERMS.map((k) => [k, true]))
        : parsedPerms,
      is_super_admin: isSuper,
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

  return {
    loadActiveUser,
    requireAuth,
    requireHrAdmin,
    requirePortalPermission,
    requireDirectorOrSuperAdmin,
    requireSuperAdmin,
    requireSupervisorOrHr,
    requireTerminalOrHrAdmin,
  };
}
