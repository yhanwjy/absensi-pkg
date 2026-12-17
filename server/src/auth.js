import crypto from 'node:crypto';

const TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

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
        "SELECT id, nik, name, department, role, system_role, is_terminal_admin, status FROM employees WHERE id = ? AND status = 'active'"
      )
      .get(Number(parsed.id));
    if (!emp) return null;
    req.authUser = {
      ...emp,
      system_role: emp.system_role || 'USER',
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
      return res.status(401).json({ error: 'Silakan login Admin HR / Super Admin terlebih dahulu.' });
    }
    if (user.system_role !== 'HR_ADMIN' && user.system_role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Akses ditolak: akun Anda tidak memiliki role Admin HR.' });
    }
    return next();
  };

  const requireSuperAdmin = (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login Super Admin terlebih dahulu.' });
    }
    if (user.system_role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Akses ditolak: khusus Super Admin.' });
    }
    return next();
  };

  const requireSupervisorOrHr = (req, res, next) => {
    const user = loadActiveUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
    }
    if (!['SUPER_ADMIN', 'HR_ADMIN', 'ATASAN'].includes(user.system_role)) {
      return res.status(403).json({ error: 'Akses ditolak: hanya Atasan atau Admin HR yang dapat menginput lembur.' });
    }
    return next();
  };

  const requireTerminalOrHrAdmin = (req, res, next) => {
    const user = loadActiveUser(req);
    if (user && (user.system_role === 'HR_ADMIN' || user.system_role === 'SUPER_ADMIN')) {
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
    requireSuperAdmin,
    requireSupervisorOrHr,
    requireTerminalOrHrAdmin,
  };
}
