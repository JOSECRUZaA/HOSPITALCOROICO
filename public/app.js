const state = {
  token: localStorage.getItem('farmacia_token') || '',
  usuario: null,
  timeoutMinutes: 15,
  catalogos: null,
  currentView: 'dashboard',
  reportTab: 'stock',
  badges: { alertas: 0, ajustes: 0, recetas: 0 },
};

const ICONS = {
  dashboard: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
  catalogo: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.5 20.5 19 12a4.95 4.95 0 1 0-7-7L3.5 13.5a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg>',
  lotes: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
  recetas: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M9 15h6"/><path d="M12 12v6"/></svg>',
  kardex: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
  ajustes: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  alertas: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  reportes: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h8"/></svg>',
  admin: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
};

// Visibilidad estricta según matriz de permisos (Tabla 82 / RN-10):
// Cada rol ve únicamente las opciones que realmente puede utilizar.
const NAV_ITEMS = [
  { id: 'dashboard', label: 'Inicio', subtitle: 'Resumen operativo, vencimientos y stock crítico', perms: ['stock.consultar'] },
  { id: 'catalogo', label: 'Medicamentos', subtitle: 'Catálogo institucional, presentaciones y stock mínimo', perms: ['catalogo.consultar', 'stock.consultar'] },
  { id: 'lotes', label: 'Lotes y Vencimientos', subtitle: 'Existencias por lote, fechas de vencimiento e ingresos', perms: ['stock.consultar'] },
  { id: 'recetas', label: 'Recetas y Dispensación', subtitle: 'Prescripciones médicas y entrega asistida por FEFO', perms: ['receta.registrar', 'dispensar'] },
  { id: 'kardex', label: 'Kardex', subtitle: 'Registro inmutable de entradas y salidas de inventario', perms: ['lote.ingresar', 'dispensar', 'ajuste.registrar', 'reporte.ver'] },
  { id: 'ajustes', label: 'Ajustes de Stock', subtitle: 'Solicitudes de merma, bajas por vencimiento y aprobaciones', perms: ['ajuste.registrar', 'ajuste.aprobar'] },
  { id: 'alertas', label: 'Alertas', subtitle: 'Vencimientos próximos (7/15/30 días) y reposición crítica', perms: ['stock.consultar'], badgeKey: 'alertas' },
  { id: 'reportes', label: 'Reportes y Auditoría', subtitle: 'Indicadores de consumo, exportación CSV y bitácora', perms: ['reporte.ver'] },
  { id: 'admin', label: 'Administración', subtitle: 'Usuarios, servicios hospitalarios, umbrales y permisos', perms: ['usuarios.administrar'] },
];

function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function hasPerm(...codes) {
  const perms = state.usuario?.permisos || [];
  return codes.some((c) => perms.includes(c));
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  const resp = await fetch(url, { ...options, headers });
  if (resp.status === 401) {
    const data = await resp.json().catch(() => ({}));
    logoutLocal();
    if (data.expired) showToast(data.error, 'error');
    throw new Error(data.error || 'Sesión expirada');
  }
  const contentType = resp.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Error en la operación');
    return data;
  }
  if (!resp.ok) throw new Error('Error en la operación');
  return resp;
}

function openModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
}

function badgeEstadoLote(estado) {
  const map = {
    vigente: ['badge-success', 'Vigente'],
    proximo_a_vencer: ['badge-warning', 'Próximo a vencer'],
    vencido: ['badge-danger', 'Vencido (bloqueado)'],
    baja: ['badge-neutral', 'Dado de baja'],
    agotado: ['badge-neutral', 'Agotado'],
  };
  const [cls, label] = map[estado] || ['badge-neutral', estado];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function badgeEstadoReceta(estado) {
  const map = {
    registrada: ['badge-info', 'Registrada'],
    validada: ['badge-warning', 'Validada'],
    atendida: ['badge-success', 'Atendida'],
    cancelada: ['badge-danger', 'Cancelada'],
  };
  const [cls, label] = map[estado] || ['badge-neutral', estado];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function badgeTipoAlerta(tipo) {
  const clockIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const calIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
  const boxIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="M12 11v6m-3-3 3 3 3-3"/></svg>';

  const map = {
    vencimiento_7: ['crit-7', clockIcon, 'Vencimiento urgente', 'Hasta 7 días'],
    vencimiento_15: ['warn-15', clockIcon, 'Próximo a vencer', 'Entre 8 y 15 días'],
    vencimiento_30: ['info-30', calIcon, 'Aviso preventivo', 'Entre 16 y 30 días'],
    stock_critico: ['stock-low', boxIcon, 'Stock bajo mínimo', 'Requiere reposición'],
    arqueo_pendiente: ['neutral', calIcon, 'Arqueo pendiente', 'Control de inventario'],
  };
  const [cls, icon, title, sub] = map[tipo] || ['neutral', calIcon, tipo, ''];
  return `
    <span class="alert-chip ${cls}">
      ${icon}
      <span class="alert-chip-text">
        <span class="alert-chip-title">${esc(title)}</span>
        ${sub ? `<span class="alert-chip-sub">${esc(sub)}</span>` : ''}
      </span>
    </span>
  `;
}

function logoutLocal() {
  state.token = '';
  state.usuario = null;
  state.currentView = 'dashboard';
  localStorage.removeItem('farmacia_token');
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
}

async function initSession() {
  if (!state.token) return;
  try {
    const me = await api('/api/auth/me');
    state.usuario = me.usuario;
    state.timeoutMinutes = me.timeoutMinutes;
    await enterApp();
  } catch {
    logoutLocal();
  }
}

async function enterApp() {
  state.catalogos = await api('/api/catalogos');
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('user-name').textContent = state.usuario.nombre_completo;
  document.getElementById('user-role').textContent = state.usuario.rol_nombre;
  document.getElementById('session-badge').textContent = `${state.timeoutMinutes} min`;

  const initials = state.usuario.nombre_completo
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
  document.getElementById('user-avatar').textContent = initials || 'U';

  state.currentView = 'dashboard';
  renderSidebar();
  await navigate(state.currentView);
}

function renderSidebar() {
  const nav = document.getElementById('sidebar-nav');
  const visible = NAV_ITEMS.filter((item) => hasPerm(...item.perms));
  if (!visible.some((i) => i.id === state.currentView)) {
    state.currentView = visible[0]?.id || 'dashboard';
  }

  nav.innerHTML = visible
    .map((item) => {
      const count = item.badgeKey ? state.badges[item.badgeKey] : 0;
      return `
        <button class="nav-item ${item.id === state.currentView ? 'active' : ''}" data-view="${item.id}">
          <span class="nav-item-left">
            ${ICONS[item.id] || ''}
            <span>${esc(item.label)}</span>
          </span>
          ${count > 0 ? `<span class="nav-pill">${count}</span>` : ''}
        </button>
      `;
    })
    .join('');

  nav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.view));
  });
}

async function navigate(viewId) {
  const meta = NAV_ITEMS.find((n) => n.id === viewId && hasPerm(...n.perms));
  if (!meta) {
    const fallback = NAV_ITEMS.find((n) => hasPerm(...n.perms));
    if (!fallback) return;
    viewId = fallback.id;
  }

  state.currentView = viewId;
  const activeMeta = NAV_ITEMS.find((n) => n.id === viewId) || NAV_ITEMS[0];
  document.getElementById('page-title').textContent = activeMeta.label;
  document.getElementById('page-subtitle').textContent = activeMeta.subtitle;
  renderSidebar();

  const main = document.getElementById('main-content');
  main.innerHTML = '<div class="card muted">Cargando módulo...</div>';

  try {
    if (viewId === 'dashboard') await renderDashboard(main);
    else if (viewId === 'catalogo') await renderCatalogo(main);
    else if (viewId === 'lotes') await renderLotes(main);
    else if (viewId === 'recetas') await renderRecetas(main);
    else if (viewId === 'kardex') await renderKardex(main);
    else if (viewId === 'ajustes') await renderAjustes(main);
    else if (viewId === 'alertas') await renderAlertas(main);
    else if (viewId === 'reportes') await renderReportes(main);
    else if (viewId === 'admin') await renderAdmin(main);
  } catch (err) {
    main.innerHTML = `<div class="alert-banner danger">${esc(err.message)}</div>`;
  }
}

// =========================================================================
// 1. INICIO
// =========================================================================
async function renderDashboard(container) {
  const data = await api('/api/dashboard');
  const r = data.resumen;
  state.badges.alertas = r.alertas_pendientes;
  renderSidebar();

  const canManageAlertas = hasPerm('lote.ingresar', 'dispensar', 'ajuste.registrar', 'ajuste.aprobar');

  container.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card primary clickable" onclick="navigate('catalogo')">
        <div class="kpi-head">
          <div class="kpi-label">Medicamentos activos</div>
          <div class="kpi-icon">${ICONS.catalogo}</div>
        </div>
        <div class="kpi-value">${r.total_medicamentos}</div>
        <div class="kpi-sub">En catálogo institucional</div>
      </div>

      <div class="kpi-card primary clickable" onclick="navigate('lotes')">
        <div class="kpi-head">
          <div class="kpi-label">Unidades disponibles</div>
          <div class="kpi-icon">${ICONS.lotes}</div>
        </div>
        <div class="kpi-value">${r.unidades_disponibles}</div>
        <div class="kpi-sub">En lotes vigentes</div>
      </div>

      <div class="kpi-card ${r.alertas_pendientes > 0 ? 'warning' : ''} clickable" onclick="navigate('alertas')">
        <div class="kpi-head">
          <div class="kpi-label">Alertas activas</div>
          <div class="kpi-icon">${ICONS.alertas}</div>
        </div>
        <div class="kpi-value">${r.alertas_pendientes}</div>
        <div class="kpi-sub">Requieren revisión</div>
      </div>

      <div class="kpi-card ${r.medicamentos_criticos > 0 ? 'danger' : ''} clickable" onclick="navigate('alertas')">
        <div class="kpi-head">
          <div class="kpi-label">Stock crítico</div>
          <div class="kpi-icon">${ICONS.kardex}</div>
        </div>
        <div class="kpi-value">${r.medicamentos_criticos}</div>
        <div class="kpi-sub">Bajo stock mínimo</div>
      </div>

      ${
        hasPerm('receta.registrar', 'dispensar')
          ? `<div class="kpi-card info clickable" onclick="navigate('recetas')">
              <div class="kpi-head">
                <div class="kpi-label">Recetas pendientes</div>
                <div class="kpi-icon">${ICONS.recetas}</div>
              </div>
              <div class="kpi-value">${r.recetas_pendientes}</div>
              <div class="kpi-sub">Listas para entrega</div>
            </div>`
          : ''
      }

      <div class="kpi-card ${r.lotes_vencidos_con_saldo > 0 ? 'danger' : ''} clickable" onclick="navigate('lotes')">
        <div class="kpi-head">
          <div class="kpi-label">Lotes vencidos</div>
          <div class="kpi-icon">${ICONS.lotes}</div>
        </div>
        <div class="kpi-value">${r.lotes_vencidos_con_saldo}</div>
        <div class="kpi-sub">Bloqueados para entrega</div>
      </div>
    </div>

    <div class="two-col">
      <div class="card">
        <div class="card-header">
          <h3>Próximos vencimientos (7 / 15 / 30 días)</h3>
          <button class="btn btn-outline btn-sm" onclick="navigate('lotes')">Ver lotes</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Medicamento</th><th>Lote</th><th>Vence</th><th>Días</th><th>Saldo</th></tr>
            </thead>
            <tbody>
              ${
                data.vencimientos.length === 0
                  ? '<tr><td colspan="5" class="muted">Sin lotes próximos a vencer.</td></tr>'
                  : data.vencimientos
                      .map(
                        (v) => `
                  <tr>
                    <td><strong>${esc(v.nombre)}</strong></td>
                    <td><code>${esc(v.numero_lote)}</code></td>
                    <td>${esc(v.fecha_vencimiento)}</td>
                    <td><span class="badge ${v.horizonte === 7 ? 'badge-danger' : v.horizonte === 15 ? 'badge-warning' : 'badge-info'}">${v.dias_para_vencer} d</span></td>
                    <td><strong>${v.cantidad_actual}</strong></td>
                  </tr>`
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3>Alertas prioritarias</h3>
          <button class="btn btn-outline btn-sm" onclick="navigate('alertas')">${canManageAlertas ? 'Gestionar alertas' : 'Ver todas'}</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Tipo</th><th>Detalle</th></tr></thead>
            <tbody>
              ${
                data.alertasRecientes.length === 0
                  ? '<tr><td colspan="2" class="muted">Sin alertas pendientes.</td></tr>'
                  : data.alertasRecientes
                      .map(
                        (a) => `
                  <tr>
                    <td>${badgeTipoAlerta(a.tipo)}</td>
                    <td>${esc(a.mensaje)}</td>
                  </tr>`
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="two-col">
      <div class="card">
        <div class="card-header"><h3>Medicamentos en stock crítico</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Código</th><th>Medicamento</th><th>Disponible</th><th>Mínimo</th></tr></thead>
            <tbody>
              ${
                data.stockCritico.length === 0
                  ? '<tr><td colspan="4" class="muted">Todos los medicamentos sobre el mínimo.</td></tr>'
                  : data.stockCritico
                      .map(
                        (s) => `
                  <tr>
                    <td><code>${esc(s.codigo)}</code></td>
                    <td><strong>${esc(s.nombre)}</strong> ${esc(s.concentracion)}</td>
                    <td><span class="badge badge-danger">${s.stock_disponible}</span></td>
                    <td>${s.stock_minimo}</td>
                  </tr>`
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Medicamentos con mayor consumo</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Medicamento</th><th>Total dispensado</th><th>Recetas</th></tr></thead>
            <tbody>
              ${
                data.topConsumo.length === 0
                  ? '<tr><td colspan="3" class="muted">Sin dispensaciones registradas.</td></tr>'
                  : data.topConsumo
                      .map(
                        (c) => `
                  <tr>
                    <td><strong>${esc(c.nombre)}</strong> ${esc(c.concentracion)}</td>
                    <td><strong>${c.total_dispensado}</strong></td>
                    <td>${c.recetas_atendidas}</td>
                  </tr>`
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// 2. MEDICAMENTOS
// =========================================================================
async function renderCatalogo(container) {
  const canEdit = hasPerm('catalogo.gestionar');
  const { items } = await api('/api/medicamentos');

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Catálogo institucional (${items.length})</h3>
        <div class="toolbar">
          <input type="text" id="cat-search" placeholder="Buscar por nombre, principio activo o código..." style="min-width:270px" />
          ${canEdit ? '<button id="btn-nuevo-med" class="btn btn-primary">+ Nuevo Medicamento</button>' : ''}
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Código</th><th>Medicamento</th><th>Principio Activo</th><th>Forma</th>
              <th>Disponible</th><th>Mínimo</th><th>Control</th>${canEdit ? '<th>Acción</th>' : ''}
            </tr>
          </thead>
          <tbody id="cat-tbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const renderRows = (list) => {
    document.getElementById('cat-tbody').innerHTML = list
      .map(
        (m) => `
      <tr>
        <td><code>${esc(m.codigo)}</code></td>
        <td><strong>${esc(m.nombre)}</strong><div class="muted">${esc(m.concentracion)} ${m.presentacion ? '· ' + esc(m.presentacion) : ''}</div></td>
        <td>${esc(m.principio_activo)}</td>
        <td>${esc(m.forma_farmaceutica)}</td>
        <td><span class="badge ${m.stock_critico ? 'badge-danger' : 'badge-success'}">${m.stock_disponible}</span></td>
        <td>${m.stock_minimo ?? '<span class="muted">Sin umbral</span>'}</td>
        <td>${m.es_control_especial ? '<span class="badge badge-warning">Especial</span>' : '<span class="muted">Normal</span>'}</td>
        ${
          canEdit
            ? `<td><button class="btn btn-outline btn-sm btn-edit-med" data-id="${m.id}">Editar</button></td>`
            : ''
        }
      </tr>
    `
      )
      .join('');

    if (canEdit) {
      document.querySelectorAll('.btn-edit-med').forEach((btn) => {
        btn.addEventListener('click', () => {
          const med = list.find((x) => x.id === Number(btn.dataset.id));
          openMedicamentoModal(med);
        });
      });
    }
  };

  renderRows(items);
  document.getElementById('cat-search').addEventListener('input', async (e) => {
    const q = e.target.value;
    const res = await api(`/api/medicamentos?q=${encodeURIComponent(q)}`);
    renderRows(res.items);
  });

  if (canEdit) {
    document.getElementById('btn-nuevo-med').addEventListener('click', () => openMedicamentoModal(null));
  }
}

function openMedicamentoModal(med) {
  const formasOpts = state.catalogos.formas
    .map((f) => `<option value="${f.id}" ${med?.forma_farmaceutica_id === f.id ? 'selected' : ''}>${esc(f.nombre)}</option>`)
    .join('');

  openModal(
    med ? `Editar ${med.nombre}` : 'Nuevo Medicamento',
    `
    <form id="med-form" class="form-stack">
      <div class="form-grid">
        <label>Código institucional *
          <input type="text" name="codigo" value="${esc(med?.codigo || '')}" ${med ? 'readonly' : 'required'} placeholder="Ej. MED-009" />
        </label>
        <label>Nombre del medicamento *
          <input type="text" name="nombre" value="${esc(med?.nombre || '')}" required />
        </label>
        <label>Principio activo *
          <input type="text" name="principio_activo" value="${esc(med?.principio_activo || '')}" required />
        </label>
        <label>Concentración *
          <input type="text" name="concentracion" value="${esc(med?.concentracion || '')}" required placeholder="Ej. 500 mg" />
        </label>
        <label>Forma farmacéutica *
          <select name="forma_farmaceutica_id" required>${formasOpts}</select>
        </label>
        <label>Presentación
          <input type="text" name="presentacion" value="${esc(med?.presentacion || '')}" placeholder="Ej. Caja x 20" />
        </label>
        <label>Laboratorio
          <input type="text" name="laboratorio" value="${esc(med?.laboratorio || '')}" />
        </label>
        <label>Stock mínimo (alerta)
          <input type="number" name="stock_minimo" min="0" value="${med?.stock_minimo ?? ''}" />
        </label>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" name="es_control_especial" ${med?.es_control_especial ? 'checked' : ''} />
        Medicamento de control especial
      </label>
      <div class="toolbar" style="justify-content:flex-end">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="btn btn-primary">Guardar</button>
      </div>
    </form>
  `
  );

  document.getElementById('med-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      codigo: fd.get('codigo'),
      nombre: fd.get('nombre'),
      principio_activo: fd.get('principio_activo'),
      concentracion: fd.get('concentracion'),
      forma_farmaceutica_id: Number(fd.get('forma_farmaceutica_id')),
      presentacion: fd.get('presentacion'),
      laboratorio: fd.get('laboratorio'),
      stock_minimo: fd.get('stock_minimo'),
      es_control_especial: fd.get('es_control_especial') === 'on',
    };
    try {
      if (med) await api(`/api/medicamentos/${med.id}`, { method: 'PUT', body: payload });
      else await api('/api/medicamentos', { method: 'POST', body: payload });
      closeModal();
      showToast('Medicamento guardado correctamente.', 'success');
      navigate('catalogo');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// =========================================================================
// 3. LOTES Y VENCIMIENTOS
// =========================================================================
async function renderLotes(container) {
  const canIngresar = hasPerm('lote.ingresar');
  const { items } = await api('/api/lotes');

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Existencias por Lote (${items.length})</h3>
        <div class="toolbar">
          <select id="lote-filter-estado">
            <option value="">Todos los estados</option>
            <option value="vigente">Vigente</option>
            <option value="proximo_a_vencer">Próximo a vencer</option>
            <option value="vencido">Vencido</option>
            <option value="agotado">Agotado</option>
            <option value="baja">Dado de baja</option>
          </select>
          <input type="text" id="lote-search" placeholder="Filtrar medicamento o lote..." />
          ${canIngresar ? '<button id="btn-nuevo-lote" class="btn btn-primary">+ Ingresar Lote</button>' : ''}
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Medicamento</th><th>N° Lote</th><th>Proveedor</th>
              <th>Vencimiento</th><th>Días</th><th>Inicial / Actual</th><th>Estado</th>
            </tr>
          </thead>
          <tbody id="lotes-tbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const loadRows = async () => {
    const estado = document.getElementById('lote-filter-estado').value;
    const q = document.getElementById('lote-search').value;
    const res = await api(`/api/lotes?estado=${encodeURIComponent(estado)}&q=${encodeURIComponent(q)}`);
    document.getElementById('lotes-tbody').innerHTML = res.items
      .map(
        (l) => `
      <tr>
        <td><strong>${esc(l.medicamento_nombre)}</strong><div class="muted">${esc(l.medicamento_codigo)} · ${esc(l.concentracion)}</div></td>
        <td><code>${esc(l.numero_lote)}</code></td>
        <td>${esc(l.proveedor_nombre || '—')}</td>
        <td>${esc(l.fecha_vencimiento)}</td>
        <td>${l.dias_para_vencer} d</td>
        <td>${l.cantidad_inicial} / <strong>${l.cantidad_actual}</strong></td>
        <td>${badgeEstadoLote(l.estado)}</td>
      </tr>
    `
      )
      .join('');
  };

  await loadRows();
  document.getElementById('lote-filter-estado').addEventListener('change', loadRows);
  document.getElementById('lote-search').addEventListener('input', loadRows);

  if (canIngresar) {
    document.getElementById('btn-nuevo-lote').addEventListener('click', openNuevoLoteModal);
  }
}

async function openNuevoLoteModal() {
  const { items: meds } = await api('/api/medicamentos');
  const medOpts = meds
    .filter((m) => m.activo === 1)
    .map((m) => `<option value="${m.id}">${esc(m.codigo)} - ${esc(m.nombre)} (${esc(m.concentracion)})</option>`)
    .join('');
  const provOpts = state.catalogos.proveedores.map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('');
  const servOpts = state.catalogos.servicios.map((s) => `<option value="${s.id}">${esc(s.nombre)}</option>`).join('');

  openModal(
    'Registrar Ingreso de Lote',
    `
    <form id="lote-form" class="form-stack">
      <div class="form-grid">
        <label>Medicamento *
          <select name="medicamento_id" required>${medOpts}</select>
        </label>
        <label>Proveedor
          <select name="proveedor_id"><option value="">Sin especificar</option>${provOpts}</select>
        </label>
        <label>Número de lote *
          <input type="text" name="numero_lote" required placeholder="Ej. LOTE-2026-09" />
        </label>
        <label>Fecha de vencimiento *
          <input type="date" name="fecha_vencimiento" required />
        </label>
        <label>Cantidad inicial *
          <input type="number" name="cantidad_inicial" min="1" required />
        </label>
        <label>Servicio receptor *
          <select name="servicio_id" required>${servOpts}</select>
        </label>
      </div>
      <label>Observación
        <input type="text" name="observacion" placeholder="Ej. Ingreso por compra CEASS" />
      </label>
      <div class="toolbar" style="justify-content:flex-end">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="btn btn-primary">Registrar ingreso</button>
      </div>
    </form>
  `
  );

  document.getElementById('lote-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('/api/lotes', {
        method: 'POST',
        body: {
          medicamento_id: Number(fd.get('medicamento_id')),
          proveedor_id: fd.get('proveedor_id') ? Number(fd.get('proveedor_id')) : null,
          numero_lote: fd.get('numero_lote'),
          fecha_vencimiento: fd.get('fecha_vencimiento'),
          cantidad_inicial: Number(fd.get('cantidad_inicial')),
          servicio_id: Number(fd.get('servicio_id')),
          observacion: fd.get('observacion'),
        },
      });
      closeModal();
      showToast('Lote ingresado y registrado en Kardex.', 'success');
      navigate('lotes');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// =========================================================================
// 4. RECETAS Y DISPENSACIÓN FEFO
// =========================================================================
async function renderRecetas(container) {
  const canRegistrar = hasPerm('receta.registrar');
  const canDispensar = hasPerm('dispensar');

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 id="recetas-title">Recetas Médicas</h3>
        <div class="toolbar">
          <select id="receta-filter-estado">
            <option value="">Todos los estados</option>
            <option value="registrada">Registrada</option>
            <option value="validada">Validada</option>
            <option value="atendida">Atendida</option>
            <option value="cancelada">Cancelada</option>
          </select>
          <input type="text" id="receta-search-paciente" placeholder="Buscar por paciente, CI o #..." style="min-width:235px" />
          ${canRegistrar ? '<button id="btn-nueva-receta" class="btn btn-primary">+ Nueva Receta</button>' : ''}
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th><th>Fecha</th><th>Paciente</th><th>Prescriptor / Servicio</th>
              <th>Medicamentos prescritos</th><th>Estado</th><th>Acciones</th>
            </tr>
          </thead>
          <tbody id="recetas-tbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const loadRows = async () => {
    const estado = document.getElementById('receta-filter-estado').value;
    const q = document.getElementById('receta-search-paciente').value;
    const { items } = await api(`/api/recetas?estado=${encodeURIComponent(estado)}&q=${encodeURIComponent(q)}`);
    document.getElementById('recetas-title').textContent = `Recetas Médicas (${items.length})`;
    document.getElementById('recetas-tbody').innerHTML =
      items.length === 0
        ? '<tr><td colspan="7" class="muted">No se encontraron recetas con ese criterio.</td></tr>'
        : items
            .map(
              (r) => `
            <tr>
              <td><strong>#${r.id}</strong></td>
              <td>${esc(r.fecha_receta)}</td>
              <td><strong>${esc(r.paciente_nombre)}</strong><div class="muted">CI: ${esc(r.paciente_ci)}</div></td>
              <td>${esc(r.profesional_nombre)}<div class="muted">${esc(r.servicio_nombre)}</div></td>
              <td>
                ${r.detalles
                  .map(
                    (d) => `
                  <div>• <strong>${esc(d.medicamento_nombre)}</strong> ${esc(d.concentracion)} — Cant: <strong>${d.cantidad_prescrita}</strong> <span class="muted">(Disp: ${d.stock_disponible})</span></div>`
                  )
                  .join('')}
                ${r.motivo_cancelacion ? `<div class="muted">Motivo cancelación: ${esc(r.motivo_cancelacion)}</div>` : ''}
              </td>
              <td>${badgeEstadoReceta(r.estado)}</td>
              <td>
                <div class="toolbar">
                  ${
                    canDispensar && (r.estado === 'registrada' || r.estado === 'validada')
                      ? `<button class="btn btn-primary btn-sm btn-dispensar" data-id="${r.id}">Dispensar</button>`
                      : ''
                  }
                  ${
                    (canRegistrar || canDispensar) && r.estado === 'registrada'
                      ? `<button class="btn btn-outline btn-sm btn-validar-receta" data-id="${r.id}">Validar</button>`
                      : ''
                  }
                  ${
                    (canRegistrar || canDispensar) && (r.estado === 'registrada' || r.estado === 'validada')
                      ? `<button class="btn btn-danger btn-sm btn-cancelar-receta" data-id="${r.id}">Cancelar</button>`
                      : ''
                  }
                </div>
              </td>
            </tr>
          `
            )
            .join('');

    document.querySelectorAll('.btn-validar-receta').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/recetas/${btn.dataset.id}/estado`, { method: 'PATCH', body: { estado: 'validada' } });
          showToast('Receta validada.', 'success');
          await loadRows();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
    document.querySelectorAll('.btn-cancelar-receta').forEach((btn) => {
      btn.addEventListener('click', () => openCancelarRecetaModal(btn.dataset.id));
    });
    document.querySelectorAll('.btn-dispensar').forEach((btn) => {
      btn.addEventListener('click', () => openDispensarModal(btn.dataset.id));
    });
  };

  await loadRows();
  document.getElementById('receta-filter-estado').addEventListener('change', loadRows);
  document.getElementById('receta-search-paciente').addEventListener('input', loadRows);

  if (canRegistrar) {
    document.getElementById('btn-nueva-receta').addEventListener('click', openNuevaRecetaModal);
  }
}

function openCancelarRecetaModal(recetaId) {
  openModal(
    `Cancelar Receta #${recetaId}`,
    `
    <form id="cancel-receta-form" class="form-stack">
      <div class="alert-banner warning">La regla RN-03 exige registrar una justificación obligatoria para cancelar una receta.</div>
      <label>Motivo de cancelación *
        <textarea name="motivo_cancelacion" rows="3" required placeholder="Ej. Cambio de esquema terapéutico por médico tratante"></textarea>
      </label>
      <div class="toolbar" style="justify-content:flex-end">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Volver</button>
        <button type="submit" class="btn btn-danger">Confirmar cancelación</button>
      </div>
    </form>
  `
  );
  document.getElementById('cancel-receta-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const motivo = new FormData(e.target).get('motivo_cancelacion');
    try {
      await api(`/api/recetas/${recetaId}/estado`, {
        method: 'PATCH',
        body: { estado: 'cancelada', motivo_cancelacion: motivo },
      });
      closeModal();
      showToast('Receta cancelada.', 'info');
      navigate('recetas');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function openNuevaRecetaModal() {
  const { items: meds } = await api('/api/medicamentos');
  const medOpts = meds
    .filter((m) => m.activo === 1)
    .map((m) => `<option value="${m.id}">${esc(m.nombre)} ${esc(m.concentracion)} (Disp: ${m.stock_disponible})</option>`)
    .join('');
  const pacOpts = state.catalogos.pacientes
    .map((p) => `<option value="${p.id}">${esc(p.nombre)} — CI ${esc(p.ci)}</option>`)
    .join('');
  const profOpts = state.catalogos.profesionales
    .map((p) => `<option value="${p.id}">${esc(p.nombre)} (${esc(p.especialidad || 'Médico')})</option>`)
    .join('');
  const servOpts = state.catalogos.servicios.map((s) => `<option value="${s.id}">${esc(s.nombre)}</option>`).join('');

  openModal(
    'Registrar Nueva Receta',
    `
    <form id="receta-form" class="form-stack">
      <div class="form-grid">
        <label>Paciente existente
          <select name="paciente_id" id="rec-pac-select">
            <option value="">-- Nuevo paciente --</option>
            ${pacOpts}
          </select>
        </label>
        <label>CI (si es nuevo)
          <input type="text" name="paciente_ci" id="rec-pac-ci" placeholder="Ej. 8899123 LP" />
        </label>
        <label>Nombre completo (si es nuevo)
          <input type="text" name="paciente_nombre" id="rec-pac-nombre" placeholder="Ej. Ana María Mamani" />
        </label>
        <label>Médico prescriptor *
          <select name="profesional_id" required>${profOpts}</select>
        </label>
        <label>Servicio solicitante *
          <select name="servicio_id" required>${servOpts}</select>
        </label>
      </div>
      <div>
        <div class="card-header" style="margin-bottom:8px">
          <strong>Medicamentos prescritos</strong>
          <button type="button" id="btn-add-med-row" class="btn btn-outline btn-sm">+ Agregar ítem</button>
        </div>
        <div id="receta-rows" class="form-stack"></div>
      </div>
      <label class="checkbox-row" style="padding-top:4px">
        <input type="checkbox" name="validar_inmediato" checked />
        Marcar como validada lista para dispensación
      </label>
      <div class="toolbar" style="justify-content:flex-end">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="btn btn-primary">Guardar Receta</button>
      </div>
    </form>
  `
  );

  const addRow = () => {
    const row = document.createElement('div');
    row.className = 'form-grid fefo-box';
    row.innerHTML = `
      <label>Medicamento *
        <select class="rd-med" required>${medOpts}</select>
      </label>
      <label>Dosis / Indicación *
        <input type="text" class="rd-dosis" required placeholder="Ej. 1 comp c/8h x 5 días" />
      </label>
      <label>Cantidad *
        <input type="number" class="rd-cant" min="1" value="10" required />
      </label>
    `;
    document.getElementById('receta-rows').appendChild(row);
  };
  addRow();
  document.getElementById('btn-add-med-row').addEventListener('click', addRow);

  document.getElementById('receta-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const detalles = [...document.querySelectorAll('#receta-rows > div')].map((r) => ({
      medicamento_id: Number(r.querySelector('.rd-med').value),
      dosis: r.querySelector('.rd-dosis').value,
      cantidad_prescrita: Number(r.querySelector('.rd-cant').value),
    }));
    try {
      await api('/api/recetas', {
        method: 'POST',
        body: {
          paciente_id: fd.get('paciente_id') ? Number(fd.get('paciente_id')) : null,
          paciente_ci: fd.get('paciente_ci'),
          paciente_nombre: fd.get('paciente_nombre'),
          profesional_id: Number(fd.get('profesional_id')),
          servicio_id: Number(fd.get('servicio_id')),
          validar_inmediato: fd.get('validar_inmediato') === 'on',
          detalles,
        },
      });
      closeModal();
      showToast('Receta registrada correctamente.', 'success');
      navigate('recetas');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function openDispensarModal(recetaId) {
  const preview = await api(`/api/recetas/${recetaId}/dispensacion-preview`);
  const { receta, detalles } = preview;

  const blocks = detalles
    .map((d) => {
      const sug = d.lote_sugerido;
      const allOptions = [
        ...d.lotes_disponibles.map(
          (l) =>
            `<option value="${l.lote_id}" ${l.lote_id === sug?.lote_id ? 'selected' : ''}>
              ${l.orden_fefo === 1 ? '★ [SUGERIDO FEFO] ' : ''}${esc(l.numero_lote)} | Vence: ${esc(l.fecha_vencimiento)} (${l.dias_para_vencer}d) | Saldo: ${l.cantidad_actual}
            </option>`
        ),
        ...d.lotes_bloqueados.map(
          (b) =>
            `<option value="${b.lote_id}">
              ⛔ [VENCIDO - BLOQUEO RN-08] ${esc(b.numero_lote)} | Venció: ${esc(b.fecha_vencimiento)} | Saldo: ${b.cantidad_actual}
            </option>`
        ),
      ].join('');

      return `
        <div class="fefo-box ${sug ? 'has-sugerido' : ''}" data-rd-id="${d.id}" data-sugerido-id="${sug?.lote_id || ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px">
            <div>
              <strong>${esc(d.nombre)} ${esc(d.concentracion)}</strong>
              <span class="muted">· Dosis: ${esc(d.dosis)}</span>
            </div>
            <span class="badge badge-info">Prescrito: ${d.cantidad_prescrita}</span>
          </div>
          ${
            d.lotes_disponibles.length === 0
              ? '<div class="alert-banner danger">No hay lotes vigentes disponibles para dispensar este medicamento.</div>'
              : `
                <div class="form-grid">
                  <label>Lote a entregar (FEFO) *
                    <select class="disp-lote-select">${allOptions}</select>
                  </label>
                  <label>Cantidad a dispensar *
                    <input type="number" class="disp-cant" min="1" value="${d.cantidad_prescrita}" required />
                  </label>
                </div>
                <div class="desvio-wrap hidden" style="margin-top:8px">
                  <label>Justificación de desvío FEFO (obligatoria por RN-06) *
                    <input type="text" class="disp-justificacion" placeholder="Ej. Lote sugerido reservado para emergencia" />
                  </label>
                </div>
              `
          }
          ${
            d.lotes_bloqueados.length > 0
              ? `<div class="muted" style="margin-top:6px">Nota: Hay ${d.lotes_bloqueados.length} lote(s) vencido(s). Si intenta seleccionarlo, el sistema bloqueará la entrega (RN-08).</div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  openModal(
    `Dispensación asistida (FEFO) — Receta #${receta.id}`,
    `
    <div class="alert-banner info">
      <strong>Paciente:</strong> ${esc(receta.paciente_nombre)} (CI: ${esc(receta.paciente_ci)}) ·
      <strong>Servicio:</strong> ${esc(receta.servicio_nombre)} ·
      <strong>Prescriptor:</strong> ${esc(receta.profesional_nombre)}
    </div>
    <form id="dispensar-form" class="form-stack">
      ${blocks}
      <label>Observación general
        <input type="text" id="disp-obs" placeholder="Opcional" />
      </label>
      <div class="toolbar" style="justify-content:flex-end">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="btn btn-primary">Confirmar Dispensación</button>
      </div>
    </form>
  `
  );

  document.querySelectorAll('#dispensar-form .fefo-box').forEach((box) => {
    const sel = box.querySelector('.disp-lote-select');
    const desvioWrap = box.querySelector('.desvio-wrap');
    if (!sel || !desvioWrap) return;
    const syncDesvio = () => {
      const sugId = box.dataset.sugeridoId;
      if (sugId && sel.value !== sugId) desvioWrap.classList.remove('hidden');
      else desvioWrap.classList.add('hidden');
    };
    sel.addEventListener('change', syncDesvio);
    syncDesvio();
  });

  document.getElementById('dispensar-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const items = [];
    for (const box of document.querySelectorAll('#dispensar-form .fefo-box')) {
      const sel = box.querySelector('.disp-lote-select');
      if (!sel) continue;
      items.push({
        receta_detalle_id: Number(box.dataset.rdId),
        lote_id: Number(sel.value),
        cantidad: Number(box.querySelector('.disp-cant').value),
        justificacion_desvio: box.querySelector('.disp-justificacion')?.value || null,
      });
    }
    try {
      await api(`/api/recetas/${receta.id}/dispensar`, {
        method: 'POST',
        body: { items, observacion: document.getElementById('disp-obs').value },
      });
      closeModal();
      showToast('Dispensación completada y Kardex actualizado.', 'success');
      navigate('recetas');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// =========================================================================
// 5. KARDEX
// =========================================================================
async function renderKardex(container) {
  const { items } = await api('/api/kardex');
  container.innerHTML = `
    <div class="alert-banner info">
      <strong>Inmutabilidad (RN-04):</strong> Los movimientos de stock quedan sellados en la base de datos y no pueden editarse ni eliminarse. Toda corrección se registra mediante nota de ajuste.
    </div>
    <div class="card">
      <div class="card-header">
        <h3>Kardex de Movimientos (${items.length})</h3>
        <div class="toolbar">
          <select id="kardex-tipo">
            <option value="">Todos los tipos</option>
            <option value="ingreso">Ingreso</option>
            <option value="dispensacion">Dispensación</option>
            <option value="ajuste_merma">Ajuste merma</option>
            <option value="baja_vencimiento">Baja vencimiento</option>
            <option value="correccion">Corrección</option>
          </select>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th><th>Fecha/Hora</th><th>Tipo</th><th>Medicamento</th><th>Lote</th>
              <th>Servicio</th><th>Cant.</th><th>Saldo Lote</th><th>Responsable</th><th>Observación</th>
            </tr>
          </thead>
          <tbody id="kardex-tbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const load = async () => {
    const tipo = document.getElementById('kardex-tipo').value;
    const res = await api(`/api/kardex?tipo=${encodeURIComponent(tipo)}`);
    document.getElementById('kardex-tbody').innerHTML = res.items
      .map(
        (m) => `
      <tr>
        <td>#${m.id}</td>
        <td>${esc(m.fecha_hora)}</td>
        <td><span class="badge ${m.signo > 0 ? 'badge-success' : 'badge-warning'}">${esc(m.tipo)}</span></td>
        <td><strong>${esc(m.medicamento_nombre)}</strong> ${esc(m.concentracion)}</td>
        <td><code>${esc(m.numero_lote)}</code></td>
        <td>${esc(m.servicio_nombre)}</td>
        <td><strong>${m.signo > 0 ? '+' : '-'}${m.cantidad}</strong></td>
        <td>${m.saldo_lote}</td>
        <td>${esc(m.usuario_nombre)}</td>
        <td class="muted">${esc(m.observacion)}</td>
      </tr>
    `
      )
      .join('');
  };
  await load();
  document.getElementById('kardex-tipo').addEventListener('change', load);
}

// =========================================================================
// 6. AJUSTES DE STOCK
// =========================================================================
async function renderAjustes(container) {
  const canSolicitar = hasPerm('ajuste.registrar');
  const canAprobar = hasPerm('ajuste.aprobar');
  const { items } = await api('/api/ajustes');

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Notas de Ajuste de Inventario (${items.length})</h3>
        ${canSolicitar ? '<button id="btn-nuevo-ajuste" class="btn btn-primary">+ Solicitar Ajuste / Baja</button>' : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th><th>Fecha</th><th>Medicamento / Lote</th><th>Tipo</th><th>Cant.</th>
              <th>Motivo</th><th>Responsable</th><th>Estado</th><th>Acción</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (a) => `
              <tr>
                <td>#${a.id}</td>
                <td>${esc(a.fecha_hora)}</td>
                <td><strong>${esc(a.medicamento_nombre)}</strong><div class="muted">Lote ${esc(a.numero_lote)} (Saldo: ${a.cantidad_actual})</div></td>
                <td>${esc(a.tipo)}</td>
                <td><strong>${a.cantidad}</strong></td>
                <td>${esc(a.motivo)}</td>
                <td>${esc(a.responsable_nombre)}${a.aprobado_por_nombre ? `<div class="muted">Resuelto por: ${esc(a.aprobado_por_nombre)}</div>` : ''}</td>
                <td><span class="badge ${a.estado === 'aprobada' ? 'badge-success' : a.estado === 'rechazada' ? 'badge-danger' : 'badge-warning'}">${esc(a.estado)}</span></td>
                <td>
                  ${
                    canAprobar && a.estado === 'pendiente'
                      ? `<div class="toolbar">
                           <button class="btn btn-success btn-sm btn-aprobar-aj" data-id="${a.id}">Aprobar</button>
                           <button class="btn btn-danger btn-sm btn-rechazar-aj" data-id="${a.id}">Rechazar</button>
                         </div>`
                      : a.movimiento_id
                        ? `<span class="muted">Kardex #${a.movimiento_id}</span>`
                        : '—'
                  }
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (canSolicitar) {
    document.getElementById('btn-nuevo-ajuste').addEventListener('click', openNuevoAjusteModal);
  }
  document.querySelectorAll('.btn-aprobar-aj').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/ajustes/${btn.dataset.id}/resolver`, { method: 'POST', body: { decision: 'aprobada' } });
        showToast('Ajuste aprobado y aplicado en Kardex.', 'success');
        navigate('ajustes');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
  document.querySelectorAll('.btn-rechazar-aj').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/ajustes/${btn.dataset.id}/resolver`, { method: 'POST', body: { decision: 'rechazada' } });
        showToast('Nota de ajuste rechazada.', 'info');
        navigate('ajustes');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

async function openNuevoAjusteModal() {
  const { items: lotes } = await api('/api/lotes');
  const lotOpts = lotes
    .filter((l) => l.cantidad_actual > 0 && l.estado !== 'baja')
    .map(
      (l) =>
        `<option value="${l.id}">${esc(l.medicamento_nombre)} | Lote ${esc(l.numero_lote)} | Saldo: ${l.cantidad_actual} (${esc(l.estado)})</option>`
    )
    .join('');

  openModal(
    'Solicitar Nota de Ajuste',
    `
    <form id="ajuste-form" class="form-stack">
      <div class="form-grid">
        <label>Lote afectado *
          <select name="lote_id" required>${lotOpts}</select>
        </label>
        <label>Tipo de ajuste *
          <select name="tipo" required>
            <option value="merma">Merma</option>
            <option value="perdida">Pérdida / Rotura</option>
            <option value="vencimiento">Baja por vencimiento</option>
            <option value="correccion">Corrección</option>
          </select>
        </label>
        <label>Cantidad *
          <input type="number" name="cantidad" min="1" required />
        </label>
      </div>
      <label>Motivo obligatorio (RN-13) *
        <textarea name="motivo" rows="3" required placeholder="Describa detalladamente la causa del ajuste"></textarea>
      </label>
      <div class="toolbar" style="justify-content:flex-end">
        <button type="button" class="btn btn-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="btn btn-primary">Enviar a Administración</button>
      </div>
    </form>
  `
  );

  document.getElementById('ajuste-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('/api/ajustes', {
        method: 'POST',
        body: {
          lote_id: Number(fd.get('lote_id')),
          tipo: fd.get('tipo'),
          cantidad: Number(fd.get('cantidad')),
          motivo: fd.get('motivo'),
        },
      });
      closeModal();
      showToast('Nota de ajuste registrada en estado pendiente.', 'success');
      navigate('ajustes');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// =========================================================================
// 7. ALERTAS
// =========================================================================
async function renderAlertas(container) {
  const canAtender = hasPerm('lote.ingresar', 'dispensar', 'ajuste.registrar', 'ajuste.aprobar');
  const { items } = await api('/api/alertas?todas=1');
  state.badges.alertas = items.filter((a) => !a.atendida).length;
  renderSidebar();

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Centro de Alertas (Vencimientos y Stock Crítico)</h3>
        <button id="btn-sync-alertas" class="btn btn-outline">Actualizar alertas ahora</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Tipo</th><th>Medicamento / Lote</th><th>Detalle</th><th>Generada</th><th>Estado</th>${canAtender ? '<th>Acción</th>' : ''}</tr>
          </thead>
          <tbody>
            ${items
              .map(
                (a) => `
              <tr>
                <td>${badgeTipoAlerta(a.tipo)}</td>
                <td><strong>${esc(a.medicamento_nombre)}</strong>${a.numero_lote ? `<div class="muted">Lote ${esc(a.numero_lote)}</div>` : ''}</td>
                <td>${esc(a.mensaje)}</td>
                <td>${esc(a.generada_en)}</td>
                <td>${a.atendida ? `<span class="badge badge-success">Atendida</span><div class="muted">${esc(a.atendida_por_nombre || '')}</div>` : '<span class="badge badge-warning">Pendiente</span>'}</td>
                ${
                  canAtender
                    ? `<td>${a.atendida ? '—' : `<button class="btn btn-primary btn-sm btn-atender-alerta" data-id="${a.id}">Marcar atendida</button>`}</td>`
                    : ''
                }
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('btn-sync-alertas').addEventListener('click', async () => {
    const res = await api('/api/alertas/sincronizar', { method: 'POST' });
    showToast(`Sincronización completa. Nuevas alertas: ${res.nuevasAlertas}`, 'info');
    navigate('alertas');
  });

  document.querySelectorAll('.btn-atender-alerta').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/alertas/${btn.dataset.id}/atender`, { method: 'POST' });
        showToast('Alerta marcada como atendida.', 'success');
        navigate('alertas');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

// =========================================================================
// 8. REPORTES Y AUDITORÍA
// =========================================================================
async function renderReportes(container) {
  const canBitacora = hasPerm('reporte.ver', 'usuarios.administrar');
  const [reps, bitRes] = await Promise.all([
    api('/api/reportes'),
    canBitacora ? api('/api/bitacora') : Promise.resolve({ items: [] }),
  ]);

  const TAB_TO_API = {
    stock: 'stock',
    venc: 'vencimientos',
    perdidas: 'perdidas',
    consumo: 'consumo',
    desvios: 'desvios',
    bitacora: 'bitacora',
  };
  const TAB_TITLES = {
    stock: 'Reporte de Stock Consolidado por Medicamento',
    venc: 'Reporte de Próximos Vencimientos (7 / 15 / 30 días)',
    perdidas: 'Reporte de Pérdidas por Vencimiento',
    consumo: 'Reporte de Consumo y Medicamentos Más Recetados',
    desvios: 'Reporte de Desvíos FEFO Auditados',
    bitacora: 'Bitácora de Auditoría del Sistema',
  };
  const activeTitle = TAB_TITLES[state.reportTab] || 'Reporte Operativo';
  const fechaActual = new Date().toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' });

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Reportes Operativos y Auditoría</h3>
        <div class="toolbar">
          <button class="btn btn-excel btn-sm" id="btn-dl-xlsx">Descargar Excel (.xlsx)</button>
          <button class="btn btn-pdf btn-sm" id="btn-dl-pdf">Descargar PDF</button>
          <button class="btn btn-outline btn-sm" id="btn-dl-xlsx-all" title="Descarga un libro Excel con todas las hojas operativas">Excel Completo</button>
          <button class="btn btn-primary btn-sm" onclick="window.print()">Imprimir</button>
        </div>
      </div>

      <div class="tabs">
        <button class="btn btn-sm ${state.reportTab === 'stock' ? 'btn-primary' : 'btn-outline'}" data-tab="stock">Stock consolidado</button>
        <button class="btn btn-sm ${state.reportTab === 'venc' ? 'btn-primary' : 'btn-outline'}" data-tab="venc">Próximos vencimientos</button>
        <button class="btn btn-sm ${state.reportTab === 'perdidas' ? 'btn-primary' : 'btn-outline'}" data-tab="perdidas">Pérdidas por vencimiento</button>
        <button class="btn btn-sm ${state.reportTab === 'consumo' ? 'btn-primary' : 'btn-outline'}" data-tab="consumo">Más recetados / Consumo</button>
        <button class="btn btn-sm ${state.reportTab === 'desvios' ? 'btn-primary' : 'btn-outline'}" data-tab="desvios">Desvíos FEFO</button>
        ${canBitacora ? `<button class="btn btn-sm ${state.reportTab === 'bitacora' ? 'btn-primary' : 'btn-outline'}" data-tab="bitacora">Bitácora de auditoría</button>` : ''}
      </div>

      <div class="print-report-header">
        <img src="/assets/logo-hospital.png" alt="Logo Hospital" class="print-report-logo" />
        <div class="print-report-meta">
          <div class="print-hosp">HOSPITAL GENERAL DE LOS YUNGAS — COROICO (2° NIVEL)</div>
          <div class="print-sys">Sistema de Control de Inventarios Farmacéuticos</div>
          <div class="print-title">${esc(activeTitle)}</div>
        </div>
        <div class="print-report-right">
          <div><strong>Fecha:</strong> ${esc(fechaActual)}</div>
          <div><strong>Responsable:</strong> ${esc(state.usuario?.nombre_completo || '')}</div>
          <div><strong>Rol:</strong> ${esc(state.usuario?.rol_nombre || '')}</div>
        </div>
      </div>

      <div id="rep-content" class="table-wrap"></div>
    </div>
  `;

  const downloadReport = async (tipo, formato) => {
    try {
      const resp = await fetch(`/api/reportes/exportar?tipo=${encodeURIComponent(tipo)}&formato=${encodeURIComponent(formato)}`, {
        headers: { Authorization: `Bearer ${state.token}` },
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || 'No se pudo generar el reporte.');
      }
      const disp = resp.headers.get('content-disposition') || '';
      const match = disp.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : `reporte_${tipo}.${formato}`;
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Reporte descargado: ${filename}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  document.getElementById('btn-dl-xlsx').addEventListener('click', () => {
    const tipo = TAB_TO_API[state.reportTab] || 'stock';
    downloadReport(tipo, 'xlsx');
  });
  document.getElementById('btn-dl-pdf').addEventListener('click', () => {
    const tipo = TAB_TO_API[state.reportTab] || 'stock';
    downloadReport(tipo, 'pdf');
  });
  document.getElementById('btn-dl-xlsx-all').addEventListener('click', () => {
    downloadReport('completo', 'xlsx');
  });

  const renderTab = () => {
    const el = document.getElementById('rep-content');
    if (state.reportTab === 'stock') {
      el.innerHTML = `<table><thead><tr><th>Código</th><th>Medicamento</th><th>Stock Disp.</th><th>Mínimo</th><th>Estado</th></tr></thead><tbody>${reps.stock
        .map(
          (s) =>
            `<tr><td><code>${esc(s.codigo)}</code></td><td>${esc(s.nombre)} ${esc(s.concentracion)}</td><td><strong>${s.stock_disponible}</strong></td><td>${s.stock_minimo ?? '—'}</td><td>${s.stock_critico ? '<span class="badge badge-danger">Crítico</span>' : '<span class="badge badge-success">Normal</span>'}</td></tr>`
        )
        .join('')}</tbody></table>`;
    } else if (state.reportTab === 'venc') {
      el.innerHTML = `<table><thead><tr><th>Medicamento</th><th>Lote</th><th>Vence</th><th>Días</th><th>Saldo</th><th>Horizonte</th></tr></thead><tbody>${reps.vencimientos
        .map(
          (v) =>
            `<tr><td>${esc(v.nombre)}</td><td><code>${esc(v.numero_lote)}</code></td><td>${esc(v.fecha_vencimiento)}</td><td>${v.dias_para_vencer}</td><td>${v.cantidad_actual}</td><td>${v.horizonte} días</td></tr>`
        )
        .join('')}</tbody></table>`;
    } else if (state.reportTab === 'perdidas') {
      const perdidas = reps.perdidasVencimiento || [];
      const totalUnidades = perdidas.reduce((acc, p) => acc + Number(p.cantidad_perdida || 0), 0);
      el.innerHTML = `
        <div class="alert-banner ${totalUnidades > 0 ? 'warning' : 'info'}">
          <strong>Total acumulado de unidades perdidas por vencimiento:</strong> ${totalUnidades} unidad(es) en ${perdidas.length} registro(s).
        </div>
        <table><thead><tr><th>Código</th><th>Medicamento</th><th>Lote</th><th>Vencimiento</th><th>Unidades perdidas</th><th>Origen</th><th>Fecha</th></tr></thead><tbody>${
          perdidas.length === 0
            ? '<tr><td colspan="7" class="muted">Sin pérdidas por vencimiento registradas.</td></tr>'
            : perdidas
                .map(
                  (p) =>
                    `<tr><td><code>${esc(p.medicamento_codigo)}</code></td><td><strong>${esc(p.medicamento_nombre)}</strong> ${esc(p.concentracion)}</td><td><code>${esc(p.numero_lote)}</code></td><td>${esc(p.fecha_vencimiento)}</td><td><span class="badge badge-danger">${p.cantidad_perdida}</span></td><td>${esc(p.origen)}</td><td>${esc(p.fecha_evento)}</td></tr>`
                )
                .join('')
        }</tbody></table>
      `;
    } else if (state.reportTab === 'consumo') {
      el.innerHTML = `<table><thead><tr><th>Medicamento</th><th>Total dispensado</th><th>Recetas atendidas</th></tr></thead><tbody>${reps.consumo
        .map(
          (c) =>
            `<tr><td>${esc(c.nombre)} ${esc(c.concentracion)}</td><td><strong>${c.total_dispensado}</strong></td><td>${c.recetas_atendidas}</td></tr>`
        )
        .join('')}</tbody></table>`;
    } else if (state.reportTab === 'desvios') {
      el.innerHTML = `<table><thead><tr><th>Fecha</th><th>Receta</th><th>Medicamento</th><th>Sugerido FEFO</th><th>Entregado</th><th>Cant.</th><th>Justificación</th></tr></thead><tbody>${
        reps.desvios.length === 0
          ? '<tr><td colspan="7" class="muted">Sin desvíos registrados aún.</td></tr>'
          : reps.desvios
              .map(
                (d) =>
                  `<tr><td>${esc(d.fecha_hora)}</td><td>#${d.receta_id}</td><td>${esc(d.medicamento_nombre)}</td><td><code>${esc(d.lote_sugerido)}</code></td><td><code>${esc(d.lote_entregado)}</code></td><td>${d.cantidad}</td><td>${esc(d.justificacion_desvio)}</td></tr>`
              )
              .join('')
      }</tbody></table>`;
    } else if (canBitacora) {
      el.innerHTML = `<table><thead><tr><th>ID</th><th>Fecha/Hora</th><th>Usuario</th><th>Acción</th><th>Entidad</th><th>Detalle</th></tr></thead><tbody>${bitRes.items
        .map(
          (b) =>
            `<tr><td>#${b.id}</td><td>${esc(b.fecha_hora)}</td><td>${esc(b.nombre_completo || b.username || 'Anónimo')}</td><td><span class="badge badge-neutral">${esc(b.accion)}</span></td><td>${esc(b.entidad || '—')} ${b.entidad_id ? '#' + b.entidad_id : ''}</td><td class="muted" style="max-width:340px;word-break:break-word">${esc(b.datos_nuevos || '')}</td></tr>`
        )
        .join('')}</tbody></table>`;
    }
  };

  renderTab();
  container.querySelectorAll('.tabs button').forEach((b) => {
    b.addEventListener('click', () => {
      state.reportTab = b.dataset.tab;
      renderReportes(container);
    });
  });
}

// =========================================================================
// 9. ADMINISTRACIÓN
// =========================================================================
async function renderAdmin(container) {
  const data = await api('/api/admin/overview');
  const rolOpts = data.roles.map((r) => `<option value="${r.id}">${esc(r.nombre)}</option>`).join('');

  container.innerHTML = `
    <div class="two-col">
      <div class="card">
        <div class="card-header">
          <h3>Usuarios del Sistema</h3>
          <button id="btn-nuevo-usuario" class="btn btn-primary btn-sm">+ Nuevo Usuario</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th>Acción</th></tr></thead>
            <tbody>
              ${data.usuarios
                .map(
                  (u) => `
                <tr>
                  <td><code>${esc(u.username)}</code></td>
                  <td>${esc(u.nombre_completo)}</td>
                  <td>
                    <select class="select-user-rol" data-id="${u.id}" ${u.id === state.usuario.id ? 'disabled title="No puede cambiar su propio rol en sesión"' : ''}>
                      ${data.roles.map((r) => `<option value="${r.id}" ${r.id === u.rol_id ? 'selected' : ''}>${esc(r.nombre)}</option>`).join('')}
                    </select>
                  </td>
                  <td>${u.activo ? '<span class="badge badge-success">Activo</span>' : '<span class="badge badge-danger">Inactivo</span>'}</td>
                  <td>
                    <button class="btn btn-outline btn-sm btn-toggle-user" data-id="${u.id}" data-activo="${u.activo}">
                      ${u.activo ? 'Desactivar' : 'Activar'}
                    </button>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3>Parámetros del Sistema</h3>
        </div>
        <form id="config-form" class="form-stack">
          ${data.configuracion
            .map(
              (c) => `
            <label>${esc(c.clave)} <span class="muted" style="font-weight:400">(${esc(c.descripcion || '')})</span>
              <input type="text" name="${esc(c.clave)}" value="${esc(c.valor)}" />
            </label>`
            )
            .join('')}
          <button type="submit" class="btn btn-primary">Guardar Parámetros</button>
        </form>
      </div>
    </div>

    <div class="two-col">
      <div class="card">
        <div class="card-header"><h3>Servicios Hospitalarios</h3></div>
        <form id="servicio-form" class="toolbar" style="margin-bottom:12px">
          <input type="text" name="nombre" placeholder="Ej. Pediatría" required />
          <button type="submit" class="btn btn-primary btn-sm">Agregar servicio</button>
        </form>
        <div class="toolbar">
          ${data.servicios.map((s) => `<span class="badge badge-info">${esc(s.nombre)}</span>`).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Matriz de Permisos (Tabla 82)</h3></div>
        <div class="table-wrap" style="max-height:260px">
          <table>
            <thead><tr><th>Rol</th><th>Permiso</th></tr></thead>
            <tbody>
              ${data.matriz.map((m) => `<tr><td><strong>${esc(m.rol)}</strong></td><td><code>${esc(m.permiso)}</code></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-nuevo-usuario').addEventListener('click', () => {
    openModal(
      'Crear Usuario',
      `
      <form id="user-form" class="form-stack">
        <label>Nombre completo *<input type="text" name="nombre_completo" required /></label>
        <label>Username *<input type="text" name="username" required /></label>
        <label>Contraseña (mín. 6 caracteres) *<input type="password" name="password" minlength="6" required /></label>
        <label>Rol *<select name="rol_id" required>${rolOpts}</select></label>
        <div class="toolbar" style="justify-content:flex-end">
          <button type="button" class="btn btn-outline" onclick="closeModal()">Cancelar</button>
          <button type="submit" class="btn btn-primary">Crear usuario</button>
        </div>
      </form>
    `
    );
    document.getElementById('user-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/admin/usuarios', {
          method: 'POST',
          body: {
            nombre_completo: fd.get('nombre_completo'),
            username: fd.get('username'),
            password: fd.get('password'),
            rol_id: Number(fd.get('rol_id')),
          },
        });
        closeModal();
        showToast('Usuario creado.', 'success');
        navigate('admin');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.querySelectorAll('.select-user-rol').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await api(`/api/admin/usuarios/${sel.dataset.id}`, {
          method: 'PATCH',
          body: { rol_id: Number(sel.value) },
        });
        showToast('Rol asignado correctamente.', 'success');
        navigate('admin');
      } catch (err) {
        showToast(err.message, 'error');
        navigate('admin');
      }
    });
  });

  document.querySelectorAll('.btn-toggle-user').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/admin/usuarios/${btn.dataset.id}`, {
          method: 'PATCH',
          body: { activo: btn.dataset.activo !== '1' },
        });
        showToast('Estado de usuario actualizado.', 'success');
        navigate('admin');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('config-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const config = {};
    for (const [k, v] of fd.entries()) config[k] = v;
    try {
      await api('/api/admin/configuracion', { method: 'PUT', body: { config } });
      showToast('Parámetros guardados y alertas recalculadas.', 'success');
      await enterApp();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('servicio-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('/api/admin/servicios', { method: 'POST', body: { nombre: fd.get('nombre') } });
      state.catalogos = await api('/api/catalogos');
      showToast('Servicio agregado.', 'success');
      navigate('admin');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// =========================================================================
// EVENTOS GLOBALES
// =========================================================================
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('login-username').value;
  const password = document.getElementById('login-password').value;
  try {
    const res = await api('/api/auth/login', { method: 'POST', body: { username, password } });
    state.token = res.token;
    state.usuario = res.usuario;
    state.timeoutMinutes = res.timeoutMinutes;
    localStorage.setItem('farmacia_token', res.token);
    await enterApp();
    showToast(`Bienvenido/a, ${res.usuario.nombre_completo}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.querySelectorAll('.demo-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('login-username').value = btn.dataset.user;
    document.getElementById('login-password').value = btn.dataset.pass;
    document.getElementById('login-form').requestSubmit();
  });
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  logoutLocal();
});

document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-backdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modal-backdrop') closeModal();
});

window.navigate = navigate;
window.closeModal = closeModal;

initSession();
