const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

-- 1. USUARIOS, ROLES Y PERMISOS (RF-01, RN-10, RN-12, RNF-04, RNF-08)
CREATE TABLE IF NOT EXISTS roles (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre      TEXT NOT NULL UNIQUE,
  descripcion TEXT NULL
);

CREATE TABLE IF NOT EXISTS permisos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo      TEXT NOT NULL UNIQUE,
  descripcion TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rol_permiso (
  rol_id     INTEGER NOT NULL,
  permiso_id INTEGER NOT NULL,
  PRIMARY KEY (rol_id, permiso_id),
  FOREIGN KEY (rol_id)     REFERENCES roles(id)    ON DELETE CASCADE,
  FOREIGN KEY (permiso_id) REFERENCES permisos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS usuarios (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  rol_id          INTEGER NOT NULL,
  nombre_completo TEXT NOT NULL,
  username        TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  activo          INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  ultimo_acceso   TEXT NULL,
  creado_en       TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  actualizado_en  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY (rol_id) REFERENCES roles(id)
);

-- 2. CATALOGOS BASE (RF-02, RN-01, RN-11)
CREATE TABLE IF NOT EXISTS servicios (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE,
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1))
);

CREATE TABLE IF NOT EXISTS formas_farmaceuticas (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS proveedores (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre    TEXT NOT NULL,
  nit       TEXT NULL UNIQUE,
  telefono  TEXT NULL,
  direccion TEXT NULL,
  activo    INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1))
);

CREATE TABLE IF NOT EXISTS medicamentos (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo                TEXT NOT NULL UNIQUE,
  nombre                TEXT NOT NULL,
  principio_activo      TEXT NOT NULL,
  concentracion         TEXT NOT NULL,
  forma_farmaceutica_id INTEGER NOT NULL,
  presentacion          TEXT NULL,
  laboratorio           TEXT NULL,
  es_control_especial   INTEGER NOT NULL DEFAULT 0 CHECK (es_control_especial IN (0, 1)),
  stock_minimo          INTEGER NULL CHECK (stock_minimo IS NULL OR stock_minimo >= 0),
  activo                INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_en             TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  actualizado_en        TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  UNIQUE (nombre, concentracion, forma_farmaceutica_id),
  FOREIGN KEY (forma_farmaceutica_id) REFERENCES formas_farmaceuticas(id)
);

CREATE INDEX IF NOT EXISTS idx_med_busqueda ON medicamentos(nombre);
CREATE INDEX IF NOT EXISTS idx_med_principio ON medicamentos(principio_activo);

-- 3. LOTES Y MOVIMIENTOS DE STOCK (RF-03, RF-04, RN-02, RN-05, RN-08)
CREATE TABLE IF NOT EXISTS lotes (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  medicamento_id    INTEGER NOT NULL,
  proveedor_id      INTEGER NULL,
  numero_lote       TEXT NOT NULL,
  fecha_vencimiento TEXT NOT NULL,
  cantidad_inicial  INTEGER NOT NULL,
  cantidad_actual   INTEGER NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'vigente'
                    CHECK (estado IN ('vigente','proximo_a_vencer','vencido','baja','agotado')),
  fecha_ingreso     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  registrado_por    INTEGER NOT NULL,
  UNIQUE (medicamento_id, numero_lote),
  CHECK (cantidad_inicial > 0 AND cantidad_actual >= 0 AND cantidad_actual <= cantidad_inicial),
  FOREIGN KEY (medicamento_id) REFERENCES medicamentos(id),
  FOREIGN KEY (proveedor_id)   REFERENCES proveedores(id),
  FOREIGN KEY (registrado_por) REFERENCES usuarios(id)
);

CREATE INDEX IF NOT EXISTS idx_lotes_fefo ON lotes(medicamento_id, fecha_vencimiento);
CREATE INDEX IF NOT EXISTS idx_lotes_vencimiento ON lotes(fecha_vencimiento, estado);

CREATE TABLE IF NOT EXISTS pacientes (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  ci     TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paciente_nombre ON pacientes(nombre);

CREATE TABLE IF NOT EXISTS profesionales (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id   INTEGER NULL UNIQUE,
  nombre       TEXT NOT NULL,
  matricula    TEXT NULL UNIQUE,
  especialidad TEXT NULL,
  activo       INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
);

-- RECETAS (RF-05)
CREATE TABLE IF NOT EXISTS recetas (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  paciente_id        INTEGER NOT NULL,
  profesional_id     INTEGER NOT NULL,
  servicio_id        INTEGER NOT NULL,
  registrada_por     INTEGER NOT NULL,
  estado             TEXT NOT NULL DEFAULT 'registrada'
                     CHECK (estado IN ('registrada','validada','atendida','cancelada')),
  motivo_cancelacion TEXT NULL,
  fecha_receta       TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  actualizado_en     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  CHECK (estado <> 'cancelada' OR (motivo_cancelacion IS NOT NULL AND length(trim(motivo_cancelacion)) > 0)),
  FOREIGN KEY (paciente_id)    REFERENCES pacientes(id),
  FOREIGN KEY (profesional_id) REFERENCES profesionales(id),
  FOREIGN KEY (servicio_id)    REFERENCES servicios(id),
  FOREIGN KEY (registrada_por) REFERENCES usuarios(id)
);

CREATE INDEX IF NOT EXISTS idx_receta_estado ON recetas(estado, fecha_receta);

CREATE TABLE IF NOT EXISTS receta_detalles (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  receta_id          INTEGER NOT NULL,
  medicamento_id     INTEGER NOT NULL,
  dosis              TEXT NOT NULL,
  cantidad_prescrita INTEGER NOT NULL CHECK (cantidad_prescrita > 0),
  FOREIGN KEY (receta_id)      REFERENCES recetas(id) ON DELETE CASCADE,
  FOREIGN KEY (medicamento_id) REFERENCES medicamentos(id)
);

CREATE INDEX IF NOT EXISTS idx_rd_medicamento ON receta_detalles(medicamento_id);

-- KARDEX: movimientos de stock inmutables (RN-02, RN-04, RNF-06)
CREATE TABLE IF NOT EXISTS movimientos_stock (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  lote_id        INTEGER NOT NULL,
  medicamento_id INTEGER NOT NULL,
  tipo           TEXT NOT NULL CHECK (tipo IN ('ingreso','dispensacion','ajuste_merma','baja_vencimiento','correccion')),
  servicio_id    INTEGER NOT NULL,
  cantidad       INTEGER NOT NULL,
  signo          INTEGER NOT NULL,
  saldo_lote     INTEGER NOT NULL CHECK (saldo_lote >= 0),
  usuario_id     INTEGER NOT NULL,
  fecha_hora     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  observacion    TEXT NULL,
  CHECK (cantidad > 0 AND signo IN (-1, 1)),
  FOREIGN KEY (lote_id)        REFERENCES lotes(id),
  FOREIGN KEY (medicamento_id) REFERENCES medicamentos(id),
  FOREIGN KEY (servicio_id)    REFERENCES servicios(id),
  FOREIGN KEY (usuario_id)     REFERENCES usuarios(id)
);

CREATE INDEX IF NOT EXISTS idx_mov_lote ON movimientos_stock(lote_id, fecha_hora);
CREATE INDEX IF NOT EXISTS idx_mov_med  ON movimientos_stock(medicamento_id, fecha_hora);
CREATE INDEX IF NOT EXISTS idx_mov_tipo ON movimientos_stock(tipo, fecha_hora);

-- DISPENSACION (RF-06, RF-07, RN-03, RN-06)
CREATE TABLE IF NOT EXISTS dispensaciones (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  receta_id      INTEGER NOT NULL,
  dispensada_por INTEGER NOT NULL,
  fecha_hora     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  observacion    TEXT NULL,
  FOREIGN KEY (receta_id)      REFERENCES recetas(id),
  FOREIGN KEY (dispensada_por) REFERENCES usuarios(id)
);

CREATE INDEX IF NOT EXISTS idx_disp_fecha ON dispensaciones(fecha_hora);

CREATE TABLE IF NOT EXISTS dispensacion_detalles (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  dispensacion_id      INTEGER NOT NULL,
  receta_detalle_id    INTEGER NOT NULL,
  lote_id              INTEGER NOT NULL,
  lote_sugerido_id     INTEGER NOT NULL,
  cantidad             INTEGER NOT NULL CHECK (cantidad > 0),
  movimiento_id        INTEGER NOT NULL UNIQUE,
  justificacion_desvio TEXT NULL,
  CHECK (lote_id = lote_sugerido_id OR (justificacion_desvio IS NOT NULL AND length(trim(justificacion_desvio)) > 0)),
  FOREIGN KEY (dispensacion_id)   REFERENCES dispensaciones(id) ON DELETE CASCADE,
  FOREIGN KEY (receta_detalle_id) REFERENCES receta_detalles(id),
  FOREIGN KEY (lote_id)           REFERENCES lotes(id),
  FOREIGN KEY (lote_sugerido_id)  REFERENCES lotes(id),
  FOREIGN KEY (movimiento_id)     REFERENCES movimientos_stock(id)
);

-- NOTAS DE AJUSTE (RF-10, RN-04, RN-13)
CREATE TABLE IF NOT EXISTS notas_ajuste (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  lote_id        INTEGER NOT NULL,
  tipo           TEXT NOT NULL CHECK (tipo IN ('merma','perdida','vencimiento','correccion')),
  cantidad       INTEGER NOT NULL CHECK (cantidad > 0),
  motivo         TEXT NOT NULL,
  responsable_id INTEGER NOT NULL,
  aprobado_por   INTEGER NULL,
  estado         TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aprobada','rechazada')),
  movimiento_id  INTEGER NULL UNIQUE,
  fecha_hora     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY (lote_id)        REFERENCES lotes(id),
  FOREIGN KEY (responsable_id) REFERENCES usuarios(id),
  FOREIGN KEY (aprobado_por)   REFERENCES usuarios(id),
  FOREIGN KEY (movimiento_id)  REFERENCES movimientos_stock(id)
);

-- 4. ALERTAS Y CONFIGURACION (RF-08, RF-09, RN-09, RNF-08)
CREATE TABLE IF NOT EXISTS alertas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo           TEXT NOT NULL CHECK (tipo IN ('vencimiento_30','vencimiento_15','vencimiento_7','stock_critico','arqueo_pendiente')),
  medicamento_id INTEGER NOT NULL,
  lote_id        INTEGER NULL,
  mensaje        TEXT NOT NULL,
  generada_en    TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  atendida       INTEGER NOT NULL DEFAULT 0 CHECK (atendida IN (0, 1)),
  atendida_por   INTEGER NULL,
  atendida_en    TEXT NULL,
  clave_unica    TEXT GENERATED ALWAYS AS (tipo || ':' || medicamento_id || ':' || COALESCE(lote_id, 0)) STORED,
  FOREIGN KEY (medicamento_id) REFERENCES medicamentos(id),
  FOREIGN KEY (lote_id)        REFERENCES lotes(id),
  FOREIGN KEY (atendida_por)   REFERENCES usuarios(id)
);

-- RN-09: Solo una alerta activa (atendida = 0) por clave_unica
CREATE UNIQUE INDEX IF NOT EXISTS uq_alerta_activa ON alertas(clave_unica) WHERE atendida = 0;
CREATE INDEX IF NOT EXISTS idx_alertas_pend ON alertas(atendida, generada_en);

CREATE TABLE IF NOT EXISTS configuracion (
  clave       TEXT PRIMARY KEY,
  valor       TEXT NOT NULL,
  descripcion TEXT NULL
);

-- 5. ARQUEOS (RN-14, RF-10) - Post-MVP
CREATE TABLE IF NOT EXISTS arqueos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha_hora     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  responsable_id INTEGER NOT NULL,
  estado         TEXT NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto','cerrado')),
  observacion    TEXT NULL,
  FOREIGN KEY (responsable_id) REFERENCES usuarios(id)
);

CREATE TABLE IF NOT EXISTS arqueo_detalles (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  arqueo_id     INTEGER NOT NULL,
  lote_id       INTEGER NOT NULL,
  saldo_sistema INTEGER NOT NULL,
  saldo_fisico  INTEGER NOT NULL,
  diferencia    INTEGER GENERATED ALWAYS AS (saldo_fisico - saldo_sistema) STORED,
  UNIQUE (arqueo_id, lote_id),
  FOREIGN KEY (arqueo_id) REFERENCES arqueos(id) ON DELETE CASCADE,
  FOREIGN KEY (lote_id)   REFERENCES lotes(id)
);

-- 6. BITACORA DE AUDITORIA (RNF-06, RN-04, RN-12)
CREATE TABLE IF NOT EXISTS bitacora (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id       INTEGER NULL,
  accion           TEXT NOT NULL,
  entidad          TEXT NULL,
  entidad_id       INTEGER NULL,
  datos_anteriores TEXT NULL,
  datos_nuevos     TEXT NULL,
  ip               TEXT NULL,
  fecha_hora       TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
);

CREATE INDEX IF NOT EXISTS idx_bit_usuario ON bitacora(usuario_id, fecha_hora);
CREATE INDEX IF NOT EXISTS idx_bit_entidad ON bitacora(entidad, entidad_id);

-- 7. TRIGGERS DE INMUTABILIDAD Y SEGURIDAD (RN-04, RN-08, RNF-06)
CREATE TRIGGER IF NOT EXISTS trg_mov_no_update
BEFORE UPDATE ON movimientos_stock
BEGIN
  SELECT RAISE(ABORT, 'Los movimientos de stock son inmutables (RN-04)');
END;

CREATE TRIGGER IF NOT EXISTS trg_mov_no_delete
BEFORE DELETE ON movimientos_stock
BEGIN
  SELECT RAISE(ABORT, 'Los movimientos de stock son inmutables (RN-04)');
END;

CREATE TRIGGER IF NOT EXISTS trg_bit_no_update
BEFORE UPDATE ON bitacora
BEGIN
  SELECT RAISE(ABORT, 'La bitacora es inmutable (RNF-06)');
END;

CREATE TRIGGER IF NOT EXISTS trg_bit_no_delete
BEFORE DELETE ON bitacora
BEGIN
  SELECT RAISE(ABORT, 'La bitacora es inmutable (RNF-06)');
END;

CREATE TRIGGER IF NOT EXISTS trg_no_dispensar_vencido
BEFORE INSERT ON dispensacion_detalles
BEGIN
  SELECT RAISE(ABORT, 'Lote vencido o dado de baja: no puede dispensarse (RN-08)')
  WHERE EXISTS (
    SELECT 1 FROM lotes
    WHERE id = NEW.lote_id
      AND (fecha_vencimiento < date('now', 'localtime') OR estado IN ('vencido', 'baja'))
  );
END;

-- 8. VISTAS (RF-04, RF-08, RF-09, RF-11)
CREATE VIEW IF NOT EXISTS v_stock_medicamento AS
SELECT
  m.id AS medicamento_id,
  m.codigo,
  m.nombre,
  m.concentracion,
  m.stock_minimo,
  COALESCE(SUM(CASE
    WHEN l.fecha_vencimiento >= date('now', 'localtime')
     AND l.estado IN ('vigente', 'proximo_a_vencer')
    THEN l.cantidad_actual
  END), 0) AS stock_disponible,
  CASE
    WHEN m.stock_minimo IS NOT NULL
     AND COALESCE(SUM(CASE
       WHEN l.fecha_vencimiento >= date('now', 'localtime')
        AND l.estado IN ('vigente', 'proximo_a_vencer')
       THEN l.cantidad_actual
     END), 0) <= m.stock_minimo
    THEN 1 ELSE 0
  END AS stock_critico
FROM medicamentos m
LEFT JOIN lotes l ON l.medicamento_id = m.id
WHERE m.activo = 1
GROUP BY m.id, m.codigo, m.nombre, m.concentracion, m.stock_minimo;

CREATE VIEW IF NOT EXISTS v_lotes_fefo AS
SELECT
  l.id AS lote_id,
  l.medicamento_id,
  l.numero_lote,
  l.fecha_vencimiento,
  l.cantidad_actual,
  CAST(julianday(l.fecha_vencimiento) - julianday(date('now', 'localtime')) AS INTEGER) AS dias_para_vencer,
  ROW_NUMBER() OVER (PARTITION BY l.medicamento_id ORDER BY l.fecha_vencimiento ASC, l.id ASC) AS orden_fefo
FROM lotes l
WHERE l.cantidad_actual > 0
  AND l.fecha_vencimiento >= date('now', 'localtime')
  AND l.estado IN ('vigente', 'proximo_a_vencer');

CREATE VIEW IF NOT EXISTS v_vencimientos AS
SELECT
  l.id AS lote_id,
  m.id AS medicamento_id,
  m.nombre,
  l.numero_lote,
  l.fecha_vencimiento,
  l.cantidad_actual,
  CAST(julianday(l.fecha_vencimiento) - julianday(date('now', 'localtime')) AS INTEGER) AS dias_para_vencer,
  CASE
    WHEN CAST(julianday(l.fecha_vencimiento) - julianday(date('now', 'localtime')) AS INTEGER) <= 7  THEN 7
    WHEN CAST(julianday(l.fecha_vencimiento) - julianday(date('now', 'localtime')) AS INTEGER) <= 15 THEN 15
    ELSE 30
  END AS horizonte
FROM lotes l
JOIN medicamentos m ON m.id = l.medicamento_id
WHERE l.cantidad_actual > 0
  AND l.estado IN ('vigente', 'proximo_a_vencer')
  AND l.fecha_vencimiento >= date('now', 'localtime')
  AND CAST(julianday(l.fecha_vencimiento) - julianday(date('now', 'localtime')) AS INTEGER) <= 30;

CREATE VIEW IF NOT EXISTS v_consumo_medicamento AS
SELECT
  m.id AS medicamento_id,
  m.nombre,
  m.concentracion,
  SUM(dd.cantidad) AS total_dispensado,
  COUNT(DISTINCT d.receta_id) AS recetas_atendidas
FROM dispensacion_detalles dd
JOIN dispensaciones d ON d.id = dd.dispensacion_id
JOIN lotes l          ON l.id = dd.lote_id
JOIN medicamentos m   ON m.id = l.medicamento_id
GROUP BY m.id, m.nombre, m.concentracion;
`;

function openDatabase(dbPath) {
  const isVercel = Boolean(process.env.VERCEL);
  const defaultPath = isVercel
    ? path.join('/tmp', 'inventario_farmacia.sqlite')
    : path.join(__dirname, '..', '..', 'data', 'inventario_farmacia.sqlite');
  const resolved = dbPath || defaultPath;
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }
  const db = new DatabaseSync(resolved);
  db.exec(isVercel ? 'PRAGMA journal_mode = DELETE;' : 'PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);
  return db;
}

module.exports = {
  openDatabase,
  SCHEMA_SQL,
};
