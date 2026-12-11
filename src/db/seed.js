const { hashPassword } = require('../services/authService');
const { InventoryService, addDaysSqlDate } = require('../services/inventoryService');

function seedDatabase(db) {
  const existingRoles = db.prepare('SELECT COUNT(*) AS c FROM roles').get().c;
  if (existingRoles > 0) {
    return { seeded: false };
  }

  const inv = new InventoryService(db);

  inv.withTransaction(() => {
    // 1. Roles (Tabla 82)
    db.prepare(`
      INSERT INTO roles (nombre, descripcion) VALUES
        ('Farmacia', 'Gestiona catalogo, lotes, dispensacion y ajustes'),
        ('Medico', 'Registra recetas'),
        ('Enfermeria', 'Consulta stock y vencimientos'),
        ('Administracion', 'Administra usuarios, aprueba ajustes y ve reportes'),
        ('Interno', 'Consulta stock y vencimientos')
    `).run();

    // 2. Permisos
    db.prepare(`
      INSERT INTO permisos (codigo, descripcion) VALUES
        ('catalogo.gestionar', 'Gestionar catalogo de medicamentos'),
        ('catalogo.consultar', 'Consultar catalogo de medicamentos'),
        ('lote.ingresar', 'Registrar ingreso de lote'),
        ('stock.consultar', 'Consultar stock y vencimientos'),
        ('receta.registrar', 'Registrar receta'),
        ('dispensar', 'Dispensar medicamentos'),
        ('ajuste.registrar', 'Ajustar merma y marcar vencidos'),
        ('ajuste.aprobar', 'Aprobar ajustes por merma'),
        ('reporte.ver', 'Ver reportes y bitacora'),
        ('usuarios.administrar', 'Administrar usuarios y roles')
    `).run();

    // 3. Matriz rol_permiso (Tabla 82)
    db.prepare(`
      INSERT INTO rol_permiso (rol_id, permiso_id)
      SELECT r.id, p.id
      FROM roles r
      JOIN permisos p ON
        (r.nombre='Farmacia' AND p.codigo IN (
          'catalogo.gestionar','catalogo.consultar','lote.ingresar',
          'stock.consultar','dispensar','ajuste.registrar','reporte.ver'
        ))
        OR (r.nombre='Medico' AND p.codigo IN ('stock.consultar','receta.registrar'))
        OR (r.nombre='Enfermeria' AND p.codigo IN ('stock.consultar'))
        OR (r.nombre='Administracion' AND p.codigo IN (
          'catalogo.consultar','stock.consultar','ajuste.aprobar',
          'reporte.ver','usuarios.administrar'
        ))
        OR (r.nombre='Interno' AND p.codigo IN ('stock.consultar'))
    `).run();

    // 4. Servicios
    db.prepare(`
      INSERT INTO servicios (nombre) VALUES
        ('Farmacia'),
        ('Consulta externa'),
        ('Emergencias'),
        ('Hospitalizacion'),
        ('Quirofano')
    `).run();

    // 5. Configuracion (RNF-08 + punto abierto transicion recetas)
    db.prepare(`
      INSERT INTO configuracion (clave, valor, descripcion) VALUES
        ('umbral_vencimiento_1', '30', 'Dias para primera alerta de vencimiento'),
        ('umbral_vencimiento_2', '15', 'Dias para segunda alerta de vencimiento'),
        ('umbral_vencimiento_3', '7', 'Dias para tercera alerta de vencimiento'),
        ('sesion_minutos_inactividad', '15', 'Caducidad de sesion por inactividad (RN-12)'),
        ('politica_rotacion', 'FEFO', 'Politica de rotacion de lotes'),
        ('permitir_farmacia_registrar_receta', '1', 'Permite que Farmacia transcriba recetas durante la transicion (1=Si, 0=Solo Medico)')
    `).run();

    // 6. Usuarios de demostracion (1 por cada rol)
    const getRol = db.prepare('SELECT id FROM roles WHERE nombre = ?');
    const insUser = db.prepare(`
      INSERT INTO usuarios (rol_id, nombre_completo, username, password_hash, activo)
      VALUES (?, ?, ?, ?, 1)
    `);

    const farmId = Number(insUser.run(getRol.get('Farmacia').id, 'Dra. Elena Quispe', 'farmacia', hashPassword('Farmacia2026*')).lastInsertRowid);
    const medId = Number(insUser.run(getRol.get('Medico').id, 'Dr. Carlos Mendoza', 'medico', hashPassword('Medico2026*')).lastInsertRowid);
    const adminId = Number(insUser.run(getRol.get('Administracion').id, 'Lic. Sofia Mamani', 'admin', hashPassword('Admin2026*')).lastInsertRowid);
    insUser.run(getRol.get('Enfermeria').id, 'Lic. Rosa Flores', 'enfermeria', hashPassword('Enfermeria2026*'));
    insUser.run(getRol.get('Interno').id, 'Int. Diego Vargas', 'interno', hashPassword('Interno2026*'));

    // 7. Formas farmaceuticas y proveedores
    db.prepare(`
      INSERT INTO formas_farmaceuticas (nombre) VALUES
        ('Tableta'),
        ('Capsula'),
        ('Jarabe'),
        ('Inyectable'),
        ('Solucion'),
        ('Inhalador'),
        ('Crema')
    `).run();

    db.prepare(`
      INSERT INTO proveedores (nombre, nit, telefono, direccion) VALUES
        ('CEASS - Central de Abastecimiento', '1020304050', '2-2441100', 'La Paz, Bolivia'),
        ('Laboratorios IFA S.A.', '1028475021', '3-3421800', 'Santa Cruz, Bolivia'),
        ('Drogueria Inti S.A.', '1004521019', '2-2119000', 'El Alto, Bolivia')
    `).run();

    // 8. Medicamentos
    const getForma = db.prepare('SELECT id FROM formas_farmaceuticas WHERE nombre = ?');
    const insMed = db.prepare(`
      INSERT INTO medicamentos (codigo, nombre, principio_activo, concentracion, forma_farmaceutica_id,
                                presentacion, laboratorio, es_control_especial, stock_minimo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const mAmox = Number(insMed.run('MED-001', 'Amoxicilina', 'Amoxicilina trihidrato', '500 mg', getForma.get('Capsula').id, 'Caja x 100', 'IFA', 0, 80).lastInsertRowid);
    const mPara = Number(insMed.run('MED-002', 'Paracetamol', 'Acetaminofen', '500 mg', getForma.get('Tableta').id, 'Caja x 100', 'Inti', 0, 120).lastInsertRowid);
    const mIbup = Number(insMed.run('MED-003', 'Ibuprofeno', 'Ibuprofeno', '400 mg', getForma.get('Tableta').id, 'Caja x 50', 'IFA', 0, 60).lastInsertRowid);
    const mOmep = Number(insMed.run('MED-004', 'Omeprazol', 'Omeprazol', '20 mg', getForma.get('Capsula').id, 'Caja x 30', 'Inti', 0, 50).lastInsertRowid);
    const mCeft = Number(insMed.run('MED-005', 'Ceftriaxona', 'Ceftriaxona sodica', '1 g', getForma.get('Inyectable').id, 'Frasco ampolla', 'CEASS', 0, 40).lastInsertRowid);
    const mSuero = Number(insMed.run('MED-006', 'Solucion Fisiologica', 'Cloruro de sodio 0.9%', '1000 ml', getForma.get('Solucion').id, 'Bolsa 1 L', 'CEASS', 0, 50).lastInsertRowid);
    const mMorf = Number(insMed.run('MED-007', 'Morfina Clorhidrato', 'Morfina', '10 mg/ml', getForma.get('Inyectable').id, 'Ampolla 1 ml', 'CEASS', 1, 15).lastInsertRowid);
    const mSalb = Number(insMed.run('MED-008', 'Salbutamol', 'Salbutamol sulfato', '100 mcg/dosis', getForma.get('Inhalador').id, 'Aerosol 200 dosis', 'Inti', 0, 20).lastInsertRowid);

    // 9. Lotes (incluye multiples lotes para demostrar FEFO, vencimiento 7/15/30, stock critico y 1 lote vencido RN-08)
    const insLote = db.prepare(`
      INSERT INTO lotes (medicamento_id, proveedor_id, numero_lote, fecha_vencimiento,
                         cantidad_inicial, cantidad_actual, estado, registrado_por)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insMov = db.prepare(`
      INSERT INTO movimientos_stock (lote_id, medicamento_id, tipo, servicio_id, cantidad, signo, saldo_lote, usuario_id, observacion)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const servFarm = db.prepare("SELECT id FROM servicios WHERE nombre = 'Farmacia'").get().id;
    const servEmer = db.prepare("SELECT id FROM servicios WHERE nombre = 'Emergencias'").get().id;
    const servCons = db.prepare("SELECT id FROM servicios WHERE nombre = 'Consulta externa'").get().id;

    const addLot = (medIdRef, provId, num, daysFromNow, cantInit, cantActual, estadoInit) => {
      const loteId = Number(
        insLote.run(medIdRef, provId, num, addDaysSqlDate(daysFromNow), cantInit, cantActual, estadoInit, farmId).lastInsertRowid
      );
      insMov.run(loteId, medIdRef, 'ingreso', servFarm, cantInit, 1, cantInit, farmId, `Ingreso inicial lote ${num}`);
      return loteId;
    };

    // Amoxicilina: 3 lotes (1 vencido para probar bloqueo RN-08, 1 vence en 12 dias [FEFO sugerido], 1 vence en 210 dias)
    addLot(mAmox, 1, 'AMX-VENC-01', -14, 40, 40, 'vencido');
    const lAmoxFefo = addLot(mAmox, 2, 'AMX-2026-A', 12, 120, 90, 'proximo_a_vencer');
    addLot(mAmox, 2, 'AMX-2027-B', 210, 200, 200, 'vigente');

    // Paracetamol: 2 lotes (vence en 5 dias [alerta 7 dias], otro en 180 dias)
    const lParaFefo = addLot(mPara, 3, 'PAR-2026-01', 5, 100, 80, 'proximo_a_vencer');
    addLot(mPara, 3, 'PAR-2027-02', 180, 250, 250, 'vigente');

    // Ibuprofeno: stock critico (disponible 35 <= minimo 60) y vence en 24 dias (alerta 30)
    addLot(mIbup, 2, 'IBU-2026-09', 24, 60, 35, 'proximo_a_vencer');

    // Omeprazol: stock vigente
    addLot(mOmep, 3, 'OME-2027-11', 240, 120, 105, 'vigente');

    // Ceftriaxona: stock critico (disponible 25 <= minimo 40)
    addLot(mCeft, 1, 'CEF-2026-14', 95, 50, 25, 'vigente');

    // Suero fisiologico: vigente
    addLot(mSuero, 1, 'SF-2027-03', 300, 160, 140, 'vigente');

    // Morfina (control especial): vigente
    addLot(mMorf, 1, 'MOR-2026-CE', 150, 30, 24, 'vigente');

    // Salbutamol: vence en 14 dias (alerta 15)
    addLot(mSalb, 3, 'SAL-2026-04', 14, 30, 22, 'proximo_a_vencer');

    // 10. Pacientes y profesionales
    const p1 = Number(db.prepare("INSERT INTO pacientes (ci, nombre) VALUES ('4829104 LP', 'Juan Carlos Condori')").run().lastInsertRowid);
    const p2 = Number(db.prepare("INSERT INTO pacientes (ci, nombre) VALUES ('6193822 LP', 'Maria Luisa Apaza')").run().lastInsertRowid);
    const p3 = Number(db.prepare("INSERT INTO pacientes (ci, nombre) VALUES ('7045129 LP', 'Pedro Pablo Huanca')").run().lastInsertRowid);

    const prof1 = Number(
      db.prepare("INSERT INTO profesionales (usuario_id, nombre, matricula, especialidad) VALUES (?, 'Dr. Carlos Mendoza', 'MP-4421', 'Medicina Interna')").run(medId).lastInsertRowid
    );
    const prof2 = Number(
      db.prepare("INSERT INTO profesionales (usuario_id, nombre, matricula, especialidad) VALUES (NULL, 'Dra. Patricia Rojas', 'MP-5189', 'Emergencias')").run().lastInsertRowid
    );

    // 11. Recetas (1 atendida con historial, 2 pendientes listas para dispensar en la demo)
    const rAtendida = Number(
      db.prepare("INSERT INTO recetas (paciente_id, profesional_id, servicio_id, registrada_por, estado) VALUES (?, ?, ?, ?, 'atendida')").run(p1, prof1, servCons, medId).lastInsertRowid
    );
    const rdAt1 = Number(db.prepare("INSERT INTO receta_detalles (receta_id, medicamento_id, dosis, cantidad_prescrita) VALUES (?, ?, '1 capsula cada 8h por 10 dias', 30)").run(rAtendida, mAmox).lastInsertRowid);
    const rdAt2 = Number(db.prepare("INSERT INTO receta_detalles (receta_id, medicamento_id, dosis, cantidad_prescrita) VALUES (?, ?, '1 tableta cada 8h PRN fiebre', 20)").run(rAtendida, mPara).lastInsertRowid);

    const dispId = Number(db.prepare("INSERT INTO dispensaciones (receta_id, dispensada_por, observacion) VALUES (?, ?, 'Dispensacion normal FEFO')").run(rAtendida, farmId).lastInsertRowid);
    const movD1 = Number(insMov.run(lAmoxFefo, mAmox, 'dispensacion', servCons, 30, -1, 90, farmId, `Dispensacion receta #${rAtendida}`).lastInsertRowid);
    const movD2 = Number(insMov.run(lParaFefo, mPara, 'dispensacion', servCons, 20, -1, 80, farmId, `Dispensacion receta #${rAtendida}`).lastInsertRowid);
    db.prepare('INSERT INTO dispensacion_detalles (dispensacion_id, receta_detalle_id, lote_id, lote_sugerido_id, cantidad, movimiento_id) VALUES (?, ?, ?, ?, 30, ?)').run(dispId, rdAt1, lAmoxFefo, lAmoxFefo, movD1);
    db.prepare('INSERT INTO dispensacion_detalles (dispensacion_id, receta_detalle_id, lote_id, lote_sugerido_id, cantidad, movimiento_id) VALUES (?, ?, ?, ?, 20, ?)').run(dispId, rdAt2, lParaFefo, lParaFefo, movD2);

    // Receta #2 (validada, lista para dispensar Amoxicilina + Ibuprofeno -> permite mostrar FEFO y desvio)
    const rPend1 = Number(
      db.prepare("INSERT INTO recetas (paciente_id, profesional_id, servicio_id, registrada_por, estado) VALUES (?, ?, ?, ?, 'validada')").run(p2, prof1, servCons, medId).lastInsertRowid
    );
    db.prepare("INSERT INTO receta_detalles (receta_id, medicamento_id, dosis, cantidad_prescrita) VALUES (?, ?, '1 capsula cada 8h por 7 dias', 21)").run(rPend1, mAmox);
    db.prepare("INSERT INTO receta_detalles (receta_id, medicamento_id, dosis, cantidad_prescrita) VALUES (?, ?, '1 tableta cada 12h por 5 dias', 10)").run(rPend1, mIbup);

    // Receta #3 (registrada desde Emergencias, Ceftriaxona + Solucion Fisiologica)
    const rPend2 = Number(
      db.prepare("INSERT INTO recetas (paciente_id, profesional_id, servicio_id, registrada_por, estado) VALUES (?, ?, ?, ?, 'registrada')").run(p3, prof2, servEmer, farmId).lastInsertRowid
    );
    db.prepare("INSERT INTO receta_detalles (receta_id, medicamento_id, dosis, cantidad_prescrita) VALUES (?, ?, '1 g IV cada 12h por 3 dias', 6)").run(rPend2, mCeft);
    db.prepare("INSERT INTO receta_detalles (receta_id, medicamento_id, dosis, cantidad_prescrita) VALUES (?, ?, '1000 ml IV infusion continua', 4)").run(rPend2, mSuero);

    // 12. Nota de ajuste pendiente (para demostrar aprobacion de Administracion)
    db.prepare(`
      INSERT INTO notas_ajuste (lote_id, tipo, cantidad, motivo, responsable_id, estado)
      VALUES (?, 'vencimiento', 40, 'Baja de lote AMX-VENC-01 por fecha de vencimiento cumplida (RN-08)', ?, 'pendiente')
    `).run(
      db.prepare("SELECT id FROM lotes WHERE numero_lote = 'AMX-VENC-01'").get().id,
      farmId
    );

    // 13. Registro inicial en bitacora
    inv.writeBitacora(adminId, 'inicializar_sistema', 'sistema', null, null, { version: '1.0.0-mvp', hospital: 'Hospital General de los Yungas de Coroico' }, '127.0.0.1');
  });

  inv.syncLotStatesAndAlerts();
  return { seeded: true };
}

module.exports = { seedDatabase };
