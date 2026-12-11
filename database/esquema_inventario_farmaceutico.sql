-- =====================================================================
-- SISTEMA DE CONTROL DE INVENTARIOS FARMACEUTICOS
-- HOSPITAL GENERAL DE LOS YUNGAS DE COROICO
-- Esquema de base de datos - MySQL 8.0+ (InnoDB, utf8mb4)
-- Base: RF-01..RF-11, RN-01..RN-14, RNF-01..RNF-08 del documento PEP
-- =====================================================================

DROP DATABASE IF EXISTS inventario_farmacia;
CREATE DATABASE inventario_farmacia
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE inventario_farmacia;

-- =====================================================================
-- 1. USUARIOS, ROLES Y PERMISOS (RF-01, RN-10, RN-12, RNF-04, RNF-08)
-- =====================================================================

CREATE TABLE roles (
  id          TINYINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre      VARCHAR(40)  NOT NULL UNIQUE,   -- Farmacia, Medico, Enfermeria, Administracion, Interno
  descripcion VARCHAR(150) NULL
) ENGINE=InnoDB;

CREATE TABLE permisos (
  id          SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo      VARCHAR(50)  NOT NULL UNIQUE,   -- ej. 'dispensar'
  descripcion VARCHAR(150) NOT NULL
) ENGINE=InnoDB;

-- Matriz de permisos (Tabla 82) guardada como datos, no en el codigo (RNF-08)
CREATE TABLE rol_permiso (
  rol_id     TINYINT UNSIGNED  NOT NULL,
  permiso_id SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (rol_id, permiso_id),
  FOREIGN KEY (rol_id)     REFERENCES roles(id)    ON DELETE CASCADE,
  FOREIGN KEY (permiso_id) REFERENCES permisos(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE usuarios (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rol_id          TINYINT UNSIGNED NOT NULL,
  nombre_completo VARCHAR(120) NOT NULL,
  username        VARCHAR(40)  NOT NULL UNIQUE,
  password_hash   VARCHAR(255) NOT NULL,       -- bcrypt/argon2 (nunca texto plano)
  activo          TINYINT(1)   NOT NULL DEFAULT 1,   -- RN-12: solo usuarios activos
  ultimo_acceso   DATETIME     NULL,
  creado_en       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (rol_id) REFERENCES roles(id)
) ENGINE=InnoDB;

-- =====================================================================
-- 2. CATALOGOS BASE (RF-02, RN-01, RN-11)
-- =====================================================================

CREATE TABLE servicios (            -- RN-02: toda salida/ingreso identifica servicio
  id     SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL UNIQUE,
  activo TINYINT(1)  NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE formas_farmaceuticas (
  id     SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(60) NOT NULL UNIQUE    -- tableta, jarabe, inyectable, crema...
) ENGINE=InnoDB;

CREATE TABLE proveedores (
  id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre    VARCHAR(120) NOT NULL,
  nit       VARCHAR(20)  NULL UNIQUE,
  telefono  VARCHAR(30)  NULL,
  direccion VARCHAR(200) NULL,
  activo    TINYINT(1)   NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE medicamentos (
  id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,   -- RN-01: identificador unico
  codigo               VARCHAR(30)  NOT NULL UNIQUE,              -- codigo institucional (353 farmacos)
  nombre               VARCHAR(150) NOT NULL,
  principio_activo     VARCHAR(150) NOT NULL,
  concentracion        VARCHAR(60)  NOT NULL,                     -- ej. '500 mg'
  forma_farmaceutica_id SMALLINT UNSIGNED NOT NULL,
  presentacion         VARCHAR(100) NULL,                         -- ej. 'caja x 20'
  laboratorio          VARCHAR(100) NULL,
  es_control_especial  TINYINT(1)   NOT NULL DEFAULT 0,           -- RN-14
  stock_minimo         INT UNSIGNED NULL,                         -- RF-09 / P2 (NULL = sin umbral)
  activo               TINYINT(1)   NOT NULL DEFAULT 1,
  creado_en            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- RN-11: no dos medicamentos con la misma identidad
  UNIQUE KEY uq_identidad (nombre, concentracion, forma_farmaceutica_id),
  KEY idx_busqueda (nombre),
  KEY idx_principio (principio_activo),
  FOREIGN KEY (forma_farmaceutica_id) REFERENCES formas_farmaceuticas(id)
) ENGINE=InnoDB;

-- =====================================================================
-- 3. LOTES Y MOVIMIENTOS DE STOCK (RF-03, RF-04, RN-02, RN-05, RN-08)
-- =====================================================================

CREATE TABLE lotes (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  medicamento_id    INT UNSIGNED NOT NULL,
  proveedor_id      INT UNSIGNED NULL,
  numero_lote       VARCHAR(50)  NOT NULL,
  fecha_vencimiento DATE         NOT NULL,                 -- obligatorio (P1 / RN-02)
  cantidad_inicial  INT UNSIGNED NOT NULL,
  cantidad_actual   INT UNSIGNED NOT NULL,                 -- UNSIGNED + CHECK: sin saldo negativo (RN-05)
  estado ENUM('vigente','proximo_a_vencer','vencido','baja','agotado')
         NOT NULL DEFAULT 'vigente',                       -- Figura 18
  fecha_ingreso     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  registrado_por    INT UNSIGNED NOT NULL,
  UNIQUE KEY uq_lote (medicamento_id, numero_lote),
  KEY idx_fefo (medicamento_id, fecha_vencimiento),        -- consulta FEFO < 3 s (RNF-02)
  KEY idx_vencimiento (fecha_vencimiento, estado),
  CONSTRAINT ck_lote_cantidades CHECK (cantidad_inicial > 0 AND cantidad_actual <= cantidad_inicial),
  FOREIGN KEY (medicamento_id) REFERENCES medicamentos(id),
  FOREIGN KEY (proveedor_id)   REFERENCES proveedores(id),
  FOREIGN KEY (registrado_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE pacientes (
  id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ci     VARCHAR(20)  NOT NULL UNIQUE,
  nombre VARCHAR(120) NOT NULL,            -- RN-07: uso solo para trazabilidad y auditoria
  KEY idx_paciente_nombre (nombre)
) ENGINE=InnoDB;

CREATE TABLE profesionales (               -- medicos prescriptores
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id   INT UNSIGNED NULL UNIQUE,   -- si el profesional tambien usa el sistema
  nombre       VARCHAR(120) NOT NULL,
  matricula    VARCHAR(30)  NULL UNIQUE,
  especialidad VARCHAR(80)  NULL,
  activo       TINYINT(1)   NOT NULL DEFAULT 1,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- RECETAS (RF-05) - Figura 19: registrada -> validada -> atendida | cancelada
-- ---------------------------------------------------------------------
CREATE TABLE recetas (
  id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  paciente_id          INT UNSIGNED NOT NULL,
  profesional_id       INT UNSIGNED NOT NULL,
  servicio_id          SMALLINT UNSIGNED NOT NULL,
  registrada_por       INT UNSIGNED NOT NULL,     -- medico o farmacia (transcripcion en transicion)
  estado ENUM('registrada','validada','atendida','cancelada') NOT NULL DEFAULT 'registrada',
  motivo_cancelacion   VARCHAR(255) NULL,         -- RN-03: cancelar exige justificacion
  fecha_receta         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_receta_estado (estado, fecha_receta),
  CONSTRAINT ck_cancelacion CHECK (estado <> 'cancelada' OR motivo_cancelacion IS NOT NULL),
  FOREIGN KEY (paciente_id)    REFERENCES pacientes(id),
  FOREIGN KEY (profesional_id) REFERENCES profesionales(id),
  FOREIGN KEY (servicio_id)    REFERENCES servicios(id),
  FOREIGN KEY (registrada_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE receta_detalles (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  receta_id          INT UNSIGNED NOT NULL,
  medicamento_id     INT UNSIGNED NOT NULL,
  dosis              VARCHAR(120) NOT NULL,
  cantidad_prescrita INT UNSIGNED NOT NULL,
  CONSTRAINT ck_cant_prescrita CHECK (cantidad_prescrita > 0),
  KEY idx_rd_medicamento (medicamento_id),
  FOREIGN KEY (receta_id)      REFERENCES recetas(id) ON DELETE CASCADE,
  FOREIGN KEY (medicamento_id) REFERENCES medicamentos(id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- KARDEX: movimientos de stock, inmutables (RN-02, RN-04, RNF-06)
-- ---------------------------------------------------------------------
CREATE TABLE movimientos_stock (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lote_id          INT UNSIGNED NOT NULL,
  medicamento_id   INT UNSIGNED NOT NULL,         -- desnormalizado para reportes rapidos
  tipo ENUM('ingreso','dispensacion','ajuste_merma','baja_vencimiento','correccion') NOT NULL,
  servicio_id      SMALLINT UNSIGNED NOT NULL,    -- RN-02
  cantidad         INT UNSIGNED NOT NULL,
  signo            TINYINT      NOT NULL,         -- +1 entra, -1 sale
  saldo_lote       INT UNSIGNED NOT NULL,         -- saldo del lote despues del movimiento
  usuario_id       INT UNSIGNED NOT NULL,         -- RN-02: responsable
  fecha_hora       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,   -- la fija el servidor
  observacion      VARCHAR(255) NULL,
  KEY idx_mov_lote (lote_id, fecha_hora),
  KEY idx_mov_med  (medicamento_id, fecha_hora),
  KEY idx_mov_tipo (tipo, fecha_hora),
  CONSTRAINT ck_mov CHECK (cantidad > 0 AND signo IN (-1, 1)),
  FOREIGN KEY (lote_id)        REFERENCES lotes(id),
  FOREIGN KEY (medicamento_id) REFERENCES medicamentos(id),
  FOREIGN KEY (servicio_id)    REFERENCES servicios(id),
  FOREIGN KEY (usuario_id)     REFERENCES usuarios(id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- DISPENSACION (RF-06, RF-07, RN-03, RN-06) - FEFO con desvio auditado
-- ---------------------------------------------------------------------
CREATE TABLE dispensaciones (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  receta_id      INT UNSIGNED NOT NULL,           -- RN-03: no se dispensa sin receta
  dispensada_por INT UNSIGNED NOT NULL,
  fecha_hora     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  observacion    VARCHAR(255) NULL,
  KEY idx_disp_fecha (fecha_hora),
  FOREIGN KEY (receta_id)      REFERENCES recetas(id),
  FOREIGN KEY (dispensada_por) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE dispensacion_detalles (
  id                    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  dispensacion_id       INT UNSIGNED NOT NULL,
  receta_detalle_id     INT UNSIGNED NOT NULL,
  lote_id               INT UNSIGNED NOT NULL,     -- lote realmente entregado
  lote_sugerido_id      INT UNSIGNED NOT NULL,     -- lote propuesto por FEFO
  cantidad              INT UNSIGNED NOT NULL,
  movimiento_id         BIGINT UNSIGNED NOT NULL UNIQUE,  -- vinculo con el kardex
  justificacion_desvio  VARCHAR(255) NULL,         -- RN-06: obligatoria si lote <> sugerido
  CONSTRAINT ck_disp_cant CHECK (cantidad > 0),
  CONSTRAINT ck_desvio CHECK (lote_id = lote_sugerido_id OR justificacion_desvio IS NOT NULL),
  FOREIGN KEY (dispensacion_id)   REFERENCES dispensaciones(id) ON DELETE CASCADE,
  FOREIGN KEY (receta_detalle_id) REFERENCES receta_detalles(id),
  FOREIGN KEY (lote_id)           REFERENCES lotes(id),
  FOREIGN KEY (lote_sugerido_id)  REFERENCES lotes(id),
  FOREIGN KEY (movimiento_id)     REFERENCES movimientos_stock(id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- NOTAS DE AJUSTE (RF-10, RN-04, RN-13): correcciones trazables
-- ---------------------------------------------------------------------
CREATE TABLE notas_ajuste (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lote_id        INT UNSIGNED NOT NULL,
  tipo ENUM('merma','perdida','vencimiento','correccion') NOT NULL,
  cantidad       INT UNSIGNED NOT NULL,
  motivo         VARCHAR(255) NOT NULL,           -- RN-13: motivo obligatorio
  responsable_id INT UNSIGNED NOT NULL,           -- RN-13: responsable obligatorio
  aprobado_por   INT UNSIGNED NULL,               -- Administracion aprueba (Tabla 82)
  estado ENUM('pendiente','aprobada','rechazada') NOT NULL DEFAULT 'pendiente',
  movimiento_id  BIGINT UNSIGNED NULL UNIQUE,     -- se llena al aplicarse el ajuste
  fecha_hora     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_ajuste_cant CHECK (cantidad > 0),
  FOREIGN KEY (lote_id)        REFERENCES lotes(id),
  FOREIGN KEY (responsable_id) REFERENCES usuarios(id),
  FOREIGN KEY (aprobado_por)   REFERENCES usuarios(id),
  FOREIGN KEY (movimiento_id)  REFERENCES movimientos_stock(id)
) ENGINE=InnoDB;

-- =====================================================================
-- 4. ALERTAS Y CONFIGURACION (RF-08, RF-09, RN-09, RNF-08)
-- =====================================================================

CREATE TABLE alertas (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tipo ENUM('vencimiento_30','vencimiento_15','vencimiento_7','stock_critico','arqueo_pendiente') NOT NULL,
  medicamento_id INT UNSIGNED NOT NULL,
  lote_id        INT UNSIGNED NULL,               -- NULL en alertas de stock critico
  mensaje        VARCHAR(255) NOT NULL,
  generada_en    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atendida       TINYINT(1) NOT NULL DEFAULT 0,
  atendida_por   INT UNSIGNED NULL,
  atendida_en    DATETIME NULL,
  -- RN-09: no se repiten alertas identicas (mismo tipo, mismo lote)
  clave_unica    VARCHAR(80) AS (CONCAT(tipo, ':', medicamento_id, ':', COALESCE(lote_id, 0))) STORED,
  UNIQUE KEY uq_alerta (clave_unica, atendida),
  KEY idx_alertas_pend (atendida, generada_en),
  FOREIGN KEY (medicamento_id) REFERENCES medicamentos(id),
  FOREIGN KEY (lote_id)        REFERENCES lotes(id),
  FOREIGN KEY (atendida_por)   REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE configuracion (            -- umbrales y politicas sin tocar codigo (RNF-08)
  clave       VARCHAR(60)  PRIMARY KEY,
  valor       VARCHAR(100) NOT NULL,
  descripcion VARCHAR(150) NULL
) ENGINE=InnoDB;

-- =====================================================================
-- 5. ARQUEOS (RN-14, RF-10) - Post-MVP
-- =====================================================================

CREATE TABLE arqueos (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fecha_hora     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  responsable_id INT UNSIGNED NOT NULL,
  estado ENUM('abierto','cerrado') NOT NULL DEFAULT 'abierto',
  observacion    VARCHAR(255) NULL,
  FOREIGN KEY (responsable_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE arqueo_detalles (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  arqueo_id    INT UNSIGNED NOT NULL,
  lote_id      INT UNSIGNED NOT NULL,
  saldo_sistema INT UNSIGNED NOT NULL,
  saldo_fisico  INT UNSIGNED NOT NULL,
  diferencia    INT AS (CAST(saldo_fisico AS SIGNED) - CAST(saldo_sistema AS SIGNED)) STORED,
  UNIQUE KEY uq_arqueo_lote (arqueo_id, lote_id),
  FOREIGN KEY (arqueo_id) REFERENCES arqueos(id) ON DELETE CASCADE,
  FOREIGN KEY (lote_id)   REFERENCES lotes(id)
) ENGINE=InnoDB;

-- =====================================================================
-- 6. BITACORA DE AUDITORIA (RNF-06, RN-04, RN-12)
-- =====================================================================

CREATE TABLE bitacora (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id      INT UNSIGNED NULL,               -- NULL si el login fallo
  accion          VARCHAR(40)  NOT NULL,           -- login, logout, crear, editar, dispensar...
  entidad         VARCHAR(40)  NULL,
  entidad_id      BIGINT UNSIGNED NULL,
  datos_anteriores JSON NULL,
  datos_nuevos     JSON NULL,
  ip              VARCHAR(45)  NULL,
  fecha_hora      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_bit_usuario (usuario_id, fecha_hora),
  KEY idx_bit_entidad (entidad, entidad_id),
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

-- =====================================================================
-- 7. INMUTABILIDAD: kardex y bitacora no se editan ni se borran (RNF-06)
-- =====================================================================

CREATE TRIGGER trg_mov_no_update BEFORE UPDATE ON movimientos_stock
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Los movimientos de stock son inmutables (RN-04)';
CREATE TRIGGER trg_mov_no_delete BEFORE DELETE ON movimientos_stock
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Los movimientos de stock son inmutables (RN-04)';
CREATE TRIGGER trg_bit_no_update BEFORE UPDATE ON bitacora
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La bitacora es inmutable (RNF-06)';
CREATE TRIGGER trg_bit_no_delete BEFORE DELETE ON bitacora
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La bitacora es inmutable (RNF-06)';

-- RN-08: un lote vencido no puede dispensarse (ultima barrera en la BD)
DELIMITER $$
CREATE TRIGGER trg_no_dispensar_vencido BEFORE INSERT ON dispensacion_detalles
  FOR EACH ROW
  BEGIN
    DECLARE v_venc DATE;
    DECLARE v_estado VARCHAR(20);
    SELECT fecha_vencimiento, estado INTO v_venc, v_estado FROM lotes WHERE id = NEW.lote_id;
    IF v_venc < CURDATE() OR v_estado IN ('vencido','baja') THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Lote vencido o dado de baja: no puede dispensarse (RN-08)';
    END IF;
  END$$
DELIMITER ;

-- =====================================================================
-- 8. VISTAS (RF-04, RF-08, RF-09, RF-11)
-- =====================================================================

-- Stock disponible por medicamento (solo lotes no vencidos) y alerta de stock critico
CREATE VIEW v_stock_medicamento AS
SELECT m.id AS medicamento_id, m.codigo, m.nombre, m.concentracion, m.stock_minimo,
       COALESCE(SUM(CASE WHEN l.fecha_vencimiento >= CURDATE()
                          AND l.estado IN ('vigente','proximo_a_vencer')
                         THEN l.cantidad_actual END), 0) AS stock_disponible,
       (m.stock_minimo IS NOT NULL AND
        COALESCE(SUM(CASE WHEN l.fecha_vencimiento >= CURDATE()
                           AND l.estado IN ('vigente','proximo_a_vencer')
                          THEN l.cantidad_actual END), 0) <= m.stock_minimo) AS stock_critico
FROM medicamentos m
LEFT JOIN lotes l ON l.medicamento_id = m.id
WHERE m.activo = 1
GROUP BY m.id, m.codigo, m.nombre, m.concentracion, m.stock_minimo;

-- Lotes dispensables ordenados por FEFO (orden_fefo = 1 es el lote sugerido)
CREATE VIEW v_lotes_fefo AS
SELECT l.id AS lote_id, l.medicamento_id, l.numero_lote, l.fecha_vencimiento, l.cantidad_actual,
       DATEDIFF(l.fecha_vencimiento, CURDATE()) AS dias_para_vencer,
       ROW_NUMBER() OVER (PARTITION BY l.medicamento_id
                          ORDER BY l.fecha_vencimiento, l.id) AS orden_fefo
FROM lotes l
WHERE l.cantidad_actual > 0
  AND l.fecha_vencimiento >= CURDATE()
  AND l.estado IN ('vigente','proximo_a_vencer');

-- Lotes con horizonte de vencimiento 7 / 15 / 30 dias (RN-09; el limite se incluye)
CREATE VIEW v_vencimientos AS
SELECT l.id AS lote_id, m.id AS medicamento_id, m.nombre, l.numero_lote,
       l.fecha_vencimiento, l.cantidad_actual,
       DATEDIFF(l.fecha_vencimiento, CURDATE()) AS dias_para_vencer,
       CASE WHEN DATEDIFF(l.fecha_vencimiento, CURDATE()) <= 7  THEN 7
            WHEN DATEDIFF(l.fecha_vencimiento, CURDATE()) <= 15 THEN 15
            ELSE 30 END AS horizonte
FROM lotes l
JOIN medicamentos m ON m.id = l.medicamento_id
WHERE l.cantidad_actual > 0
  AND l.estado IN ('vigente','proximo_a_vencer')
  AND l.fecha_vencimiento >= CURDATE()
  AND DATEDIFF(l.fecha_vencimiento, CURDATE()) <= 30;

-- Medicamentos mas recetados / consumo (HU-16, HU-17)
CREATE VIEW v_consumo_medicamento AS
SELECT m.id AS medicamento_id, m.nombre, m.concentracion,
       SUM(dd.cantidad) AS total_dispensado,
       COUNT(DISTINCT d.receta_id) AS recetas_atendidas
FROM dispensacion_detalles dd
JOIN dispensaciones d ON d.id = dd.dispensacion_id
JOIN lotes l          ON l.id = dd.lote_id
JOIN medicamentos m   ON m.id = l.medicamento_id
GROUP BY m.id, m.nombre, m.concentracion;

-- =====================================================================
-- 9. DATOS INICIALES
-- =====================================================================

INSERT INTO roles (nombre, descripcion) VALUES
 ('Farmacia','Gestiona catalogo, lotes, dispensacion y ajustes'),
 ('Medico','Registra recetas'),
 ('Enfermeria','Consulta stock y vencimientos'),
 ('Administracion','Administra usuarios, aprueba ajustes y ve reportes'),
 ('Interno','Consulta stock y vencimientos');

INSERT INTO permisos (codigo, descripcion) VALUES
 ('catalogo.gestionar','Gestionar catalogo de medicamentos'),
 ('catalogo.consultar','Consultar catalogo de medicamentos'),
 ('lote.ingresar','Registrar ingreso de lote'),
 ('stock.consultar','Consultar stock y vencimientos'),
 ('receta.registrar','Registrar receta'),
 ('dispensar','Dispensar medicamentos'),
 ('ajuste.registrar','Ajustar merma y marcar vencidos'),
 ('ajuste.aprobar','Aprobar ajustes por merma'),
 ('reporte.ver','Ver reportes y bitacora'),
 ('usuarios.administrar','Administrar usuarios y roles');

-- Matriz de permisos (Tabla 82 del documento; a validar con la direccion del hospital)
INSERT INTO rol_permiso (rol_id, permiso_id)
SELECT r.id, p.id FROM roles r JOIN permisos p ON
 (r.nombre='Farmacia' AND p.codigo IN ('catalogo.gestionar','catalogo.consultar','lote.ingresar',
                                       'stock.consultar','dispensar','ajuste.registrar','reporte.ver'))
 OR (r.nombre='Medico' AND p.codigo IN ('stock.consultar','receta.registrar'))
 OR (r.nombre='Enfermeria' AND p.codigo IN ('stock.consultar'))
 OR (r.nombre='Administracion' AND p.codigo IN ('catalogo.consultar','stock.consultar','ajuste.aprobar',
                                                'reporte.ver','usuarios.administrar'))
 OR (r.nombre='Interno' AND p.codigo IN ('stock.consultar'));

INSERT INTO servicios (nombre) VALUES
 ('Farmacia'),('Consulta externa'),('Emergencias'),('Hospitalizacion'),('Quirofano');

INSERT INTO configuracion (clave, valor, descripcion) VALUES
 ('umbral_vencimiento_1','30','Dias para primera alerta de vencimiento'),
 ('umbral_vencimiento_2','15','Dias para segunda alerta de vencimiento'),
 ('umbral_vencimiento_3','7','Dias para tercera alerta de vencimiento'),
 ('sesion_minutos_inactividad','15','Caducidad de sesion por inactividad (RN-12)'),
 ('politica_rotacion','FEFO','Politica de rotacion de lotes');
