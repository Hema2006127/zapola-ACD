import jwt from 'jsonwebtoken';

export const AUTH_COOKIE_NAME = 'zabola_session';

export async function signAuthToken(store, user) {
  const secret = await store.getSetting('jwt_secret');
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      sv: user.session_version,
    },
    secret,
    { expiresIn: '7d', algorithm: 'HS256' }
  );
}

// One place for cookie options so login and password change can't drift apart.
export function authCookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && req.secure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

export async function verifyAuthCookie(store, req) {
  const token = req.cookies?.[AUTH_COOKIE_NAME];
  if (!token) return null;
  try {
    const secret = await store.getSetting('jwt_secret');
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    const user = await store.findUserById(payload.sub);
    if (!user || !user.is_active) return null;
    // Self-registered accounts can't use the platform until the teacher approves them
    if (user.approval_status && user.approval_status !== 'approved') return null;

    // session_version is bumped on logout, password change and (for students, when the
    // single-device lock is on) on every new login — any older token becomes invalid.
    if (Number(payload.sv) !== Number(user.session_version)) {
      return null;
    }
    return user;
  } catch {
    return null;
  }
}

export function attachUser(store) {
  return async (req, _res, next) => {
    try {
      req.user = await verifyAuthCookie(store, req);
    } catch {
      req.user = null;
    }
    next();
  };
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول للوصول إلى هذا المحتوى' });
  }
  next();
}

// Admin or assistant ("editor"): may add videos / files / folders to courses — nothing else.
export const isStaff = (user) => user?.role === 'admin' || user?.role === 'editor';

export function requireStaff(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً' });
  }
  if (!isStaff(req.user)) {
    return res.status(403).json({ error: 'صلاحية غير كافية' });
  }
  next();
}

// Admin, or an assistant the admin allowed to organize content (move / reorder / delete folders and lessons)
export const canOrganize = (user) => user?.role === 'admin' || (user?.role === 'editor' && Boolean(user?.can_organize));

export function requireOrganizer(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً' });
  }
  if (!canOrganize(req.user)) {
    return res.status(403).json({ error: 'مش معاك صلاحية تنظيم المحتوى — اطلبها من الأدمن' });
  }
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'صلاحية غير كافية — متاح للمعلم/الأدمن فقط' });
  }
  next();
}
