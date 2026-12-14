const { AppError } = require('../services/inventoryService');
const { hashPassword } = require('../services/authService');
const { buildXlsxReport, buildPdfReport, normalizeReportType } = require('../services/reportExportService');

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  if (req.body !== undefined) {
    try {
      if (typeof req.body === 'string') {
        return Promise.resolve(req.body ? JSON.parse(req.body) : {});
      }
      if (Buffer.isBuffer(req.body)) {
        return Promise.resolve(req.body.length ? JSON.parse(req.body.toString('utf8')) : {});
      }
      return Promise.resolve(req.body || {});
    } catch {
      return Promise.reject(new AppError('JSON invalido en la solicitud.', 400));
    }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new AppError('Cuerpo de solicitud demasiado grande.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new AppError('JSON invalido en la solicitud.', 400));
      }
    });
    req.on('error', reject);
  });
}

function getClientIp(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '127.0.0.1';
}

function getToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function csvEscape(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

function createApiHandler(db, auth, inv) {
  function requireAuth(req, res) {
    const token = getToken(req);
    const session = auth.authenticate(token);
    if (!session) {
      sendJson(res, 401, { error: 'Sesion no valida o no iniciada.' });
      return null;
    }
    if (session.expired) {
      sendJson(res, 401, { error: 'Sesion expirada por inactividad (RN-12). Inicie sesion nuevamente.', expired: true });
      return null;
    }
    return session;
  }

  function requirePerm(session, res, ...permCodes) {
    const ok = permCodes.some((p) => auth.hasPermission(session.usuario, p));
    if (!ok) {
      sendJson(res, 403, { error: `Acceso denegado. Requiere permiso: ${permCodes.join(' o ')} (RN-10).` });
      return false;
    }
    return true;
  }

  return async function handleApi(req, res, urlObj) {
    const { pathname, searchParams } = urlObj;
    const method = req.method;
    const ip = getClientIp(req);

    try {
      // Health
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, system: 'Inventario Farmaceutico Coroico MVP' });
      }

      // Auth
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const result = auth.login(body.username, body.password, ip);
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        const token = getToken(req);
        auth.logout(token, ip);
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        const session = requireAuth(req, res);
        if (!session) return;
        return sendJson(res, 200, {
          usuario: session.usuario,
          timeoutMinutes: session.timeoutMinutes,
        });
      }

      // Authenticated routes
      const session = requireAuth(req, res);
      if (!session) return;
      const user = session.usuario;

      // Dashboard
      if (method === 'GET' && pathname === '/api/dashboard') {
        if (!requirePerm(session, res, 'stock.consultar')) return;
        return sendJson(res, 200, inv.getDashboard());
      }

      // Catalogos auxiliares
      if (method === 'GET' && pathname === '/api/catalogos') {
        return sendJson(res, 200, inv.listCatalogos());
      }

      // Medicamentos
      if (method === 'GET' && pathname === '/api/medicamentos') {
        if (!requirePerm(session, res, 'catalogo.consultar', 'stock.consultar')) return;
        return sendJson(res, 200, { items: inv.listMedicamentos(searchParams.get('q') || '') });
      }

      if (method === 'POST' && pathname === '/api/medicamentos') {
        if (!requirePerm(session, res, 'catalogo.gestionar')) return;
        const body = await readJsonBody(req);
        const created = inv.createMedicamento(body, user.id, ip);
        return sendJson(res, 201, { item: created });
      }

      const medMatch = pathname.match(/^\/api\/medicamentos\/(\d+)$/);
      if (method === 'PUT' && medMatch) {
        if (!requirePerm(session, res, 'catalogo.gestionar')) return;
        const body = await readJsonBody(req);
        const updated = inv.updateMedicamento(medMatch[1], body, user.id, ip);
        return sendJson(res, 200, { item: updated });
      }

      const fefoMatch = pathname.match(/^\/api\/medicamentos\/(\d+)\/fefo$/);
      if (method === 'GET' && fefoMatch) {
        if (!requirePerm(session, res, 'stock.consultar', 'dispensar')) return;
        return sendJson(res, 200, inv.getFefoLotsForMedicamento(fefoMatch[1], true));
      }

      // Lotes
      if (method === 'GET' && pathname === '/api/lotes') {
        if (!requirePerm(session, res, 'stock.consultar')) return;
        const items = inv.listLotes({
          medicamento_id: searchParams.get('medicamento_id'),
          estado: searchParams.get('estado'),
          q: searchParams.get('q'),
        });
        return sendJson(res, 200, { items });
      }

      if (method === 'POST' && pathname === '/api/lotes') {
        if (!requirePerm(session, res, 'lote.ingresar')) return;
        const body = await readJsonBody(req);
        const created = inv.createLote(body, user.id, ip);
        return sendJson(res, 201, { item: created });
      }

      // Recetas
      if (method === 'GET' && pathname === '/api/recetas') {
        if (!requirePerm(session, res, 'receta.registrar', 'dispensar', 'stock.consultar')) return;
        return sendJson(res, 200, {
          items: inv.listRecetas({
            estado: searchParams.get('estado') || '',
            q: searchParams.get('q') || '',
          }),
        });
      }

      if (method === 'POST' && pathname === '/api/recetas') {
        if (!requirePerm(session, res, 'receta.registrar')) return;
        const body = await readJsonBody(req);
        const created = inv.createReceta(body, user.id, ip);
        return sendJson(res, 201, { item: created });
      }

      const recetaEstadoMatch = pathname.match(/^\/api\/recetas\/(\d+)\/estado$/);
      if (method === 'PATCH' && recetaEstadoMatch) {
        if (!requirePerm(session, res, 'receta.registrar', 'dispensar')) return;
        const body = await readJsonBody(req);
        const updated = inv.updateRecetaEstado(recetaEstadoMatch[1], body.estado, body.motivo_cancelacion, user.id, ip);
        return sendJson(res, 200, { item: updated });
      }

      const recetaPreviewMatch = pathname.match(/^\/api\/recetas\/(\d+)\/dispensacion-preview$/);
      if (method === 'GET' && recetaPreviewMatch) {
        if (!requirePerm(session, res, 'dispensar')) return;
        return sendJson(res, 200, inv.getDispensacionPreview(recetaPreviewMatch[1]));
      }

      const recetaDispMatch = pathname.match(/^\/api\/recetas\/(\d+)\/dispensar$/);
      if (method === 'POST' && recetaDispMatch) {
        if (!requirePerm(session, res, 'dispensar')) return;
        const body = await readJsonBody(req);
        const result = inv.dispensarReceta(recetaDispMatch[1], body, user.id, ip);
        return sendJson(res, 201, result);
      }

      // Kardex
      if (method === 'GET' && pathname === '/api/kardex') {
        if (!requirePerm(session, res, 'stock.consultar', 'reporte.ver')) return;
        const items = inv.listKardex({
          medicamento_id: searchParams.get('medicamento_id'),
          tipo: searchParams.get('tipo'),
          lote_id: searchParams.get('lote_id'),
        });
        return sendJson(res, 200, { items });
      }

      // Notas de ajuste
      if (method === 'GET' && pathname === '/api/ajustes') {
        if (!requirePerm(session, res, 'ajuste.registrar', 'ajuste.aprobar', 'reporte.ver')) return;
        return sendJson(res, 200, { items: inv.listNotasAjuste() });
      }

      if (method === 'POST' && pathname === '/api/ajustes') {
        if (!requirePerm(session, res, 'ajuste.registrar')) return;
        const body = await readJsonBody(req);
        const created = inv.createNotaAjuste(body, user.id, ip);
        return sendJson(res, 201, { item: created });
      }

      const ajusteResolverMatch = pathname.match(/^\/api\/ajustes\/(\d+)\/resolver$/);
      if (method === 'POST' && ajusteResolverMatch) {
        if (!requirePerm(session, res, 'ajuste.aprobar')) return;
        const body = await readJsonBody(req);
        const updated = inv.resolverNotaAjuste(ajusteResolverMatch[1], body.decision, body.signo, user.id, ip);
        return sendJson(res, 200, { item: updated });
      }

      // Alertas
      if (method === 'GET' && pathname === '/api/alertas') {
        if (!requirePerm(session, res, 'stock.consultar')) return;
        const includeAttended = searchParams.get('todas') === '1';
        return sendJson(res, 200, { items: inv.listAlertas(includeAttended) });
      }

      if (method === 'POST' && pathname === '/api/alertas/sincronizar') {
        if (!requirePerm(session, res, 'stock.consultar')) return;
        const sync = inv.syncLotStatesAndAlerts();
        return sendJson(res, 200, { ok: true, ...sync });
      }

      const alertaAtenderMatch = pathname.match(/^\/api\/alertas\/(\d+)\/atender$/);
      if (method === 'POST' && alertaAtenderMatch) {
        if (!requirePerm(session, res, 'lote.ingresar', 'dispensar', 'ajuste.registrar', 'ajuste.aprobar')) return;
        const updated = inv.atenderAlerta(alertaAtenderMatch[1], user.id, ip);
        return sendJson(res, 200, { item: updated });
      }

      // Reportes y Bitacora
      if (method === 'GET' && pathname === '/api/reportes') {
        if (!requirePerm(session, res, 'reporte.ver')) return;
        return sendJson(res, 200, inv.getReportes());
      }

      if (method === 'GET' && pathname === '/api/reportes/exportar') {
        if (!requirePerm(session, res, 'reporte.ver')) return;
        const tipo = normalizeReportType(searchParams.get('tipo') || 'stock');
        const formato = String(searchParams.get('formato') || 'csv').trim().toLowerCase();
        const reps = inv.getReportes();
        const bitacora = tipo === 'bitacora' ? inv.listBitacora(250) : [];
        const meta = {
          usuario: user.nombre_completo,
          rol: user.rol_nombre,
        };
        const now = new Date();
        const fechaTag = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;

        if (formato === 'xlsx') {
          const buffer = buildXlsxReport(tipo, reps, bitacora, meta);
          res.writeHead(200, {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="reporte_${tipo}_${fechaTag}.xlsx"`,
            'Content-Length': buffer.length,
            'Cache-Control': 'no-store',
          });
          return res.end(buffer);
        }

        if (formato === 'pdf') {
          const buffer = buildPdfReport(tipo, reps, bitacora, meta);
          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="reporte_${tipo}_${fechaTag}.pdf"`,
            'Content-Length': buffer.length,
            'Cache-Control': 'no-store',
          });
          return res.end(buffer);
        }

        let csv = '';
        if (tipo === 'vencimientos') {
          csv = toCsv(
            ['medicamento_id', 'nombre', 'numero_lote', 'fecha_vencimiento', 'cantidad_actual', 'dias_para_vencer', 'horizonte'],
            reps.vencimientos
          );
        } else if (tipo === 'consumo') {
          csv = toCsv(['medicamento_id', 'nombre', 'concentracion', 'total_dispensado', 'recetas_atendidas'], reps.consumo);
        } else if (tipo === 'perdidas') {
          csv = toCsv(
            ['medicamento_codigo', 'medicamento_nombre', 'concentracion', 'numero_lote', 'fecha_vencimiento', 'cantidad_perdida', 'origen', 'fecha_evento'],
            reps.perdidasVencimiento
          );
        } else if (tipo === 'desvios') {
          csv = toCsv(
            ['fecha_hora', 'receta_id', 'medicamento_nombre', 'lote_sugerido', 'lote_entregado', 'cantidad', 'justificacion_desvio', 'dispensado_por'],
            reps.desvios
          );
        } else if (tipo === 'bitacora') {
          csv = toCsv(['id', 'fecha_hora', 'usuario_id', 'username', 'nombre_completo', 'accion', 'entidad', 'entidad_id', 'datos_nuevos'], bitacora);
        } else {
          csv = toCsv(
            ['medicamento_id', 'codigo', 'nombre', 'concentracion', 'stock_disponible', 'stock_minimo', 'stock_critico'],
            reps.stock
          );
        }
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="reporte_${tipo}_${fechaTag}.csv"`,
        });
        return res.end(csv);
      }

      if (method === 'GET' && pathname === '/api/bitacora') {
        if (!requirePerm(session, res, 'reporte.ver', 'usuarios.administrar')) return;
        return sendJson(res, 200, { items: inv.listBitacora() });
      }

      // Administracion: usuarios, servicios, configuracion, matriz de permisos
      if (method === 'GET' && pathname === '/api/admin/overview') {
        if (!requirePerm(session, res, 'usuarios.administrar')) return;
        const usuarios = db
          .prepare(`
            SELECT u.id, u.rol_id, u.nombre_completo, u.username, u.activo, u.ultimo_acceso, u.creado_en,
                   r.nombre AS rol_nombre
            FROM usuarios u
            JOIN roles r ON r.id = u.rol_id
            ORDER BY u.id ASC
          `)
          .all();
        const servicios = db.prepare('SELECT * FROM servicios ORDER BY id ASC').all();
        const configuracion = db.prepare('SELECT * FROM configuracion ORDER BY clave ASC').all();
        const roles = db.prepare('SELECT * FROM roles ORDER BY id ASC').all();
        const matriz = db
          .prepare(`
            SELECT r.nombre AS rol, p.codigo AS permiso, p.descripcion
            FROM rol_permiso rp
            JOIN roles r ON r.id = rp.rol_id
            JOIN permisos p ON p.id = rp.permiso_id
            ORDER BY r.id, p.codigo
          `)
          .all();
        return sendJson(res, 200, { usuarios, servicios, configuracion, roles, matriz });
      }

      if (method === 'POST' && pathname === '/api/admin/usuarios') {
        if (!requirePerm(session, res, 'usuarios.administrar')) return;
        const body = await readJsonBody(req);
        const nombreCompleto = String(body.nombre_completo || '').trim();
        const username = String(body.username || '').trim().toLowerCase();
        const password = String(body.password || '');
        const rolId = Number.parseInt(body.rol_id, 10);

        if (!nombreCompleto || !username || password.length < 6 || !rolId) {
          throw new AppError('Nombre completo, usuario, rol y contrasena (min 6 caracteres) son obligatorios.');
        }

        const created = inv.withTransaction(() => {
          try {
            const r = db
              .prepare(`
                INSERT INTO usuarios (rol_id, nombre_completo, username, password_hash, activo)
                VALUES (?, ?, ?, ?, 1)
              `)
              .run(rolId, nombreCompleto, username, hashPassword(password));
            const u = db
              .prepare('SELECT id, rol_id, nombre_completo, username, activo, creado_en FROM usuarios WHERE id = ?')
              .get(r.lastInsertRowid);
            inv.writeBitacora(user.id, 'crear_usuario', 'usuarios', u.id, null, u, ip);
            return u;
          } catch (err) {
            if (String(err.message).includes('UNIQUE constraint failed')) {
              throw new AppError(`El nombre de usuario '${username}' ya existe.`, 409);
            }
            throw err;
          }
        });
        return sendJson(res, 201, { item: created });
      }

      const userToggleMatch = pathname.match(/^\/api\/admin\/usuarios\/(\d+)$/);
      if (method === 'PATCH' && userToggleMatch) {
        if (!requirePerm(session, res, 'usuarios.administrar')) return;
        const targetId = Number.parseInt(userToggleMatch[1], 10);
        const body = await readJsonBody(req);
        const current = db.prepare('SELECT id, rol_id, nombre_completo, username, activo FROM usuarios WHERE id = ?').get(targetId);
        if (!current) throw new AppError('Usuario no encontrado.', 404);
        if (targetId === user.id && body.activo === false) {
          throw new AppError('No puede desactivar su propia cuenta en sesion.');
        }

        const nextActivo = body.activo !== undefined ? (body.activo ? 1 : 0) : current.activo;
        const nextRol = body.rol_id !== undefined ? Number.parseInt(body.rol_id, 10) : current.rol_id;
        if (targetId === user.id && nextRol !== current.rol_id) {
          throw new AppError('No puede cambiar el rol de su propia cuenta en sesion.');
        }
        const rolExists = db.prepare('SELECT id FROM roles WHERE id = ?').get(nextRol);
        if (!rolExists) throw new AppError('Rol especificado no valido.', 400);

        const updated = inv.withTransaction(() => {
          db.prepare("UPDATE usuarios SET activo = ?, rol_id = ?, actualizado_en = datetime('now', 'localtime') WHERE id = ?").run(
            nextActivo,
            nextRol,
            targetId
          );
          const u = db.prepare('SELECT id, rol_id, nombre_completo, username, activo FROM usuarios WHERE id = ?').get(targetId);
          inv.writeBitacora(user.id, 'editar_usuario', 'usuarios', targetId, current, u, ip);
          return u;
        });
        return sendJson(res, 200, { item: updated });
      }

      if (method === 'POST' && pathname === '/api/admin/servicios') {
        if (!requirePerm(session, res, 'usuarios.administrar')) return;
        const body = await readJsonBody(req);
        const nombre = String(body.nombre || '').trim();
        if (!nombre) throw new AppError('El nombre del servicio es obligatorio.');
        const created = inv.withTransaction(() => {
          try {
            const r = db.prepare('INSERT INTO servicios (nombre, activo) VALUES (?, 1)').run(nombre);
            const s = db.prepare('SELECT * FROM servicios WHERE id = ?').get(r.lastInsertRowid);
            inv.writeBitacora(user.id, 'crear_servicio', 'servicios', s.id, null, s, ip);
            return s;
          } catch (err) {
            if (String(err.message).includes('UNIQUE constraint failed')) {
              throw new AppError(`El servicio '${nombre}' ya existe.`, 409);
            }
            throw err;
          }
        });
        return sendJson(res, 201, { item: created });
      }

      if (method === 'PUT' && pathname === '/api/admin/configuracion') {
        if (!requirePerm(session, res, 'usuarios.administrar')) return;
        const body = await readJsonBody(req);
        const entries = body.config || {};
        inv.withTransaction(() => {
          const prev = inv.getConfigMap().map;
          const upd = db.prepare('UPDATE configuracion SET valor = ? WHERE clave = ?');
          for (const [k, v] of Object.entries(entries)) {
            upd.run(String(v).trim(), k);
          }
          const next = inv.getConfigMap().map;
          inv.writeBitacora(user.id, 'actualizar_configuracion', 'configuracion', null, prev, next, ip);
        });
        inv.syncLotStatesAndAlerts();
        return sendJson(res, 200, { configuracion: db.prepare('SELECT * FROM configuracion ORDER BY clave').all() });
      }

      return sendJson(res, 404, { error: 'Ruta de API no encontrada.' });
    } catch (err) {
      if (err instanceof AppError || typeof err?.status === 'number') {
        return sendJson(res, err.status, { error: err.message, code: err.code });
      }
      // Capturar errores de triggers SQLite (RN-04, RN-08, RNF-06)
      if (String(err.message || '').includes('RN-')) {
        return sendJson(res, 422, { error: err.message });
      }
      console.error('[API Error]', err);
      return sendJson(res, 500, { error: 'Error interno del servidor.' });
    }
  };
}

module.exports = { createApiHandler };
