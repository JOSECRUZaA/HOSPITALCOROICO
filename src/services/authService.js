const crypto = require('node:crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const [, salt, originalHex] = storedHash.split(':');
  if (!salt || !originalHex) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (candidate.length !== original.length) return false;
  return crypto.timingSafeEqual(candidate, original);
}

class AuthService {
  constructor(db, auditFn) {
    this.db = db;
    this.audit = auditFn;
    // In-memory session store: token -> { userId, lastActivityMs, ip }
    this.sessions = new Map();
  }

  getInactivityTimeoutMinutes() {
    const row = this.db
      .prepare("SELECT valor FROM configuracion WHERE clave = 'sesion_minutos_inactividad'")
      .get();
    const parsed = Number.parseInt(row?.valor ?? '15', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 15;
  }

  getUserPermissions(userId) {
    const user = this.db
      .prepare(`
        SELECT u.id, u.rol_id, u.nombre_completo, u.username, u.activo, u.ultimo_acceso,
               r.nombre AS rol_nombre, r.descripcion AS rol_descripcion
        FROM usuarios u
        JOIN roles r ON r.id = u.rol_id
        WHERE u.id = ?
      `)
      .get(userId);
    if (!user) return null;

    const perms = this.db
      .prepare(`
        SELECT p.codigo
        FROM rol_permiso rp
        JOIN permisos p ON p.id = rp.permiso_id
        WHERE rp.rol_id = ?
        ORDER BY p.codigo
      `)
      .all(user.rol_id)
      .map((r) => r.codigo);

    // Punto abierto del documento: permitir temporalmente que Farmacia registre recetas en transicion
    if (user.rol_nombre === 'Farmacia') {
      const cfg = this.db
        .prepare("SELECT valor FROM configuracion WHERE clave = 'permitir_farmacia_registrar_receta'")
        .get();
      if (cfg?.valor === '1' && !perms.includes('receta.registrar')) {
        perms.push('receta.registrar');
      }
    }

    return {
      ...user,
      permisos: perms,
    };
  }

  login(username, password, ip = '127.0.0.1') {
    const cleanUser = String(username || '').trim();
    const user = this.db
      .prepare('SELECT id, username, password_hash, activo FROM usuarios WHERE username = ?')
      .get(cleanUser);

    if (!user || !verifyPassword(String(password || ''), user.password_hash)) {
      this.audit(null, 'login_fallido', 'usuarios', user?.id ?? null, null, { username: cleanUser }, ip);
      const err = new Error('Credenciales invalidas.');
      err.status = 401;
      throw err;
    }

    if (user.activo !== 1) {
      this.audit(user.id, 'login_bloqueado_inactivo', 'usuarios', user.id, null, { username: cleanUser }, ip);
      const err = new Error('Usuario inactivo. Contacte a Administracion (RN-12).');
      err.status = 403;
      throw err;
    }

    this.db
      .prepare("UPDATE usuarios SET ultimo_acceso = datetime('now', 'localtime') WHERE id = ?")
      .run(user.id);

    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, {
      userId: user.id,
      lastActivityMs: Date.now(),
      ip,
    });

    const profile = this.getUserPermissions(user.id);
    this.audit(user.id, 'login', 'usuarios', user.id, null, { rol: profile.rol_nombre }, ip);

    return {
      token,
      timeoutMinutes: this.getInactivityTimeoutMinutes(),
      usuario: profile,
    };
  }

  authenticate(token) {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;

    const timeoutMs = this.getInactivityTimeoutMinutes() * 60 * 1000;
    if (Date.now() - session.lastActivityMs > timeoutMs) {
      this.sessions.delete(token);
      this.audit(session.userId, 'sesion_expirada', 'usuarios', session.userId, null, { motivo: 'inactividad' }, session.ip);
      return { expired: true };
    }

    const profile = this.getUserPermissions(session.userId);
    if (!profile || profile.activo !== 1) {
      this.sessions.delete(token);
      return null;
    }

    session.lastActivityMs = Date.now();
    return {
      token,
      timeoutMinutes: this.getInactivityTimeoutMinutes(),
      usuario: profile,
    };
  }

  logout(token, ip = '127.0.0.1') {
    const session = this.sessions.get(token);
    if (session) {
      this.sessions.delete(token);
      this.audit(session.userId, 'logout', 'usuarios', session.userId, null, null, ip);
    }
  }

  hasPermission(usuario, permissionCode) {
    return Array.isArray(usuario?.permisos) && usuario.permisos.includes(permissionCode);
  }
}

module.exports = {
  AuthService,
  hashPassword,
  verifyPassword,
};
