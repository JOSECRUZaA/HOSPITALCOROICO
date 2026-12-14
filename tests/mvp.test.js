const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createApp } = require('../src/server');

async function apiJson(app, path, { method = 'GET', token, body } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = path;
  req.headers = { host: 'localhost' };
  if (token) req.headers.authorization = `Bearer ${token}`;
  if (body !== undefined) req.headers['content-type'] = 'application/json';
  req.socket = { remoteAddress: '127.0.0.1' };
  req.destroy = () => {};

  let status = 200;
  let headers = {};
  const chunks = [];
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });

  const res = {
    writeHead(code, hdrs = {}) {
      status = code;
      headers = hdrs;
    },
    end(chunk) {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      resolveDone();
    },
  };

  const urlObj = new URL(path, 'http://localhost');
  const handlerPromise = app.apiHandler(req, res, urlObj);

  process.nextTick(() => {
    if (body !== undefined) {
      req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
    }
    req.emit('end');
  });

  await Promise.all([handlerPromise, done]);
  const rawBuffer = Buffer.concat(chunks);
  const raw = rawBuffer.toString('utf8');
  const data = headers['Content-Type']?.includes('application/json') ? JSON.parse(raw) : raw;
  return { status, data, headers, rawBuffer };
}

test('MVP Farmacia: autenticacion, RBAC y reglas de negocio RN-03..RN-13', async (t) => {
  const app = createApp({ dbPath: ':memory:' });
  t.after(() => app.close());

  // 1. Login por rol (incluye verificacion insensible a mayusculas/minusculas en username)
  const loginFarm = await apiJson(app, '/api/auth/login', {
    method: 'POST',
    body: { username: 'FARMACIA', password: 'Farmacia2026*' },
  });
  assert.equal(loginFarm.status, 200);
  const farmToken = loginFarm.data.token;

  const loginEnf = await apiJson(app, '/api/auth/login', {
    method: 'POST',
    body: { username: 'enfermeria', password: 'Enfermeria2026*' },
  });
  assert.equal(loginEnf.status, 200);
  const enfToken = loginEnf.data.token;

  const loginAdmin = await apiJson(app, '/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'Admin2026*' },
  });
  assert.equal(loginAdmin.status, 200);
  const adminToken = loginAdmin.data.token;

  // 2. RBAC (RN-10): Enfermeria no puede crear medicamentos ni dispensar
  const deniedMed = await apiJson(app, '/api/medicamentos', {
    method: 'POST',
    token: enfToken,
    body: {
      codigo: 'MED-999',
      nombre: 'Prueba',
      principio_activo: 'Prueba',
      concentracion: '10 mg',
      forma_farmaceutica_id: 1,
    },
  });
  assert.equal(deniedMed.status, 403);

  // 3. RN-11: No dos medicamentos con misma identidad (nombre + concentracion + forma)
  const dupMed = await apiJson(app, '/api/medicamentos', {
    method: 'POST',
    token: farmToken,
    body: {
      codigo: 'MED-DUP',
      nombre: 'Amoxicilina',
      principio_activo: 'Amoxicilina trihidrato',
      concentracion: '500 mg',
      forma_farmaceutica_id: 2, // Capsula
    },
  });
  assert.equal(dupMed.status, 409);

  // 4. RN-08: Bloqueo de lote vencido al intentar dispensar
  const recetasRes = await apiJson(app, '/api/recetas', { token: farmToken });
  const recetaValidada = recetasRes.data.items.find((r) => r.estado === 'validada');
  assert.ok(recetaValidada, 'Debe existir receta validada de prueba');

  const preview = await apiJson(app, `/api/recetas/${recetaValidada.id}/dispensacion-preview`, { token: farmToken });
  const detAmox = preview.data.detalles.find((d) => d.nombre === 'Amoxicilina');
  const detIbup = preview.data.detalles.find((d) => d.nombre === 'Ibuprofeno');
  assert.ok(detAmox.lotes_bloqueados.length >= 1, 'Debe haber lote vencido bloqueado de Amoxicilina');
  assert.equal(detAmox.lote_sugerido.numero_lote, 'AMX-2026-A', 'FEFO debe sugerir AMX-2026-A');

  const expiredLotId = detAmox.lotes_bloqueados[0].lote_id;
  const blockedAttempt = await apiJson(app, `/api/recetas/${recetaValidada.id}/dispensar`, {
    method: 'POST',
    token: farmToken,
    body: {
      items: [
        {
          receta_detalle_id: detAmox.id,
          lote_id: expiredLotId,
          cantidad: 5,
          justificacion_desvio: 'Intento de prueba RN-08',
        },
      ],
    },
  });
  assert.equal(blockedAttempt.status, 422);
  assert.equal(blockedAttempt.data.code, 'EXPIRED_LOT_BLOCKED');

  // Verificar tambien la ultima barrera en BD (trigger trg_no_dispensar_vencido)
  assert.throws(() => {
    app.db
      .prepare(
        "INSERT INTO dispensacion_detalles (dispensacion_id, receta_detalle_id, lote_id, lote_sugerido_id, cantidad, movimiento_id, justificacion_desvio) VALUES (1, ?, ?, ?, 1, 1, 'test')"
      )
      .run(detAmox.id, expiredLotId, detAmox.lote_sugerido.lote_id);
  }, /RN-08/);

  // 5. RN-06: Desvio del lote sugerido FEFO sin justificacion debe rechazarse
  const nonFefoAmox = detAmox.lotes_disponibles.find((l) => l.lote_id !== detAmox.lote_sugerido.lote_id);
  const noJustifAttempt = await apiJson(app, `/api/recetas/${recetaValidada.id}/dispensar`, {
    method: 'POST',
    token: farmToken,
    body: {
      items: [
        { receta_detalle_id: detAmox.id, lote_id: nonFefoAmox.lote_id, cantidad: 5 },
      ],
    },
  });
  assert.equal(noJustifAttempt.status, 422);
  assert.equal(noJustifAttempt.data.code, 'FEFO_DEVIATION_JUSTIFICATION_REQUIRED');

  // 6. RN-05: No permitir dispensar mas que el saldo del lote
  const overStockAttempt = await apiJson(app, `/api/recetas/${recetaValidada.id}/dispensar`, {
    method: 'POST',
    token: farmToken,
    body: {
      items: [
        { receta_detalle_id: detAmox.id, lote_id: detAmox.lote_sugerido.lote_id, cantidad: 99999 },
      ],
    },
  });
  assert.equal(overStockAttempt.status, 422);
  assert.equal(overStockAttempt.data.code, 'INSUFFICIENT_STOCK');

  // 7. Dispensacion valida con desvio justificado en Amoxicilina y FEFO normal en Ibuprofeno
  const validDisp = await apiJson(app, `/api/recetas/${recetaValidada.id}/dispensar`, {
    method: 'POST',
    token: farmToken,
    body: {
      items: [
        {
          receta_detalle_id: detAmox.id,
          lote_id: nonFefoAmox.lote_id,
          cantidad: 21,
          justificacion_desvio: 'Caja sellada requerida para tratamiento completo',
        },
        {
          receta_detalle_id: detIbup.id,
          lote_id: detIbup.lote_sugerido.lote_id,
          cantidad: 10,
        },
      ],
    },
  });
  assert.equal(validDisp.status, 201);
  assert.equal(validDisp.data.items.length, 2);

  // 8. RN-03: Cancelar receta exige motivo obligatorio
  const recetaPend = recetasRes.data.items.find((r) => r.estado === 'registrada');
  const cancelSinMotivo = await apiJson(app, `/api/recetas/${recetaPend.id}/estado`, {
    method: 'PATCH',
    token: farmToken,
    body: { estado: 'cancelada', motivo_cancelacion: '   ' },
  });
  assert.equal(cancelSinMotivo.status, 400);

  // 9. RN-04 / RNF-06: Inmutabilidad de movimientos_stock y bitacora
  assert.throws(() => {
    app.db.prepare('UPDATE movimientos_stock SET cantidad = 999 WHERE id = 1').run();
  }, /inmutables \(RN-04\)/);
  assert.throws(() => {
    app.db.prepare('DELETE FROM movimientos_stock WHERE id = 1').run();
  }, /inmutables \(RN-04\)/);
  assert.throws(() => {
    app.db.prepare("UPDATE bitacora SET accion = 'alterada' WHERE id = 1").run();
  }, /inmutable \(RNF-06\)/);
  assert.throws(() => {
    app.db.prepare('DELETE FROM bitacora WHERE id = 1').run();
  }, /inmutable \(RNF-06\)/);

  // 10. RN-09: No duplicar alertas activas tras sincronizaciones repetidas
  const beforeAlerts = app.db.prepare('SELECT COUNT(*) AS c FROM alertas WHERE atendida = 0').get().c;
  app.inv.syncLotStatesAndAlerts();
  app.inv.syncLotStatesAndAlerts();
  const afterAlerts = app.db.prepare('SELECT COUNT(*) AS c FROM alertas WHERE atendida = 0').get().c;
  assert.equal(afterAlerts, beforeAlerts);

  // 11. RN-13: Aprobacion de nota de ajuste por Administracion aplica movimiento en Kardex
  const ajustes = await apiJson(app, '/api/ajustes', { token: adminToken });
  const ajustePend = ajustes.data.items.find((a) => a.estado === 'pendiente');
  assert.ok(ajustePend);
  const aprobado = await apiJson(app, `/api/ajustes/${ajustePend.id}/resolver`, {
    method: 'POST',
    token: adminToken,
    body: { decision: 'aprobada' },
  });
  assert.equal(aprobado.status, 200);
  assert.equal(aprobado.data.item.estado, 'aprobada');
  assert.ok(aprobado.data.item.movimiento_id);

  // 12. RN-12: Usuario desactivado no puede iniciar sesion
  const usersRes = await apiJson(app, '/api/admin/overview', { token: adminToken });
  const interno = usersRes.data.usuarios.find((u) => u.username === 'interno');
  const deact = await apiJson(app, `/api/admin/usuarios/${interno.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { activo: false },
  });
  assert.equal(deact.status, 200);

  const loginInterno = await apiJson(app, '/api/auth/login', {
    method: 'POST',
    body: { username: 'interno', password: 'Interno2026*' },
  });
  assert.equal(loginInterno.status, 403);

  // 13. Verificar exportacion CSV de reportes y dashboard
  const dash = await apiJson(app, '/api/dashboard', { token: farmToken });
  assert.equal(dash.status, 200);
  assert.ok(dash.data.resumen.total_medicamentos >= 8);

  const csvRes = await apiJson(app, '/api/reportes/exportar?tipo=stock', { token: farmToken });
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.data.includes('Amoxicilina'));

  // 14. Verificar que Reportes exige reporte.ver (Enfermeria recibe 403 si lo llama directo, y no lo ve en su menu)
  const enfRep = await apiJson(app, '/api/reportes', { token: enfToken });
  assert.equal(enfRep.status, 403);

  // 15. HU-11: Buscar receta por nombre o CI del paciente
  const recPac = await apiJson(app, '/api/recetas?q=Condori', { token: farmToken });
  assert.equal(recPac.status, 200);
  assert.equal(recPac.data.items.length, 1);
  assert.match(recPac.data.items[0].paciente_nombre, /Condori/);

  // 16. HU-15: Reporte de perdidas por vencimiento y exportacion CSV
  const repData = await apiJson(app, '/api/reportes', { token: farmToken });
  assert.equal(repData.status, 200);
  assert.ok(Array.isArray(repData.data.perdidasVencimiento));
  assert.ok(repData.data.perdidasVencimiento.some((p) => p.numero_lote === 'AMX-VENC-01'));
  const csvPerdidas = await apiJson(app, '/api/reportes/exportar?tipo=perdidas', { token: farmToken });
  assert.equal(csvPerdidas.status, 200);
  assert.ok(csvPerdidas.data.includes('AMX-VENC-01'));

  // 17. HU-20: Asignar/cambiar rol a un usuario existente
  const enfermeriaRole = usersRes.data.roles.find((r) => r.nombre === 'Enfermeria');
  const changeRole = await apiJson(app, `/api/admin/usuarios/${interno.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { rol_id: enfermeriaRole.id },
  });
  assert.equal(changeRole.status, 200);
  assert.equal(changeRole.data.item.rol_id, enfermeriaRole.id);

  // 18. Compatibilidad Vercel: default export es funcion y maneja req.body pre-parseado
  const serverModule = require('../src/server');
  assert.equal(typeof serverModule, 'function');
  const { resolveRequestUrl } = serverModule;
  const resolved = resolveRequestUrl({
    url: '/api/index?__path=/api/recetas&q=Apaza',
    headers: { host: 'hospitalcoroico.vercel.app' },
  });
  assert.equal(resolved.pathname, '/api/recetas');
  assert.equal(resolved.searchParams.get('q'), 'Apaza');
  assert.equal(resolved.searchParams.has('__path'), false);

  const preParsedReq = {
    method: 'POST',
    url: '/api/index?__path=/api/auth/login',
    headers: { host: 'hospitalcoroico.vercel.app', 'content-type': 'application/json' },
    body: { username: 'FARMACIA', password: 'Farmacia2026*' },
    socket: { remoteAddress: '127.0.0.1' },
  };
  let preParsedStatus = 0;
  let preParsedBody = '';
  await app.apiHandler(
    preParsedReq,
    {
      writeHead(code) { preParsedStatus = code; },
      end(chunk) { preParsedBody = String(chunk || ''); },
    },
    resolveRequestUrl(preParsedReq)
  );
  assert.equal(preParsedStatus, 200);
  assert.ok(JSON.parse(preParsedBody).token);

  // 19. Exportacion de reportes en Excel (.xlsx) y PDF (.pdf) con logotipo institucional
  const xlsxStock = await apiJson(app, '/api/reportes/exportar?tipo=stock&formato=xlsx', { token: farmToken });
  assert.equal(xlsxStock.status, 200);
  assert.equal(
    xlsxStock.headers['Content-Type'],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  assert.equal(xlsxStock.rawBuffer.subarray(0, 4).toString('hex'), '504b0304'); // Firma ZIP PK\x03\x04
  assert.ok(xlsxStock.rawBuffer.includes('xl/media/logo.png'));
  assert.ok(xlsxStock.rawBuffer.includes('xl/drawings/drawing1.xml'));
  assert.ok(xlsxStock.rawBuffer.includes('xl/styles.xml'));
  assert.ok(xlsxStock.rawBuffer.includes('xl/worksheets/sheet1.xml'));

  const xlsxCompleto = await apiJson(app, '/api/reportes/exportar?tipo=completo&formato=xlsx', { token: farmToken });
  assert.equal(xlsxCompleto.status, 200);
  assert.equal(xlsxCompleto.rawBuffer.subarray(0, 4).toString('hex'), '504b0304');
  for (let s = 1; s <= 5; s += 1) {
    assert.ok(xlsxCompleto.rawBuffer.includes(`xl/worksheets/sheet${s}.xml`));
    assert.ok(xlsxCompleto.rawBuffer.includes(`xl/drawings/drawing${s}.xml`));
  }
  assert.ok(xlsxCompleto.rawBuffer.includes('xl/media/logo.png'));

  for (const pdfTipo of ['stock', 'perdidas']) {
    const pdfRes = await apiJson(app, `/api/reportes/exportar?tipo=${pdfTipo}&formato=pdf`, { token: farmToken });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers['Content-Type'], 'application/pdf');
    const pdfAscii = pdfRes.rawBuffer.toString('latin1');
    assert.ok(pdfAscii.startsWith('%PDF-1.4'));
    assert.ok(pdfAscii.trimEnd().endsWith('%%EOF'));
    assert.ok(pdfAscii.includes('/ImLogo'));
    assert.ok(pdfAscii.includes('/WinAnsiEncoding'));
    assert.ok(pdfAscii.includes('HOSPITAL GENERAL DE LOS YUNGAS'));
  }
});
