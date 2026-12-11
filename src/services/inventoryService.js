class AppError extends Error {
  constructor(message, status = 400, code = 'VALIDATION_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function addDaysSqlDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function todayLocalDate() {
  return addDaysSqlDate(0);
}

class InventoryService {
  constructor(db) {
    this.db = db;
    this.writeBitacora = this.writeBitacora.bind(this);
  }

  withTransaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if already rolled back
      }
      throw err;
    }
  }

  writeBitacora(usuarioId, accion, entidad, entidadId, datosAnteriores = null, datosNuevos = null, ip = '127.0.0.1') {
    this.db
      .prepare(`
        INSERT INTO bitacora (usuario_id, accion, entidad, entidad_id, datos_anteriores, datos_nuevos, ip)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        usuarioId ?? null,
        accion,
        entidad ?? null,
        entidadId ?? null,
        datosAnteriores ? JSON.stringify(datosAnteriores) : null,
        datosNuevos ? JSON.stringify(datosNuevos) : null,
        ip
      );
  }

  getConfigMap() {
    const rows = this.db.prepare('SELECT clave, valor, descripcion FROM configuracion ORDER BY clave').all();
    const map = {};
    for (const r of rows) map[r.clave] = r.valor;
    return { rows, map };
  }

  /**
   * Job de mantenimiento diario/en vivo:
   * - Actualiza estado de los lotes (agotado, vencido, proximo_a_vencer, vigente)
   * - Genera alertas de vencimiento (30, 15, 7 dias) y stock critico sin duplicar (RN-09)
   */
  syncLotStatesAndAlerts() {
    return this.withTransaction(() => {
      const { map } = this.getConfigMap();
      const u1 = Number.parseInt(map.umbral_vencimiento_1 ?? '30', 10) || 30;
      const u2 = Number.parseInt(map.umbral_vencimiento_2 ?? '15', 10) || 15;
      const u3 = Number.parseInt(map.umbral_vencimiento_3 ?? '7', 10) || 7;
      const today = todayLocalDate();

      // 1. Marcar agotados
      this.db
        .prepare("UPDATE lotes SET estado = 'agotado' WHERE cantidad_actual = 0 AND estado <> 'baja' AND estado <> 'agotado'")
        .run();

      // 2. Marcar vencidos (fecha < hoy y con saldo)
      this.db
        .prepare("UPDATE lotes SET estado = 'vencido' WHERE cantidad_actual > 0 AND fecha_vencimiento < ? AND estado NOT IN ('baja', 'vencido')")
        .run(today);

      // 3. Marcar proximo_a_vencer (fecha >= hoy y dias <= u1)
      const limitDate = addDaysSqlDate(u1);
      this.db
        .prepare(`
          UPDATE lotes
          SET estado = 'proximo_a_vencer'
          WHERE cantidad_actual > 0
            AND fecha_vencimiento >= ?
            AND fecha_vencimiento <= ?
            AND estado NOT IN ('baja', 'agotado', 'vencido')
        `)
        .run(today, limitDate);

      // 4. Marcar vigente (fecha > limitDate)
      this.db
        .prepare(`
          UPDATE lotes
          SET estado = 'vigente'
          WHERE cantidad_actual > 0
            AND fecha_vencimiento > ?
            AND estado NOT IN ('baja', 'agotado', 'vigente')
        `)
        .run(limitDate);

      // 5. Generar alertas de vencimiento (RN-09: INSERT OR IGNORE respeta uq_alerta_activa)
      const lotesProximos = this.db
        .prepare(`
          SELECT l.id AS lote_id, l.medicamento_id, l.numero_lote, l.fecha_vencimiento, l.cantidad_actual,
                 m.nombre AS medicamento_nombre, m.concentracion,
                 CAST(julianday(l.fecha_vencimiento) - julianday(?) AS INTEGER) AS dias
          FROM lotes l
          JOIN medicamentos m ON m.id = l.medicamento_id
          WHERE l.cantidad_actual > 0
            AND l.estado IN ('vigente', 'proximo_a_vencer')
            AND l.fecha_vencimiento >= ?
            AND CAST(julianday(l.fecha_vencimiento) - julianday(?) AS INTEGER) <= ?
        `)
        .all(today, today, today, u1);

      const insertAlerta = this.db.prepare(`
        INSERT OR IGNORE INTO alertas (tipo, medicamento_id, lote_id, mensaje)
        VALUES (?, ?, ?, ?)
      `);

      let nuevasAlertas = 0;
      for (const l of lotesProximos) {
        let tipo = 'vencimiento_30';
        if (l.dias <= u3) tipo = 'vencimiento_7';
        else if (l.dias <= u2) tipo = 'vencimiento_15';

        const msg = `${l.medicamento_nombre} ${l.concentracion} (Lote ${l.numero_lote}) vence en ${l.dias} dia(s) [${l.fecha_vencimiento}] - Saldo: ${l.cantidad_actual}`;
        const res = insertAlerta.run(tipo, l.medicamento_id, l.lote_id, msg);
        if (res.changes > 0) nuevasAlertas += 1;
      }

      // 6. Generar alertas de stock critico (RF-09)
      const criticos = this.db
        .prepare(`
          SELECT medicamento_id, nombre, concentracion, stock_disponible, stock_minimo
          FROM v_stock_medicamento
          WHERE stock_critico = 1
        `)
        .all();

      for (const c of criticos) {
        const msg = `Stock critico: ${c.nombre} ${c.concentracion} (disponible: ${c.stock_disponible}, minimo: ${c.stock_minimo})`;
        const res = insertAlerta.run('stock_critico', c.medicamento_id, null, msg);
        if (res.changes > 0) nuevasAlertas += 1;
      }

      return { nuevasAlertas };
    });
  }

  getDashboard() {
    this.syncLotStatesAndAlerts();

    const resumen = this.db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM medicamentos WHERE activo = 1) AS total_medicamentos,
          (SELECT COALESCE(SUM(stock_disponible), 0) FROM v_stock_medicamento) AS unidades_disponibles,
          (SELECT COUNT(*) FROM v_stock_medicamento WHERE stock_critico = 1) AS medicamentos_criticos,
          (SELECT COUNT(*) FROM alertas WHERE atendida = 0) AS alertas_pendientes,
          (SELECT COUNT(*) FROM recetas WHERE estado IN ('registrada', 'validada')) AS recetas_pendientes,
          (SELECT COUNT(*) FROM lotes WHERE estado = 'vencido' AND cantidad_actual > 0) AS lotes_vencidos_con_saldo,
          (SELECT COUNT(*) FROM notas_ajuste WHERE estado = 'pendiente') AS ajustes_pendientes
      `)
      .get();

    const vencimientos = this.db
      .prepare('SELECT * FROM v_vencimientos ORDER BY dias_para_vencer ASC, cantidad_actual DESC LIMIT 10')
      .all();

    const stockCritico = this.db
      .prepare('SELECT * FROM v_stock_medicamento WHERE stock_critico = 1 ORDER BY stock_disponible ASC LIMIT 10')
      .all();

    const topConsumo = this.db
      .prepare('SELECT * FROM v_consumo_medicamento ORDER BY total_dispensado DESC LIMIT 8')
      .all();

    const alertasRecientes = this.db
      .prepare(`
        SELECT a.*, m.nombre AS medicamento_nombre, l.numero_lote
        FROM alertas a
        JOIN medicamentos m ON m.id = a.medicamento_id
        LEFT JOIN lotes l ON l.id = a.lote_id
        WHERE a.atendida = 0
        ORDER BY CASE a.tipo
          WHEN 'vencimiento_7' THEN 1
          WHEN 'stock_critico' THEN 2
          WHEN 'vencimiento_15' THEN 3
          ELSE 4
        END, a.generada_en DESC
        LIMIT 8
      `)
      .all();

    return {
      resumen,
      vencimientos,
      stockCritico,
      topConsumo,
      alertasRecientes,
    };
  }

  listCatalogos() {
    const formas = this.db.prepare('SELECT * FROM formas_farmaceuticas ORDER BY nombre').all();
    const proveedores = this.db.prepare('SELECT * FROM proveedores WHERE activo = 1 ORDER BY nombre').all();
    const servicios = this.db.prepare('SELECT * FROM servicios ORDER BY nombre').all();
    const pacientes = this.db.prepare('SELECT * FROM pacientes ORDER BY nombre').all();
    const profesionales = this.db.prepare('SELECT * FROM profesionales WHERE activo = 1 ORDER BY nombre').all();
    const roles = this.db.prepare('SELECT * FROM roles ORDER BY id').all();
    return { formas, proveedores, servicios, pacientes, profesionales, roles };
  }

  listMedicamentos(search = '') {
    const term = `%${String(search || '').trim()}%`;
    return this.db
      .prepare(`
        SELECT m.*, ff.nombre AS forma_farmaceutica,
               COALESCE(v.stock_disponible, 0) AS stock_disponible,
               COALESCE(v.stock_critico, 0) AS stock_critico
        FROM medicamentos m
        JOIN formas_farmaceuticas ff ON ff.id = m.forma_farmaceutica_id
        LEFT JOIN v_stock_medicamento v ON v.medicamento_id = m.id
        WHERE (m.nombre LIKE ? OR m.principio_activo LIKE ? OR m.codigo LIKE ?)
        ORDER BY m.activo DESC, m.nombre ASC
      `)
      .all(term, term, term);
  }

  createMedicamento(data, usuarioId, ip) {
    const codigo = String(data.codigo || '').trim().toUpperCase();
    const nombre = String(data.nombre || '').trim();
    const principioActivo = String(data.principio_activo || '').trim();
    const concentracion = String(data.concentracion || '').trim();
    const formaId = Number.parseInt(data.forma_farmaceutica_id, 10);

    if (!codigo || !nombre || !principioActivo || !concentracion || !formaId) {
      throw new AppError('Codigo, nombre, principio activo, concentracion y forma farmaceutica son obligatorios.');
    }

    const stockMinimo =
      data.stock_minimo === '' || data.stock_minimo === null || data.stock_minimo === undefined
        ? null
        : Number.parseInt(data.stock_minimo, 10);

    if (stockMinimo !== null && (Number.isNaN(stockMinimo) || stockMinimo < 0)) {
      throw new AppError('El stock minimo debe ser un numero entero mayor o igual a cero.');
    }

    return this.withTransaction(() => {
      try {
        const res = this.db
          .prepare(`
            INSERT INTO medicamentos
              (codigo, nombre, principio_activo, concentracion, forma_farmaceutica_id,
               presentacion, laboratorio, es_control_especial, stock_minimo)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            codigo,
            nombre,
            principioActivo,
            concentracion,
            formaId,
            data.presentacion ? String(data.presentacion).trim() : null,
            data.laboratorio ? String(data.laboratorio).trim() : null,
            data.es_control_especial ? 1 : 0,
            stockMinimo
          );

        const created = this.db.prepare('SELECT * FROM medicamentos WHERE id = ?').get(res.lastInsertRowid);
        this.writeBitacora(usuarioId, 'crear', 'medicamentos', created.id, null, created, ip);
        return created;
      } catch (err) {
        if (String(err.message).includes('UNIQUE constraint failed')) {
          if (String(err.message).includes('medicamentos.codigo')) {
            throw new AppError(`Ya existe un medicamento con el codigo ${codigo} (RN-01).`, 409, 'DUPLICATE_CODE');
          }
          throw new AppError(
            'Ya existe un medicamento con el mismo nombre, concentracion y forma farmaceutica (RN-11).',
            409,
            'DUPLICATE_IDENTITY'
          );
        }
        throw err;
      }
    });
  }

  updateMedicamento(id, data, usuarioId, ip) {
    const medId = Number.parseInt(id, 10);
    const current = this.db.prepare('SELECT * FROM medicamentos WHERE id = ?').get(medId);
    if (!current) throw new AppError('Medicamento no encontrado.', 404);

    const stockMinimo =
      data.stock_minimo === '' || data.stock_minimo === null || data.stock_minimo === undefined
        ? null
        : Number.parseInt(data.stock_minimo, 10);

    return this.withTransaction(() => {
      try {
        this.db
          .prepare(`
            UPDATE medicamentos
            SET nombre = ?, principio_activo = ?, concentracion = ?, forma_farmaceutica_id = ?,
                presentacion = ?, laboratorio = ?, es_control_especial = ?, stock_minimo = ?,
                activo = ?, actualizado_en = datetime('now', 'localtime')
            WHERE id = ?
          `)
          .run(
            String(data.nombre ?? current.nombre).trim(),
            String(data.principio_activo ?? current.principio_activo).trim(),
            String(data.concentracion ?? current.concentracion).trim(),
            Number.parseInt(data.forma_farmaceutica_id ?? current.forma_farmaceutica_id, 10),
            data.presentacion !== undefined ? (data.presentacion ? String(data.presentacion).trim() : null) : current.presentacion,
            data.laboratorio !== undefined ? (data.laboratorio ? String(data.laboratorio).trim() : null) : current.laboratorio,
            data.es_control_especial !== undefined ? (data.es_control_especial ? 1 : 0) : current.es_control_especial,
            stockMinimo,
            data.activo !== undefined ? (data.activo ? 1 : 0) : current.activo,
            medId
          );

        const updated = this.db.prepare('SELECT * FROM medicamentos WHERE id = ?').get(medId);
        this.writeBitacora(usuarioId, 'editar', 'medicamentos', medId, current, updated, ip);
        return updated;
      } catch (err) {
        if (String(err.message).includes('UNIQUE constraint failed')) {
          throw new AppError(
            'Ya existe otro medicamento con el mismo nombre, concentracion y forma farmaceutica (RN-11).',
            409,
            'DUPLICATE_IDENTITY'
          );
        }
        throw err;
      }
    });
  }

  listLotes(filters = {}) {
    this.syncLotStatesAndAlerts();
    const clauses = [];
    const params = [];

    if (filters.medicamento_id) {
      clauses.push('l.medicamento_id = ?');
      params.push(Number.parseInt(filters.medicamento_id, 10));
    }
    if (filters.estado) {
      clauses.push('l.estado = ?');
      params.push(filters.estado);
    }
    if (filters.q) {
      clauses.push('(m.nombre LIKE ? OR l.numero_lote LIKE ? OR m.codigo LIKE ?)');
      const term = `%${filters.q.trim()}%`;
      params.push(term, term, term);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db
      .prepare(`
        SELECT l.*, m.codigo AS medicamento_codigo, m.nombre AS medicamento_nombre,
               m.concentracion, ff.nombre AS forma_farmaceutica,
               p.nombre AS proveedor_nombre, u.nombre_completo AS registrado_por_nombre,
               CAST(julianday(l.fecha_vencimiento) - julianday(date('now', 'localtime')) AS INTEGER) AS dias_para_vencer
        FROM lotes l
        JOIN medicamentos m ON m.id = l.medicamento_id
        JOIN formas_farmaceuticas ff ON ff.id = m.forma_farmaceutica_id
        LEFT JOIN proveedores p ON p.id = l.proveedor_id
        JOIN usuarios u ON u.id = l.registrado_por
        ${where}
        ORDER BY l.fecha_vencimiento ASC, l.id ASC
      `)
      .all(...params);
  }

  createLote(data, usuarioId, ip) {
    const medicamentoId = Number.parseInt(data.medicamento_id, 10);
    const proveedorId = data.proveedor_id ? Number.parseInt(data.proveedor_id, 10) : null;
    const numeroLote = String(data.numero_lote || '').trim().toUpperCase();
    const fechaVencimiento = String(data.fecha_vencimiento || '').trim();
    const cantidadInicial = Number.parseInt(data.cantidad_inicial, 10);
    const servicioId = Number.parseInt(data.servicio_id || '1', 10); // 1 = Farmacia

    if (!medicamentoId || !numeroLote || !fechaVencimiento || !Number.isFinite(cantidadInicial) || cantidadInicial <= 0) {
      throw new AppError('Medicamento, numero de lote, fecha de vencimiento y cantidad (>0) son obligatorios (RN-02).');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaVencimiento)) {
      throw new AppError('Formato de fecha de vencimiento invalido (use YYYY-MM-DD).');
    }
    if (fechaVencimiento < todayLocalDate()) {
      throw new AppError('No se puede ingresar un lote ya vencido como stock disponible (RN-08).');
    }

    const med = this.db.prepare('SELECT id, nombre, activo FROM medicamentos WHERE id = ?').get(medicamentoId);
    if (!med || med.activo !== 1) {
      throw new AppError('Medicamento no valido o inactivo.', 404);
    }

    const result = this.withTransaction(() => {
      try {
        const resLote = this.db
          .prepare(`
            INSERT INTO lotes (medicamento_id, proveedor_id, numero_lote, fecha_vencimiento,
                               cantidad_inicial, cantidad_actual, estado, registrado_por)
            VALUES (?, ?, ?, ?, ?, ?, 'vigente', ?)
          `)
          .run(medicamentoId, proveedorId, numeroLote, fechaVencimiento, cantidadInicial, cantidadInicial, usuarioId);

        const loteId = Number(resLote.lastInsertRowid);

        this.db
          .prepare(`
            INSERT INTO movimientos_stock
              (lote_id, medicamento_id, tipo, servicio_id, cantidad, signo, saldo_lote, usuario_id, observacion)
            VALUES (?, ?, 'ingreso', ?, ?, 1, ?, ?, ?)
          `)
          .run(
            loteId,
            medicamentoId,
            servicioId,
            cantidadInicial,
            cantidadInicial,
            usuarioId,
            data.observacion ? String(data.observacion).trim() : `Ingreso inicial de lote ${numeroLote}`
          );

        const created = this.db.prepare('SELECT * FROM lotes WHERE id = ?').get(loteId);
        this.writeBitacora(usuarioId, 'ingresar_lote', 'lotes', loteId, null, created, ip);
        return created;
      } catch (err) {
        if (String(err.message).includes('UNIQUE constraint failed')) {
          throw new AppError(`El lote ${numeroLote} ya existe para este medicamento.`, 409);
        }
        throw err;
      }
    });

    this.syncLotStatesAndAlerts();
    return this.db.prepare('SELECT * FROM lotes WHERE id = ?').get(result.id);
  }

  getFefoLotsForMedicamento(medicamentoId, includeExpiredForDemo = false) {
    this.syncLotStatesAndAlerts();
    const medId = Number.parseInt(medicamentoId, 10);
    const fefo = this.db
      .prepare(`
        SELECT vf.*, l.estado
        FROM v_lotes_fefo vf
        JOIN lotes l ON l.id = vf.lote_id
        WHERE vf.medicamento_id = ?
        ORDER BY vf.orden_fefo ASC
      `)
      .all(medId);

    if (!includeExpiredForDemo) return fefo;

    const blocked = this.db
      .prepare(`
        SELECT l.id AS lote_id, l.medicamento_id, l.numero_lote, l.fecha_vencimiento,
               l.cantidad_actual, l.estado,
               CAST(julianday(l.fecha_vencimiento) - julianday(date('now', 'localtime')) AS INTEGER) AS dias_para_vencer,
               NULL AS orden_fefo
        FROM lotes l
        WHERE l.medicamento_id = ?
          AND l.cantidad_actual > 0
          AND (l.fecha_vencimiento < date('now', 'localtime') OR l.estado IN ('vencido', 'baja'))
        ORDER BY l.fecha_vencimiento ASC
      `)
      .all(medId);

    return { disponibles: fefo, bloqueados: blocked };
  }

  listRecetas(filters = {}) {
    const normalized = typeof filters === 'string' ? { estado: filters } : filters || {};
    const clauses = [];
    const params = [];

    if (normalized.estado) {
      clauses.push('r.estado = ?');
      params.push(normalized.estado);
    }
    if (normalized.q && String(normalized.q).trim()) {
      const term = `%${String(normalized.q).trim()}%`;
      clauses.push('(p.nombre LIKE ? OR p.ci LIKE ? OR CAST(r.id AS TEXT) LIKE ?)');
      params.push(term, term, term);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const recetas = this.db
      .prepare(`
        SELECT r.*, p.ci AS paciente_ci, p.nombre AS paciente_nombre,
               pr.nombre AS profesional_nombre, pr.especialidad,
               s.nombre AS servicio_nombre, u.nombre_completo AS registrada_por_nombre
        FROM recetas r
        JOIN pacientes p ON p.id = r.paciente_id
        JOIN profesionales pr ON pr.id = r.profesional_id
        JOIN servicios s ON s.id = r.servicio_id
        JOIN usuarios u ON u.id = r.registrada_por
        ${where}
        ORDER BY CASE r.estado WHEN 'validada' THEN 1 WHEN 'registrada' THEN 2 WHEN 'atendida' THEN 3 ELSE 4 END,
                 r.fecha_receta DESC
      `)
      .all(...params);

    const getDetalles = this.db.prepare(`
      SELECT rd.*, m.codigo AS medicamento_codigo, m.nombre AS medicamento_nombre,
             m.concentracion, ff.nombre AS forma_farmaceutica,
             COALESCE(v.stock_disponible, 0) AS stock_disponible
      FROM receta_detalles rd
      JOIN medicamentos m ON m.id = rd.medicamento_id
      JOIN formas_farmaceuticas ff ON ff.id = m.forma_farmaceutica_id
      LEFT JOIN v_stock_medicamento v ON v.medicamento_id = m.id
      WHERE rd.receta_id = ?
    `);

    for (const r of recetas) {
      r.detalles = getDetalles.all(r.id);
    }
    return recetas;
  }

  createReceta(data, usuarioId, ip) {
    const servicioId = Number.parseInt(data.servicio_id, 10);
    const profesionalId = Number.parseInt(data.profesional_id, 10);
    const items = Array.isArray(data.detalles) ? data.detalles : [];

    if (!servicioId || !profesionalId || items.length === 0) {
      throw new AppError('Servicio, profesional prescriptor y al menos un medicamento son obligatorios.');
    }

    return this.withTransaction(() => {
      let pacienteId = data.paciente_id ? Number.parseInt(data.paciente_id, 10) : null;
      if (!pacienteId) {
        const ci = String(data.paciente_ci || '').trim();
        const nombre = String(data.paciente_nombre || '').trim();
        if (!ci || !nombre) {
          throw new AppError('Seleccione un paciente existente o ingrese CI y nombre del paciente.');
        }
        const existingPac = this.db.prepare('SELECT id FROM pacientes WHERE ci = ?').get(ci);
        if (existingPac) {
          pacienteId = existingPac.id;
        } else {
          const pacRes = this.db.prepare('INSERT INTO pacientes (ci, nombre) VALUES (?, ?)').run(ci, nombre);
          pacienteId = Number(pacRes.lastInsertRowid);
        }
      }

      const estadoInicial = data.validar_inmediato ? 'validada' : 'registrada';
      const recRes = this.db
        .prepare(`
          INSERT INTO recetas (paciente_id, profesional_id, servicio_id, registrada_por, estado)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(pacienteId, profesionalId, servicioId, usuarioId, estadoInicial);
      const recetaId = Number(recRes.lastInsertRowid);

      const insDet = this.db.prepare(`
        INSERT INTO receta_detalles (receta_id, medicamento_id, dosis, cantidad_prescrita)
        VALUES (?, ?, ?, ?)
      `);

      for (const item of items) {
        const medId = Number.parseInt(item.medicamento_id, 10);
        const cant = Number.parseInt(item.cantidad_prescrita, 10);
        const dosis = String(item.dosis || '').trim();
        if (!medId || !dosis || !Number.isFinite(cant) || cant <= 0) {
          throw new AppError('Cada detalle de receta requiere medicamento, dosis y cantidad > 0.');
        }
        insDet.run(recetaId, medId, dosis, cant);
      }

      const created = this.db.prepare('SELECT * FROM recetas WHERE id = ?').get(recetaId);
      this.writeBitacora(usuarioId, 'crear_receta', 'recetas', recetaId, null, { ...created, items }, ip);
      return created;
    });
  }

  updateRecetaEstado(recetaId, nuevoEstado, motivoCancelacion, usuarioId, ip) {
    const id = Number.parseInt(recetaId, 10);
    const receta = this.db.prepare('SELECT * FROM recetas WHERE id = ?').get(id);
    if (!receta) throw new AppError('Receta no encontrada.', 404);

    if (receta.estado === 'atendida' || receta.estado === 'cancelada') {
      throw new AppError(`La receta ya se encuentra en estado '${receta.estado}' y no puede cambiar.`);
    }

    if (nuevoEstado === 'cancelada' && (!motivoCancelacion || !String(motivoCancelacion).trim())) {
      throw new AppError('Cancelar una receta requiere justificacion obligatoria (RN-03).');
    }

    if (!['validada', 'cancelada'].includes(nuevoEstado)) {
      throw new AppError('Transicion de estado no permitida.');
    }

    return this.withTransaction(() => {
      this.db
        .prepare(`
          UPDATE recetas
          SET estado = ?, motivo_cancelacion = ?, actualizado_en = datetime('now', 'localtime')
          WHERE id = ?
        `)
        .run(nuevoEstado, nuevoEstado === 'cancelada' ? String(motivoCancelacion).trim() : null, id);

      const updated = this.db.prepare('SELECT * FROM recetas WHERE id = ?').get(id);
      this.writeBitacora(usuarioId, `receta_${nuevoEstado}`, 'recetas', id, receta, updated, ip);
      return updated;
    });
  }

  getDispensacionPreview(recetaId) {
    this.syncLotStatesAndAlerts();
    const id = Number.parseInt(recetaId, 10);
    const receta = this.db
      .prepare(`
        SELECT r.*, p.ci AS paciente_ci, p.nombre AS paciente_nombre,
               pr.nombre AS profesional_nombre, s.nombre AS servicio_nombre
        FROM recetas r
        JOIN pacientes p ON p.id = r.paciente_id
        JOIN profesionales pr ON pr.id = r.profesional_id
        JOIN servicios s ON s.id = r.servicio_id
        WHERE r.id = ?
      `)
      .get(id);
    if (!receta) throw new AppError('Receta no encontrada.', 404);

    const detalles = this.db
      .prepare(`
        SELECT rd.*, m.codigo, m.nombre, m.concentracion, m.es_control_especial
        FROM receta_detalles rd
        JOIN medicamentos m ON m.id = rd.medicamento_id
        WHERE rd.receta_id = ?
      `)
      .all(id);

    for (const det of detalles) {
      const lots = this.getFefoLotsForMedicamento(det.medicamento_id, true);
      det.lotes_disponibles = lots.disponibles;
      det.lotes_bloqueados = lots.bloqueados;
      det.lote_sugerido = lots.disponibles[0] ?? null;
    }

    return { receta, detalles };
  }

  /**
   * Dispensacion atomica cumpliendo RN-03, RN-05, RN-06, RN-08 y RN-02
   */
  dispensarReceta(recetaId, payload, usuarioId, ip) {
    this.syncLotStatesAndAlerts();
    const id = Number.parseInt(recetaId, 10);
    const items = Array.isArray(payload?.items) ? payload.items : [];
    if (!id || items.length === 0) {
      throw new AppError('Debe indicar una receta valida y los lotes a dispensar (RN-03).');
    }

    const result = this.withTransaction(() => {
      const receta = this.db.prepare('SELECT * FROM recetas WHERE id = ?').get(id);
      if (!receta) throw new AppError('Receta no encontrada (RN-03).', 404);
      if (!['registrada', 'validada'].includes(receta.estado)) {
        throw new AppError(`No se puede dispensar una receta en estado '${receta.estado}' (RN-03).`, 409);
      }

      const detallesReceta = this.db
        .prepare('SELECT * FROM receta_detalles WHERE receta_id = ?')
        .all(id);
      const detalleMap = new Map(detallesReceta.map((d) => [d.id, d]));

      const dispRes = this.db
        .prepare('INSERT INTO dispensaciones (receta_id, dispensada_por, observacion) VALUES (?, ?, ?)')
        .run(id, usuarioId, payload.observacion ? String(payload.observacion).trim() : null);
      const dispensacionId = Number(dispRes.lastInsertRowid);

      const today = todayLocalDate();
      const dispensados = [];

      for (const item of items) {
        const rdId = Number.parseInt(item.receta_detalle_id, 10);
        const loteId = Number.parseInt(item.lote_id, 10);
        const cantidad = Number.parseInt(item.cantidad, 10);
        const rd = detalleMap.get(rdId);
        if (!rd) {
          throw new AppError(`Detalle de receta ${rdId} no pertenece a esta receta.`);
        }
        if (!loteId || !Number.isFinite(cantidad) || cantidad <= 0) {
          throw new AppError('Lote y cantidad (>0) son obligatorios para dispensar.');
        }

        const lote = this.db.prepare('SELECT * FROM lotes WHERE id = ?').get(loteId);
        if (!lote || lote.medicamento_id !== rd.medicamento_id) {
          throw new AppError('El lote seleccionado no corresponde al medicamento prescrito.');
        }

        // RN-08: Bloquear lote vencido o de baja
        if (lote.fecha_vencimiento < today || ['vencido', 'baja'].includes(lote.estado)) {
          throw new AppError(
            `Lote ${lote.numero_lote} vencido o dado de baja (${lote.fecha_vencimiento}): no puede dispensarse (RN-08).`,
            422,
            'EXPIRED_LOT_BLOCKED'
          );
        }

        // RN-05: Sin saldos negativos
        if (lote.cantidad_actual < cantidad) {
          throw new AppError(
            `Stock insuficiente en lote ${lote.numero_lote} (disponible: ${lote.cantidad_actual}, solicitado: ${cantidad}) (RN-05).`,
            422,
            'INSUFFICIENT_STOCK'
          );
        }

        // Determinar lote sugerido FEFO (orden_fefo = 1)
        const sugerido = this.db
          .prepare('SELECT lote_id, numero_lote FROM v_lotes_fefo WHERE medicamento_id = ? AND orden_fefo = 1')
          .get(rd.medicamento_id);
        const loteSugeridoId = sugerido ? sugerido.lote_id : loteId;

        // RN-06: Justificacion obligatoria si se desvia del lote FEFO
        const justificacion = item.justificacion_desvio ? String(item.justificacion_desvio).trim() : null;
        if (loteId !== loteSugeridoId && !justificacion) {
          throw new AppError(
            `Se selecciono el lote ${lote.numero_lote} en lugar del lote sugerido FEFO (${sugerido?.numero_lote}). Debe ingresar una justificacion de desvio (RN-06).`,
            422,
            'FEFO_DEVIATION_JUSTIFICATION_REQUIRED'
          );
        }

        const nuevoSaldo = lote.cantidad_actual - cantidad;
        const nuevoEstado = nuevoSaldo === 0 ? 'agotado' : lote.estado;

        this.db
          .prepare('UPDATE lotes SET cantidad_actual = ?, estado = ? WHERE id = ?')
          .run(nuevoSaldo, nuevoEstado, loteId);

        const movRes = this.db
          .prepare(`
            INSERT INTO movimientos_stock
              (lote_id, medicamento_id, tipo, servicio_id, cantidad, signo, saldo_lote, usuario_id, observacion)
            VALUES (?, ?, 'dispensacion', ?, ?, -1, ?, ?, ?)
          `)
          .run(
            loteId,
            rd.medicamento_id,
            receta.servicio_id,
            cantidad,
            nuevoSaldo,
            usuarioId,
            `Dispensacion receta #${id}${justificacion ? ` | Desvio FEFO: ${justificacion}` : ''}`
          );
        const movimientoId = Number(movRes.lastInsertRowid);

        this.db
          .prepare(`
            INSERT INTO dispensacion_detalles
              (dispensacion_id, receta_detalle_id, lote_id, lote_sugerido_id, cantidad, movimiento_id, justificacion_desvio)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(dispensacionId, rdId, loteId, loteSugeridoId, cantidad, movimientoId, justificacion);

        dispensados.push({
          receta_detalle_id: rdId,
          lote_id: loteId,
          lote_sugerido_id: loteSugeridoId,
          cantidad,
          saldo_restante: nuevoSaldo,
          desvio_fefo: loteId !== loteSugeridoId,
        });
      }

      this.db
        .prepare("UPDATE recetas SET estado = 'atendida', actualizado_en = datetime('now', 'localtime') WHERE id = ?")
        .run(id);

      this.writeBitacora(
        usuarioId,
        'dispensar',
        'dispensaciones',
        dispensacionId,
        { receta_id: id, estado_anterior: receta.estado },
        { receta_id: id, dispensacion_id: dispensacionId, items: dispensados },
        ip
      );

      return { dispensacion_id: dispensacionId, receta_id: id, items: dispensados };
    });

    this.syncLotStatesAndAlerts();
    return result;
  }

  listKardex(filters = {}) {
    const clauses = [];
    const params = [];
    if (filters.medicamento_id) {
      clauses.push('ms.medicamento_id = ?');
      params.push(Number.parseInt(filters.medicamento_id, 10));
    }
    if (filters.tipo) {
      clauses.push('ms.tipo = ?');
      params.push(filters.tipo);
    }
    if (filters.lote_id) {
      clauses.push('ms.lote_id = ?');
      params.push(Number.parseInt(filters.lote_id, 10));
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db
      .prepare(`
        SELECT ms.*, m.codigo AS medicamento_codigo, m.nombre AS medicamento_nombre, m.concentracion,
               l.numero_lote, s.nombre AS servicio_nombre, u.nombre_completo AS usuario_nombre
        FROM movimientos_stock ms
        JOIN medicamentos m ON m.id = ms.medicamento_id
        JOIN lotes l ON l.id = ms.lote_id
        JOIN servicios s ON s.id = ms.servicio_id
        JOIN usuarios u ON u.id = ms.usuario_id
        ${where}
        ORDER BY ms.id DESC
        LIMIT 200
      `)
      .all(...params);
  }

  listNotasAjuste() {
    return this.db
      .prepare(`
        SELECT na.*, l.numero_lote, l.cantidad_actual, l.fecha_vencimiento, l.estado AS lote_estado,
               m.codigo AS medicamento_codigo, m.nombre AS medicamento_nombre, m.concentracion,
               ur.nombre_completo AS responsable_nombre,
               ua.nombre_completo AS aprobado_por_nombre
        FROM notas_ajuste na
        JOIN lotes l ON l.id = na.lote_id
        JOIN medicamentos m ON m.id = l.medicamento_id
        JOIN usuarios ur ON ur.id = na.responsable_id
        LEFT JOIN usuarios ua ON ua.id = na.aprobado_por
        ORDER BY CASE na.estado WHEN 'pendiente' THEN 1 ELSE 2 END, na.fecha_hora DESC
      `)
      .all();
  }

  createNotaAjuste(data, usuarioId, ip) {
    const loteId = Number.parseInt(data.lote_id, 10);
    const tipo = String(data.tipo || '').trim();
    const cantidad = Number.parseInt(data.cantidad, 10);
    const motivo = String(data.motivo || '').trim();

    if (!loteId || !['merma', 'perdida', 'vencimiento', 'correccion'].includes(tipo)) {
      throw new AppError('Lote y tipo de ajuste valido son obligatorios.');
    }
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      throw new AppError('La cantidad del ajuste debe ser mayor a cero.');
    }
    if (!motivo) {
      throw new AppError('El motivo del ajuste es obligatorio (RN-13).');
    }

    const lote = this.db.prepare('SELECT * FROM lotes WHERE id = ?').get(loteId);
    if (!lote) throw new AppError('Lote no encontrado.', 404);
    if (tipo !== 'correccion' && lote.cantidad_actual < cantidad) {
      throw new AppError(`La cantidad a ajustar (${cantidad}) supera el saldo actual del lote (${lote.cantidad_actual}) (RN-05).`);
    }

    return this.withTransaction(() => {
      const res = this.db
        .prepare(`
          INSERT INTO notas_ajuste (lote_id, tipo, cantidad, motivo, responsable_id, estado)
          VALUES (?, ?, ?, ?, ?, 'pendiente')
        `)
        .run(loteId, tipo, cantidad, motivo, usuarioId);
      const created = this.db.prepare('SELECT * FROM notas_ajuste WHERE id = ?').get(res.lastInsertRowid);
      this.writeBitacora(usuarioId, 'solicitar_ajuste', 'notas_ajuste', created.id, null, created, ip);
      return created;
    });
  }

  resolverNotaAjuste(notaId, decision, signoCorreccion, usuarioId, ip) {
    const id = Number.parseInt(notaId, 10);
    if (!['aprobada', 'rechazada'].includes(decision)) {
      throw new AppError('Decision invalida (use aprobada o rechazada).');
    }

    const result = this.withTransaction(() => {
      const nota = this.db.prepare('SELECT * FROM notas_ajuste WHERE id = ?').get(id);
      if (!nota) throw new AppError('Nota de ajuste no encontrada.', 404);
      if (nota.estado !== 'pendiente') {
        throw new AppError(`La nota de ajuste ya fue ${nota.estado}.`, 409);
      }

      if (decision === 'rechazada') {
        this.db
          .prepare("UPDATE notas_ajuste SET estado = 'rechazada', aprobado_por = ? WHERE id = ?")
          .run(usuarioId, id);
        const updated = this.db.prepare('SELECT * FROM notas_ajuste WHERE id = ?').get(id);
        this.writeBitacora(usuarioId, 'rechazar_ajuste', 'notas_ajuste', id, nota, updated, ip);
        return updated;
      }

      const lote = this.db.prepare('SELECT * FROM lotes WHERE id = ?').get(nota.lote_id);
      const signo = nota.tipo === 'correccion' && Number(signoCorreccion) === 1 ? 1 : -1;
      const nuevoSaldo = lote.cantidad_actual + signo * nota.cantidad;

      if (nuevoSaldo < 0) {
        throw new AppError(`No se puede aplicar ajuste: saldo resultante negativo (${nuevoSaldo}) (RN-05).`, 422);
      }
      if (nuevoSaldo > lote.cantidad_inicial) {
        throw new AppError(`El ajuste supera la cantidad inicial del lote (${lote.cantidad_inicial}).`, 422);
      }

      let tipoMov = 'ajuste_merma';
      let nuevoEstadoLote = lote.estado;
      if (nota.tipo === 'vencimiento') {
        tipoMov = 'baja_vencimiento';
        nuevoEstadoLote = nuevoSaldo === 0 ? 'baja' : lote.estado;
      } else if (nota.tipo === 'correccion') {
        tipoMov = 'correccion';
      }
      if (nuevoSaldo === 0 && nota.tipo !== 'vencimiento') {
        nuevoEstadoLote = 'agotado';
      }

      this.db
        .prepare('UPDATE lotes SET cantidad_actual = ?, estado = ? WHERE id = ?')
        .run(nuevoSaldo, nuevoEstadoLote, lote.id);

      const servicioFarmacia = this.db.prepare("SELECT id FROM servicios WHERE nombre = 'Farmacia'").get();
      const movRes = this.db
        .prepare(`
          INSERT INTO movimientos_stock
            (lote_id, medicamento_id, tipo, servicio_id, cantidad, signo, saldo_lote, usuario_id, observacion)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          lote.id,
          lote.medicamento_id,
          tipoMov,
          servicioFarmacia?.id ?? 1,
          nota.cantidad,
          signo,
          nuevoSaldo,
          usuarioId,
          `Nota ajuste #${id} (${nota.tipo}): ${nota.motivo}`
        );

      const movimientoId = Number(movRes.lastInsertRowid);
      this.db
        .prepare("UPDATE notas_ajuste SET estado = 'aprobada', aprobado_por = ?, movimiento_id = ? WHERE id = ?")
        .run(usuarioId, movimientoId, id);

      const updated = this.db.prepare('SELECT * FROM notas_ajuste WHERE id = ?').get(id);
      this.writeBitacora(usuarioId, 'aprobar_ajuste', 'notas_ajuste', id, nota, updated, ip);
      return updated;
    });

    this.syncLotStatesAndAlerts();
    return result;
  }

  listAlertas(includeAttended = false) {
    this.syncLotStatesAndAlerts();
    const where = includeAttended ? '' : 'WHERE a.atendida = 0';
    return this.db
      .prepare(`
        SELECT a.*, m.codigo AS medicamento_codigo, m.nombre AS medicamento_nombre, m.concentracion,
               l.numero_lote, l.fecha_vencimiento, l.cantidad_actual,
               u.nombre_completo AS atendida_por_nombre
        FROM alertas a
        JOIN medicamentos m ON m.id = a.medicamento_id
        LEFT JOIN lotes l ON l.id = a.lote_id
        LEFT JOIN usuarios u ON u.id = a.atendida_por
        ${where}
        ORDER BY a.atendida ASC, a.generada_en DESC
      `)
      .all();
  }

  atenderAlerta(alertaId, usuarioId, ip) {
    const id = Number.parseInt(alertaId, 10);
    const alerta = this.db.prepare('SELECT * FROM alertas WHERE id = ?').get(id);
    if (!alerta) throw new AppError('Alerta no encontrada.', 404);
    if (alerta.atendida === 1) return alerta;

    return this.withTransaction(() => {
      this.db
        .prepare(`
          UPDATE alertas
          SET atendida = 1, atendida_por = ?, atendida_en = datetime('now', 'localtime')
          WHERE id = ?
        `)
        .run(usuarioId, id);
      const updated = this.db.prepare('SELECT * FROM alertas WHERE id = ?').get(id);
      this.writeBitacora(usuarioId, 'atender_alerta', 'alertas', id, alerta, updated, ip);
      return updated;
    });
  }

  getReportes() {
    this.syncLotStatesAndAlerts();
    const stock = this.db.prepare('SELECT * FROM v_stock_medicamento ORDER BY nombre').all();
    const vencimientos = this.db.prepare('SELECT * FROM v_vencimientos ORDER BY dias_para_vencer ASC').all();
    const consumo = this.db.prepare('SELECT * FROM v_consumo_medicamento ORDER BY total_dispensado DESC').all();
    const desvios = this.db
      .prepare(`
        SELECT dd.id, d.fecha_hora, r.id AS receta_id, m.nombre AS medicamento_nombre,
               ls.numero_lote AS lote_sugerido, le.numero_lote AS lote_entregado,
               dd.cantidad, dd.justificacion_desvio, u.nombre_completo AS dispensado_por
        FROM dispensacion_detalles dd
        JOIN dispensaciones d ON d.id = dd.dispensacion_id
        JOIN recetas r ON r.id = d.receta_id
        JOIN lotes ls ON ls.id = dd.lote_sugerido_id
        JOIN lotes le ON le.id = dd.lote_id
        JOIN medicamentos m ON m.id = le.medicamento_id
        JOIN usuarios u ON u.id = d.dispensada_por
        WHERE dd.lote_id <> dd.lote_sugerido_id
        ORDER BY d.fecha_hora DESC
      `)
      .all();
    const perdidasVencimiento = this.db
      .prepare(`
        SELECT m.codigo AS medicamento_codigo,
               m.nombre AS medicamento_nombre,
               m.concentracion,
               l.numero_lote,
               l.fecha_vencimiento,
               l.cantidad_actual AS cantidad_perdida,
               'En almacen (vencido bloqueado)' AS origen,
               l.fecha_vencimiento AS fecha_evento
        FROM lotes l
        JOIN medicamentos m ON m.id = l.medicamento_id
        WHERE l.estado = 'vencido' AND l.cantidad_actual > 0
        UNION ALL
        SELECT m.codigo AS medicamento_codigo,
               m.nombre AS medicamento_nombre,
               m.concentracion,
               l.numero_lote,
               l.fecha_vencimiento,
               ms.cantidad AS cantidad_perdida,
               'Baja ejecutada en Kardex' AS origen,
               ms.fecha_hora AS fecha_evento
        FROM movimientos_stock ms
        JOIN lotes l ON l.id = ms.lote_id
        JOIN medicamentos m ON m.id = ms.medicamento_id
        WHERE ms.tipo = 'baja_vencimiento'
        ORDER BY fecha_evento DESC
      `)
      .all();

    return { stock, vencimientos, consumo, desvios, perdidasVencimiento };
  }

  listBitacora(limit = 150) {
    return this.db
      .prepare(`
        SELECT b.*, u.username, u.nombre_completo, r.nombre AS rol_nombre
        FROM bitacora b
        LEFT JOIN usuarios u ON u.id = b.usuario_id
        LEFT JOIN roles r ON r.id = u.rol_id
        ORDER BY b.id DESC
        LIMIT ?
      `)
      .all(limit);
  }
}

module.exports = {
  InventoryService,
  AppError,
  todayLocalDate,
  addDaysSqlDate,
};
