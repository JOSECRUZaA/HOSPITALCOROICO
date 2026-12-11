# Sistema de Control de Inventarios Farmacéuticos — MVP (Iteración 1)
**Hospital General de los Yungas de Coroico**

Aplicación web local con servidor Node.js integrado y base de datos local SQLite (sin dependencias externas), implementada fielmente a partir de `esquema_inventario_farmaceutico.sql` (RF-01..RF-11, RN-01..RN-14, RNF-01..RNF-08).

## Requisitos
- **Node.js 22+** (probado en Node.js v24.12.0; usa `node:sqlite`, `node:http` y `node:crypto` nativos).

## Cómo ejecutar el servidor local
1. Abrir una terminal en la carpeta del proyecto (`c:\programa farmacia`).
2. Iniciar el servidor:
   ```powershell
   npm start
   ```
3. Abrir en el navegador web local:
   - **http://localhost:3000**

Para reiniciar la base de datos de demostración en cualquier momento:
```powershell
npm run reset-db
```

Para ejecutar las pruebas automatizadas de reglas de negocio:
```powershell
npm test
```

## Credenciales de demostración (RBAC · Tabla 82)
La pantalla de inicio incluye botones de acceso rápido para probar los 5 roles durante la presentación:

| Rol | Usuario | Contraseña | Alcance en el MVP |
|---|---|---|---|
| Farmacia | `farmacia` | `Farmacia2026*` | Catálogo, ingreso de lotes, dispensación FEFO, ajustes, reportes (y recetas en transición) |
| Médico | `medico` | `Medico2026*` | Registro de recetas y consulta de stock |
| Administración | `admin` | `Admin2026*` | Aprobación de notas de ajuste, gestión de usuarios, servicios, parámetros y reportes |
| Enfermería | `enfermeria` | `Enfermeria2026*` | Consulta de stock, alertas y vencimientos |
| Interno | `interno` | `Interno2026*` | Consulta de stock y vencimientos |

## Reglas de negocio verificadas en el MVP
- **RN-01 / RN-11:** Identificación única de medicamentos y bloqueo de duplicados (`nombre + concentracion + forma_farmaceutica_id`).
- **RN-02 / RN-04 / RNF-06:** Kardex (`movimientos_stock`) y `bitacora` inmutables mediante triggers `BEFORE UPDATE` y `BEFORE DELETE`.
- **RN-03:** No se dispensa sin receta; cancelar una receta exige motivo obligatorio.
- **RN-05:** Saldos no negativos garantizados mediante `CHECK` y transacciones atómicas (`BEGIN IMMEDIATE`).
- **RN-06:** Asistente FEFO sugiere automáticamente el lote más próximo a vencer y exige justificación escrita si se elige otro lote.
- **RN-08:** Bloqueo de lotes vencidos o dados de baja en backend y mediante trigger SQL (`trg_no_dispensar_vencido`).
- **RN-09:** Generación automática de alertas (7, 15, 30 días y stock crítico) sin duplicar alertas activas.
- **RN-10 / RN-12:** Matriz de permisos almacenada en BD (`rol_permiso`), bloqueo de usuarios inactivos y caducidad de sesión configurable por inactividad (15 min por defecto).
- **RN-13:** Notas de ajuste con motivo obligatorio y flujo de aprobación por Administración.
- **RNF-08 / Puntos abiertos:** Desde **Administración** se pueden ajustar los umbrales de alerta, la lista de servicios hospitalarios y activar/desactivar el permiso transitorio `permitir_farmacia_registrar_receta`.

## Estructura del proyecto
- `database/esquema_inventario_farmaceutico.sql`: Esquema original MySQL 8.0+ / MariaDB.
- `src/db/schema.js`: Esquema SQLite equivalente (22 tablas, 4 vistas, 5 triggers).
- `src/db/seed.js`: Datos iniciales de demostración (usuarios, medicamentos, lotes FEFO/vencidos, recetas, alerta y ajuste pendiente).
- `src/services/authService.js`: Autenticación, hash `scrypt`, sesiones y RBAC.
- `src/services/inventoryService.js`: Lógica transaccional FEFO, Kardex, alertas y ajustes.
- `src/routes/api.js` y `src/server.js`: API REST y servidor web local.
- `public/`: Interfaz web (`index.html`, `styles.css`, `app.js`).
- `tests/mvp.test.js`: Pruebas automatizadas de reglas de negocio.
