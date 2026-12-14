const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const HOSPITAL_NAME = 'HOSPITAL GENERAL DE LOS YUNGAS — COROICO (2° NIVEL)';
const SYSTEM_NAME = 'Sistema de Control de Inventarios Farmacéuticos';

// =========================================================================
// 1. UTILIDADES DE LOGOTIPO PNG (EXCEL + PDF)
// =========================================================================

let cachedLogoAssets = null;

function resolveLogoPath() {
  const candidates = [
    path.join(__dirname, '..', '..', 'public', 'assets', 'logo-hospital.png'),
    path.join(process.cwd(), 'public', 'assets', 'logo-hospital.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngRgbaToPdfRgb(pngBuffer, targetSize = 180) {
  if (!pngBuffer || pngBuffer.length < 33) return null;
  const sig = '89504e470d0a1a0a';
  if (pngBuffer.subarray(0, 8).toString('hex') !== sig) return null;

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];

  while (offset + 8 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > pngBuffer.length) break;

    if (type === 'IHDR') {
      width = pngBuffer.readUInt32BE(dataStart);
      height = pngBuffer.readUInt32BE(dataStart + 4);
      bitDepth = pngBuffer[dataStart + 8];
      colorType = pngBuffer[dataStart + 9];
      interlace = pngBuffer[dataStart + 12];
    } else if (type === 'IDAT') {
      idatChunks.push(pngBuffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4; // saltar CRC
  }

  if (!width || !height || bitDepth !== 8 || interlace !== 0 || ![2, 6].includes(colorType)) {
    return null;
  }

  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);

  let inPos = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[inPos++];
    const rowStart = y * stride;
    const prevRowStart = (y - 1) * stride;

    for (let x = 0; x < stride; x += 1) {
      const val = raw[inPos++];
      const a = x >= bpp ? pixels[rowStart + x - bpp] : 0;
      const b = y > 0 ? pixels[prevRowStart + x] : 0;
      const c = y > 0 && x >= bpp ? pixels[prevRowStart + x - bpp] : 0;

      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;

      pixels[rowStart + x] = recon;
    }
  }

  // Reducir con box-filter a targetSize x targetSize y componer alfa sobre blanco
  const outW = Math.min(targetSize, width);
  const outH = Math.min(targetSize, height);
  const rgbOut = Buffer.alloc(outW * outH * 3);

  for (let ty = 0; ty < outH; ty += 1) {
    const y0 = Math.floor((ty * height) / outH);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * height) / outH));
    for (let tx = 0; tx < outW; tx += 1) {
      const x0 = Math.floor((tx * width) / outW);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * width) / outW));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;

      for (let sy = y0; sy < y1; sy += 1) {
        const syBase = sy * stride;
        for (let sx = x0; sx < x1; sx += 1) {
          const pIdx = syBase + sx * bpp;
          const r = pixels[pIdx];
          const g = pixels[pIdx + 1];
          const b = pixels[pIdx + 2];
          if (bpp === 4) {
            const a = pixels[pIdx + 3] / 255;
            sumR += r * a + 255 * (1 - a);
            sumG += g * a + 255 * (1 - a);
            sumB += b * a + 255 * (1 - a);
          } else {
            sumR += r;
            sumG += g;
            sumB += b;
          }
          count += 1;
        }
      }

      const outIdx = (ty * outW + tx) * 3;
      rgbOut[outIdx] = Math.round(sumR / count);
      rgbOut[outIdx + 1] = Math.round(sumG / count);
      rgbOut[outIdx + 2] = Math.round(sumB / count);
    }
  }

  return {
    width: outW,
    height: outH,
    compressedRgb: zlib.deflateSync(rgbOut),
  };
}

function getLogoAssets() {
  if (cachedLogoAssets) return cachedLogoAssets;
  const logoPath = resolveLogoPath();
  if (!logoPath) {
    cachedLogoAssets = { rawPngBuffer: null, pdfLogoRgb: null };
    return cachedLogoAssets;
  }
  try {
    const rawPngBuffer = fs.readFileSync(logoPath);
    let pdfLogoRgb = null;
    try {
      pdfLogoRgb = decodePngRgbaToPdfRgb(rawPngBuffer, 180);
    } catch {
      pdfLogoRgb = null;
    }
    cachedLogoAssets = { rawPngBuffer, pdfLogoRgb };
  } catch {
    cachedLogoAssets = { rawPngBuffer: null, pdfLogoRgb: null };
  }
  return cachedLogoAssets;
}

// =========================================================================
// 2. CATALOGO UNIFICADO DE REPORTES
// =========================================================================

function normalizeReportType(tipo) {
  const clean = String(tipo || 'stock').trim().toLowerCase();
  if (clean === 'venc' || clean === 'vencimiento') return 'vencimientos';
  if (['stock', 'vencimientos', 'perdidas', 'consumo', 'desvios', 'bitacora', 'completo'].includes(clean)) {
    return clean;
  }
  return 'stock';
}

function formatNowLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sanitizeSheetName(name) {
  return String(name || 'Reporte')
    .replace(/[\\/*?:[\]]/g, ' ')
    .trim()
    .slice(0, 31) || 'Reporte';
}

function buildSingleSpec(tipo, reps, bitacora) {
  if (tipo === 'vencimientos') {
    const rows = (reps.vencimientos || []).map((v) => ({
      codigo_lote: v.numero_lote,
      nombre: v.nombre,
      fecha_vencimiento: v.fecha_vencimiento,
      dias_para_vencer: Number(v.dias_para_vencer ?? 0),
      cantidad_actual: Number(v.cantidad_actual ?? 0),
      horizonte: `Hasta ${v.horizonte} días`,
      _tone: Number(v.horizonte) <= 7 ? 'danger' : Number(v.horizonte) <= 15 ? 'warning' : null,
      _toneCol: 'horizonte',
    }));
    const totalSaldo = rows.reduce((s, r) => s + r.cantidad_actual, 0);
    const urgentes = rows.filter((r) => r.dias_para_vencer <= 7).length;
    return {
      sheetName: sanitizeSheetName('Próximos Vencimientos'),
      title: 'REPORTE DE PRÓXIMOS VENCIMIENTOS (HORIZONTE 7 / 15 / 30 DÍAS)',
      subtitle: 'Lotes con existencias vigentes próximos a caducar (RN-09)',
      summaryCards: [
        { label: 'Lotes en alerta', value: String(rows.length) },
        { label: 'Urgentes (<= 7 días)', value: String(urgentes) },
        { label: 'Unidades en riesgo', value: String(totalSaldo) },
      ],
      columns: [
        { key: 'nombre', label: 'Medicamento', width: 32, pdfWeight: 2.3, align: 'left', type: 'text' },
        { key: 'codigo_lote', label: 'N° Lote', width: 18, pdfWeight: 1.3, align: 'left', type: 'text' },
        { key: 'fecha_vencimiento', label: 'Vencimiento', width: 15, pdfWeight: 1.1, align: 'center', type: 'text' },
        { key: 'dias_para_vencer', label: 'Días rest.', width: 12, pdfWeight: 0.9, align: 'right', type: 'number' },
        { key: 'cantidad_actual', label: 'Saldo actual', width: 14, pdfWeight: 1.0, align: 'right', type: 'number' },
        { key: 'horizonte', label: 'Horizonte', width: 18, pdfWeight: 1.2, align: 'center', type: 'text' },
      ],
      rows,
      totalsRow: {
        nombre: `TOTAL (${rows.length} lotes)`,
        codigo_lote: '',
        fecha_vencimiento: '',
        dias_para_vencer: '',
        cantidad_actual: totalSaldo,
        horizonte: '',
      },
    };
  }

  if (tipo === 'perdidas') {
    const rows = (reps.perdidasVencimiento || []).map((p) => ({
      medicamento_codigo: p.medicamento_codigo,
      medicamento_nombre: `${p.medicamento_nombre} ${p.concentracion || ''}`.trim(),
      numero_lote: p.numero_lote,
      fecha_vencimiento: p.fecha_vencimiento,
      cantidad_perdida: Number(p.cantidad_perdida ?? 0),
      origen: p.origen,
      fecha_evento: p.fecha_evento,
      _tone: 'danger',
      _toneCol: 'cantidad_perdida',
    }));
    const totalPerdidas = rows.reduce((s, r) => s + r.cantidad_perdida, 0);
    return {
      sheetName: sanitizeSheetName('Pérdidas Vencimiento'),
      title: 'REPORTE DE PÉRDIDAS POR VENCIMIENTO',
      subtitle: 'Consolidado de lotes vencidos bloqueados en almacén y bajas ejecutadas en Kardex (HU-15)',
      summaryCards: [
        { label: 'Registros afectados', value: String(rows.length) },
        { label: 'Unidades perdidas', value: String(totalPerdidas) },
        { label: 'Regla aplicada', value: 'RN-08 / RN-13' },
      ],
      columns: [
        { key: 'medicamento_codigo', label: 'Código', width: 14, pdfWeight: 0.9, align: 'left', type: 'text' },
        { key: 'medicamento_nombre', label: 'Medicamento', width: 32, pdfWeight: 2.2, align: 'left', type: 'text' },
        { key: 'numero_lote', label: 'N° Lote', width: 18, pdfWeight: 1.2, align: 'left', type: 'text' },
        { key: 'fecha_vencimiento', label: 'Vencimiento', width: 14, pdfWeight: 1.0, align: 'center', type: 'text' },
        { key: 'cantidad_perdida', label: 'Unid. perdidas', width: 15, pdfWeight: 1.0, align: 'right', type: 'number' },
        { key: 'origen', label: 'Origen', width: 28, pdfWeight: 1.9, align: 'left', type: 'text' },
        { key: 'fecha_evento', label: 'Fecha evento', width: 19, pdfWeight: 1.3, align: 'center', type: 'text' },
      ],
      rows,
      totalsRow: {
        medicamento_codigo: 'TOTAL',
        medicamento_nombre: `${rows.length} registro(s)`,
        numero_lote: '',
        fecha_vencimiento: '',
        cantidad_perdida: totalPerdidas,
        origen: '',
        fecha_evento: '',
      },
    };
  }

  if (tipo === 'consumo') {
    const rows = (reps.consumo || []).map((c) => ({
      nombre: c.nombre,
      concentracion: c.concentracion,
      total_dispensado: Number(c.total_dispensado ?? 0),
      recetas_atendidas: Number(c.recetas_atendidas ?? 0),
      _tone: null,
      _toneCol: null,
    }));
    const totalDisp = rows.reduce((s, r) => s + r.total_dispensado, 0);
    const totalRec = rows.reduce((s, r) => s + r.recetas_atendidas, 0);
    return {
      sheetName: sanitizeSheetName('Consumo Medicamentos'),
      title: 'REPORTE DE CONSUMO Y MEDICAMENTOS MÁS RECETADOS',
      subtitle: 'Unidades dispensadas y recetas atendidas por medicamento (HU-16 / HU-17)',
      summaryCards: [
        { label: 'Medicamentos con consumo', value: String(rows.length) },
        { label: 'Total dispensado', value: String(totalDisp) },
        { label: 'Recetas contabilizadas', value: String(totalRec) },
      ],
      columns: [
        { key: 'nombre', label: 'Medicamento', width: 34, pdfWeight: 2.5, align: 'left', type: 'text' },
        { key: 'concentracion', label: 'Concentración', width: 18, pdfWeight: 1.3, align: 'left', type: 'text' },
        { key: 'total_dispensado', label: 'Total dispensado', width: 18, pdfWeight: 1.2, align: 'right', type: 'number' },
        { key: 'recetas_atendidas', label: 'Recetas atendidas', width: 18, pdfWeight: 1.2, align: 'right', type: 'number' },
      ],
      rows,
      totalsRow: {
        nombre: `TOTAL (${rows.length} ítems)`,
        concentracion: '',
        total_dispensado: totalDisp,
        recetas_atendidas: totalRec,
      },
    };
  }

  if (tipo === 'desvios') {
    const rows = (reps.desvios || []).map((d) => ({
      fecha_hora: d.fecha_hora,
      receta_id: `#${d.receta_id}`,
      medicamento_nombre: d.medicamento_nombre,
      lote_sugerido: d.lote_sugerido,
      lote_entregado: d.lote_entregado,
      cantidad: Number(d.cantidad ?? 0),
      justificacion_desvio: d.justificacion_desvio,
      dispensado_por: d.dispensado_por,
      _tone: 'warning',
      _toneCol: 'lote_entregado',
    }));
    const totalCant = rows.reduce((s, r) => s + r.cantidad, 0);
    return {
      sheetName: sanitizeSheetName('Desvíos FEFO'),
      title: 'REPORTE DE DESVÍOS FEFO AUDITADOS',
      subtitle: 'Dispensaciones con selección distinta al lote sugerido FEFO y su justificación (RN-06)',
      summaryCards: [
        { label: 'Desvíos registrados', value: String(rows.length) },
        { label: 'Unidades desviadas', value: String(totalCant) },
        { label: 'Control', value: 'Justificación obligatoria' },
      ],
      columns: [
        { key: 'fecha_hora', label: 'Fecha/Hora', width: 19, pdfWeight: 1.3, align: 'center', type: 'text' },
        { key: 'receta_id', label: 'Receta', width: 10, pdfWeight: 0.7, align: 'center', type: 'text' },
        { key: 'medicamento_nombre', label: 'Medicamento', width: 24, pdfWeight: 1.7, align: 'left', type: 'text' },
        { key: 'lote_sugerido', label: 'Sugerido FEFO', width: 16, pdfWeight: 1.1, align: 'left', type: 'text' },
        { key: 'lote_entregado', label: 'Lote entregado', width: 16, pdfWeight: 1.1, align: 'left', type: 'text' },
        { key: 'cantidad', label: 'Cant.', width: 9, pdfWeight: 0.7, align: 'right', type: 'number' },
        { key: 'justificacion_desvio', label: 'Justificación (RN-06)', width: 32, pdfWeight: 2.3, align: 'left', type: 'text' },
      ],
      rows,
      totalsRow: {
        fecha_hora: 'TOTAL',
        receta_id: `${rows.length}`,
        medicamento_nombre: '',
        lote_sugerido: '',
        lote_entregado: '',
        cantidad: totalCant,
        justificacion_desvio: '',
      },
    };
  }

  if (tipo === 'bitacora') {
    const rows = (bitacora || []).map((b) => ({
      id: Number(b.id),
      fecha_hora: b.fecha_hora,
      usuario: b.nombre_completo || b.username || 'Anónimo',
      rol_nombre: b.rol_nombre || '—',
      accion: b.accion,
      entidad: b.entidad ? `${b.entidad}${b.entidad_id ? ` #${b.entidad_id}` : ''}` : '—',
      detalle: b.datos_nuevos || '',
      _tone: null,
      _toneCol: null,
    }));
    return {
      sheetName: sanitizeSheetName('Bitácora Auditoría'),
      title: 'BITÁCORA DE AUDITORÍA DEL SISTEMA',
      subtitle: 'Registro cronológico inmutable de eventos y trazabilidad (RNF-06)',
      summaryCards: [
        { label: 'Eventos listados', value: String(rows.length) },
        { label: 'Integridad', value: 'Inmutable (Triggers)' },
        { label: 'Alcance', value: 'Últimos 250 eventos' },
      ],
      columns: [
        { key: 'id', label: 'ID', width: 8, pdfWeight: 0.55, align: 'right', type: 'number' },
        { key: 'fecha_hora', label: 'Fecha/Hora', width: 19, pdfWeight: 1.3, align: 'center', type: 'text' },
        { key: 'usuario', label: 'Usuario', width: 22, pdfWeight: 1.5, align: 'left', type: 'text' },
        { key: 'accion', label: 'Acción', width: 18, pdfWeight: 1.2, align: 'left', type: 'text' },
        { key: 'entidad', label: 'Entidad', width: 18, pdfWeight: 1.2, align: 'left', type: 'text' },
        { key: 'detalle', label: 'Detalle registrado', width: 42, pdfWeight: 2.8, align: 'left', type: 'text' },
      ],
      rows,
      totalsRow: null,
    };
  }

  // Default: 'stock'
  const rows = (reps.stock || []).map((s) => ({
    codigo: s.codigo,
    nombre: s.nombre,
    concentracion: s.concentracion,
    stock_disponible: Number(s.stock_disponible ?? 0),
    stock_minimo: s.stock_minimo === null || s.stock_minimo === undefined ? 'Sin umbral' : Number(s.stock_minimo),
    estado: s.stock_critico ? 'Crítico' : 'Normal',
    _tone: s.stock_critico ? 'danger' : 'success',
    _toneCol: 'estado',
  }));
  const totalUnidades = rows.reduce((s, r) => s + r.stock_disponible, 0);
  const criticos = rows.filter((r) => r.estado === 'Crítico').length;
  return {
    sheetName: sanitizeSheetName('Stock Consolidado'),
    title: 'REPORTE DE STOCK CONSOLIDADO POR MEDICAMENTO',
    subtitle: 'Existencias disponibles en lotes vigentes y detección de stock crítico (RF-04 / RF-09)',
    summaryCards: [
      { label: 'Medicamentos activos', value: String(rows.length) },
      { label: 'Unidades disponibles', value: String(totalUnidades) },
      { label: 'En stock crítico', value: String(criticos) },
    ],
    columns: [
      { key: 'codigo', label: 'Código', width: 14, pdfWeight: 0.9, align: 'left', type: 'text' },
      { key: 'nombre', label: 'Medicamento', width: 32, pdfWeight: 2.3, align: 'left', type: 'text' },
      { key: 'concentracion', label: 'Concentración', width: 18, pdfWeight: 1.2, align: 'left', type: 'text' },
      { key: 'stock_disponible', label: 'Stock disp.', width: 14, pdfWeight: 1.0, align: 'right', type: 'number' },
      { key: 'stock_minimo', label: 'Stock mín.', width: 14, pdfWeight: 1.0, align: 'right', type: 'numberOrText' },
      { key: 'estado', label: 'Estado', width: 14, pdfWeight: 1.0, align: 'center', type: 'text' },
    ],
    rows,
    totalsRow: {
      codigo: 'TOTAL',
      nombre: `${rows.length} medicamento(s)`,
      concentracion: '',
      stock_disponible: totalUnidades,
      stock_minimo: '',
      estado: criticos > 0 ? `${criticos} crítico(s)` : 'OK',
    },
  };
}

function buildReportSpec(tipo, reps, bitacora = [], meta = {}) {
  const normalized = normalizeReportType(tipo);
  const generatedAt = formatNowLocal();
  const baseMeta = {
    hospital: HOSPITAL_NAME,
    sistema: SYSTEM_NAME,
    generatedAt,
    usuario: meta.usuario || 'Sistema',
    rol: meta.rol || 'Farmacia',
  };

  if (normalized === 'completo') {
    const sheets = ['stock', 'vencimientos', 'perdidas', 'consumo', 'desvios'].map((t) =>
      buildSingleSpec(t, reps, bitacora)
    );
    return { tipo: normalized, meta: baseMeta, sheets };
  }

  return {
    tipo: normalized,
    meta: baseMeta,
    sheets: [buildSingleSpec(normalized, reps, bitacora)],
  };
}

// =========================================================================
// 3. GENERADOR EXCEL (.xlsx) OOXML + ZIP PURO
// =========================================================================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const crc = crc32(rawBuf);
    const useStore = Boolean(entry.store);
    const method = useStore ? 0 : 8;
    const compBuf = useStore ? rawBuf : zlib.deflateRawSync(rawBuf);

    // Local File Header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, compBuf);

    // Central Directory Header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function xmlEscape(val) {
  return String(val ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function colLetter(index1Based) {
  let n = index1Based;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildStylesXml() {
  // Indices de style xf (s="..."):
  // 0: Normal
  // 1: Titulo hospital (teal bold 13)
  // 2: Subtitulo sistema (slate italic 9.5)
  // 3: Titulo reporte (dark bold 11.5)
  // 4: Metadatos (muted 9)
  // 5: Cabecera tabla (fill #0F766E, texto blanco bold, centrado/alineado)
  // 6: Celda texto normal (borde fino)
  // 7: Celda texto cebra (fill #F8FAFC, borde fino)
  // 8: Celda numero normal (borde fino, derecha)
  // 9: Celda numero cebra (fill #F8FAFC, borde fino, derecha)
  // 10: Celda centrada normal
  // 11: Celda centrada cebra
  // 12: Alerta Danger (fill #FEE2E2, texto #991B1B bold)
  // 13: Alerta Warning (fill #FEF3C7, texto #92400E bold)
  // 14: Alerta Success (fill #DCFCE7, texto #166534 bold)
  // 15: Fila Totales texto (fill #E6F4F1, bold, borde teal)
  // 16: Fila Totales numero (fill #E6F4F1, bold, derecha, borde teal)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="7">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F766E"/><name val="Calibri"/></font>
    <font><i/><sz val="9.5"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="11.5"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF991B1B"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE6F4F1"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="medium"><color rgb="FF0F766E"/></top>
      <bottom style="medium"><color rgb="FF0F766E"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="17">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left" wrapText="1"/></xf>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="3" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="3" fontId="6" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
}

function makeCellXml(ref, value, styleIdx, isNumeric = false) {
  if (isNumeric && typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}" s="${styleIdx}"><v>${value}</v></c>`;
  }
  const text = value === null || value === undefined ? '' : String(value);
  return `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
}

function buildWorksheetXml(sheet, meta, hasLogo) {
  const numCols = Math.max(2, sheet.columns.length);
  const lastCol = colLetter(numCols);
  const colsXml = sheet.columns
    .map((c, idx) => {
      const width = idx === 0 && hasLogo ? Math.max(16, c.width) : c.width;
      return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
    })
    .join('');

  const rowsXml = [];
  // Filas 1-4: Membrete institucional (Col A reservada para el logotipo)
  const metaLine = `Generado: ${meta.generatedAt}   |   Responsable: ${meta.usuario} (${meta.rol})`;
  const headerRows = [
    { row: 1, ht: 24, text: meta.hospital, style: 1 },
    { row: 2, ht: 18, text: meta.sistema, style: 2 },
    { row: 3, ht: 22, text: sheet.title, style: 3 },
    { row: 4, ht: 17, text: `${sheet.subtitle}   |   ${metaLine}`, style: 4 },
  ];

  for (const hr of headerRows) {
    const cells = [makeCellXml(`B${hr.row}`, hr.text, hr.style, false)];
    for (let c = 3; c <= numCols; c += 1) {
      cells.push(`<c r="${colLetter(c)}${hr.row}" s="${hr.style}"/>`);
    }
    rowsXml.push(`<row r="${hr.row}" ht="${hr.ht}" customHeight="1">${cells.join('')}</row>`);
  }

  // Fila 5: espaciador
  rowsXml.push(`<row r="5" ht="10" customHeight="1"/>`);

  // Fila 6: Cabecera de tabla
  const headCells = sheet.columns
    .map((col, idx) => makeCellXml(`${colLetter(idx + 1)}6`, col.label, 5, false))
    .join('');
  rowsXml.push(`<row r="6" ht="24" customHeight="1">${headCells}</row>`);

  // Filas de datos desde fila 7
  let rowNum = 7;
  if (sheet.rows.length === 0) {
    const emptyCells = [makeCellXml('A7', 'Sin registros disponibles para este reporte.', 6, false)];
    for (let c = 2; c <= numCols; c += 1) {
      emptyCells.push(`<c r="${colLetter(c)}7" s="6"/>`);
    }
    rowsXml.push(`<row r="7" ht="20" customHeight="1">${emptyCells.join('')}</row>`);
    rowNum = 8;
  } else {
    for (let i = 0; i < sheet.rows.length; i += 1) {
      const r = sheet.rows[i];
      const zebra = i % 2 === 1;
      const cells = sheet.columns
        .map((col, idx) => {
          const val = r[col.key];
          const isNum = typeof val === 'number' && Number.isFinite(val);
          let style = zebra ? 7 : 6;
          if (isNum) style = zebra ? 9 : 8;
          else if (col.align === 'center') style = zebra ? 11 : 10;

          if (r._tone && r._toneCol === col.key) {
            if (r._tone === 'danger') style = 12;
            else if (r._tone === 'warning') style = 13;
            else if (r._tone === 'success') style = 14;
          }
          return makeCellXml(`${colLetter(idx + 1)}${rowNum}`, val, style, isNum);
        })
        .join('');
      rowsXml.push(`<row r="${rowNum}" ht="20" customHeight="1">${cells}</row>`);
      rowNum += 1;
    }
  }

  // Fila de totales (opcional)
  if (sheet.totalsRow) {
    const totCells = sheet.columns
      .map((col, idx) => {
        const val = sheet.totalsRow[col.key];
        const isNum = typeof val === 'number' && Number.isFinite(val);
        return makeCellXml(`${colLetter(idx + 1)}${rowNum}`, val, isNum ? 16 : 15, isNum);
      })
      .join('');
    rowsXml.push(`<row r="${rowNum}" ht="22" customHeight="1">${totCells}</row>`);
    rowNum += 1;
  }

  const lastDataRow = Math.max(6, rowNum - 1);
  const merges = [1, 2, 3, 4].map((r) => `<mergeCell ref="B${r}:${lastCol}${r}"/>`).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
           xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:${lastCol}${lastDataRow}"/>
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A7" sqref="A7"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  <autoFilter ref="A6:${lastCol}${lastDataRow}"/>
  <mergeCells count="4">${merges}</mergeCells>
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
  <pageSetup orientation="landscape" paperSize="1" fitToWidth="1" fitToHeight="0"/>
  ${hasLogo ? '<drawing r:id="rId1"/>' : ''}
</worksheet>`;
}

function buildDrawingXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
           xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
           xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <xdr:oneCellAnchor>
    <xdr:from>
      <xdr:col>0</xdr:col>
      <xdr:colOff>114300</xdr:colOff>
      <xdr:row>0</xdr:row>
      <xdr:rowOff>38100</xdr:rowOff>
    </xdr:from>
    <xdr:ext cx="876300" cy="876300"/>
    <xdr:pic>
      <xdr:nvPicPr>
        <xdr:cNvPr id="2" name="LogoHospitalCoroico"/>
        <xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>
      </xdr:nvPicPr>
      <xdr:blipFill>
        <a:blip r:embed="rId1"/>
        <a:stretch><a:fillRect/></a:stretch>
      </xdr:blipFill>
      <xdr:spPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="876300" cy="876300"/></a:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      </xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:oneCellAnchor>
</xdr:wsDr>`;
}

function buildXlsxReport(tipo, reps, bitacora = [], meta = {}) {
  const spec = buildReportSpec(tipo, reps, bitacora, meta);
  const { rawPngBuffer } = getLogoAssets();
  const hasLogo = Boolean(rawPngBuffer);

  const zipEntries = [];

  const sheetOverrides = spec.sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const drawingOverrides = hasLogo
    ? spec.sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`
        )
        .join('')
    : '';

  zipEntries.push({
    name: '[Content_Types].xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${drawingOverrides}
  ${sheetOverrides}
</Types>`,
  });

  zipEntries.push({
    name: '_rels/.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  });

  const sheetsTag = spec.sheets
    .map((s, i) => `<sheet name="${xmlEscape(s.sheetName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');

  zipEntries.push({
    name: 'xl/workbook.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetsTag}</sheets>
</workbook>`,
  });

  const wbRels = [
    ...spec.sheets.map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    ),
    `<Relationship Id="rId${spec.sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ].join('');

  zipEntries.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRels}
</Relationships>`,
  });

  zipEntries.push({ name: 'xl/styles.xml', data: buildStylesXml() });

  if (hasLogo) {
    zipEntries.push({ name: 'xl/media/logo.png', data: rawPngBuffer, store: true });
  }

  spec.sheets.forEach((sheet, idx) => {
    const num = idx + 1;
    zipEntries.push({
      name: `xl/worksheets/sheet${num}.xml`,
      data: buildWorksheetXml(sheet, spec.meta, hasLogo),
    });
    if (hasLogo) {
      zipEntries.push({ name: `xl/drawings/drawing${num}.xml`, data: buildDrawingXml() });
      zipEntries.push({
        name: `xl/drawings/_rels/drawing${num}.xml.rels`,
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/>
</Relationships>`,
      });
      zipEntries.push({
        name: `xl/worksheets/_rels/sheet${num}.xml.rels`,
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${num}.xml"/>
</Relationships>`,
      });
    }
  });

  return createZipBuffer(zipEntries);
}

// =========================================================================
// 4. GENERADOR PDF 1.4 BINARIO PURO
// =========================================================================

function encodePdfWinAnsi(text) {
  const normalized = String(text ?? '')
    .replaceAll('—', '\u0097')
    .replaceAll('–', '\u0096')
    .replaceAll('•', '\u0095')
    .replaceAll('≤', '<=')
    .replaceAll('≥', '>=');

  let out = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code === 40 || code === 41 || code === 92) {
      out += `\\${normalized[i]}`;
    } else if (code >= 32 && code <= 126) {
      out += normalized[i];
    } else if ((code >= 0xa0 && code <= 0xff) || code === 0x95 || code === 0x96 || code === 0x97) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += '?';
    }
  }
  return `(${out})`;
}

function fitPdfText(text, maxWidthPt, fontSize) {
  const str = String(text ?? '');
  const avgCharW = fontSize * 0.52;
  const maxChars = Math.max(3, Math.floor(maxWidthPt / avgCharW));
  if (str.length <= maxChars) return str;
  return `${str.slice(0, Math.max(1, maxChars - 3))}...`;
}

function pdfSetFillRgb(r, g, b) {
  return `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`;
}

function pdfSetStrokeRgb(r, g, b) {
  return `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} RG`;
}

function pdfText(fontKey, size, x, y, text, color = [15, 23, 42]) {
  return [
    'BT',
    `/${fontKey} ${size} Tf`,
    pdfSetFillRgb(color[0], color[1], color[2]),
    `1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm`,
    `${encodePdfWinAnsi(text)} Tj`,
    'ET',
  ].join('\n');
}

function pdfRect(x, y, w, h, fillRgb, strokeRgb = null, lineWidth = 0.6) {
  const cmds = [];
  if (fillRgb) cmds.push(pdfSetFillRgb(fillRgb[0], fillRgb[1], fillRgb[2]));
  if (strokeRgb) {
    cmds.push(`${lineWidth.toFixed(2)} w`);
    cmds.push(pdfSetStrokeRgb(strokeRgb[0], strokeRgb[1], strokeRgb[2]));
  }
  cmds.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fillRgb && strokeRgb ? 'B' : fillRgb ? 'f' : 'S'}`);
  return cmds.join('\n');
}

function buildPdfReport(tipo, reps, bitacora = [], meta = {}) {
  const effectiveType = normalizeReportType(tipo) === 'completo' ? 'stock' : normalizeReportType(tipo);
  const spec = buildReportSpec(effectiveType, reps, bitacora, meta);
  const sheet = spec.sheets[0];
  const { pdfLogoRgb } = getLogoAssets();

  const PAGE_W = 792;
  const PAGE_H = 612;
  const MARGIN = 36;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const FOOTER_Y = 26;
  const MIN_BODY_Y = 58;

  // Calcular anchos proporcionales de columna
  const totalWeight = sheet.columns.reduce((s, c) => s + (c.pdfWeight || 1), 0);
  const colWidths = sheet.columns.map((c) => ((c.pdfWeight || 1) / totalWeight) * CONTENT_W);
  const colXs = [];
  let cx = MARGIN;
  for (const w of colWidths) {
    colXs.push(cx);
    cx += w;
  }

  const pages = [];
  let cmds = [];
  let curY = PAGE_H - MARGIN;

  function drawHeader(isFirstPage) {
    curY = PAGE_H - MARGIN;
    const logoSize = 54;
    if (pdfLogoRgb) {
      cmds.push(`q\n${logoSize} 0 0 ${logoSize} ${MARGIN} ${curY - logoSize} cm\n/ImLogo Do\nQ`);
    }

    const textX = pdfLogoRgb ? MARGIN + logoSize + 14 : MARGIN;
    cmds.push(pdfText('F2', 13, textX, curY - 14, spec.meta.hospital, [15, 118, 110]));
    cmds.push(pdfText('F3', 9, textX, curY - 27, spec.meta.sistema, [71, 85, 105]));
    cmds.push(pdfText('F2', 11.5, textX, curY - 43, sheet.title, [15, 23, 42]));
    cmds.push(pdfText('F1', 8.2, textX, curY - 55, fitPdfText(sheet.subtitle, 430, 8.2), [100, 116, 139]));

    // Metadatos alineados a la derecha
    const metaX = PAGE_W - MARGIN - 190;
    cmds.push(pdfText('F2', 8.2, metaX, curY - 14, `Fecha: ${spec.meta.generatedAt}`, [51, 65, 85]));
    cmds.push(pdfText('F1', 8.2, metaX, curY - 26, fitPdfText(`Generado por: ${spec.meta.usuario}`, 190, 8.2), [51, 65, 85]));
    cmds.push(pdfText('F1', 8.2, metaX, curY - 38, `Rol: ${spec.meta.rol}`, [15, 118, 110]));

    curY -= 66;
    // Linea divisoria teal
    cmds.push(pdfSetStrokeRgb(15, 118, 110));
    cmds.push('1.4 w');
    cmds.push(`${MARGIN} ${curY} m ${PAGE_W - MARGIN} ${curY} l S`);
    curY -= 14;

    if (isFirstPage && sheet.summaryCards?.length) {
      const cardGap = 10;
      const n = sheet.summaryCards.length;
      const cardW = (CONTENT_W - cardGap * (n - 1)) / n;
      const cardH = 38;
      sheet.summaryCards.forEach((card, i) => {
        const kx = MARGIN + i * (cardW + cardGap);
        const ky = curY - cardH;
        cmds.push(pdfRect(kx, ky, cardW, cardH, [248, 250, 252], [203, 213, 225], 0.7));
        cmds.push(pdfRect(kx, ky + cardH - 3, cardW, 3, [15, 118, 110], null));
        cmds.push(pdfText('F1', 8, kx + 10, ky + 23, card.label, [100, 116, 139]));
        cmds.push(pdfText('F2', 12, kx + 10, ky + 8, fitPdfText(card.value, cardW - 20, 12), [15, 23, 42]));
      });
      curY -= cardH + 14;
    }
  }

  function drawTableHeader() {
    const headH = 22;
    cmds.push(pdfRect(MARGIN, curY - headH, CONTENT_W, headH, [15, 118, 110], [15, 118, 110], 0.6));
    sheet.columns.forEach((col, i) => {
      const label = fitPdfText(col.label, colWidths[i] - 10, 8.5);
      cmds.push(pdfText('F2', 8.5, colXs[i] + 5, curY - 14.5, label, [255, 255, 255]));
    });
    curY -= headH;
  }

  function newPage() {
    pages.push(cmds);
    cmds = [];
    drawHeader(false);
    drawTableHeader();
  }

  drawHeader(true);
  drawTableHeader();

  const ROW_H = 19;
  if (sheet.rows.length === 0) {
    cmds.push(pdfRect(MARGIN, curY - ROW_H, CONTENT_W, ROW_H, [255, 255, 255], [203, 213, 225], 0.5));
    cmds.push(pdfText('F3', 8.5, MARGIN + 8, curY - 13, 'Sin registros disponibles para este reporte.', [100, 116, 139]));
    curY -= ROW_H;
  } else {
    sheet.rows.forEach((row, idx) => {
      if (curY - ROW_H < MIN_BODY_Y) {
        newPage();
      }
      const bg = idx % 2 === 1 ? [248, 250, 252] : [255, 255, 255];
      cmds.push(pdfRect(MARGIN, curY - ROW_H, CONTENT_W, ROW_H, bg, [203, 213, 225], 0.45));

      sheet.columns.forEach((col, cIdx) => {
        const w = colWidths[cIdx];
        const x = colXs[cIdx];
        let cellColor = [15, 23, 42];
        let font = 'F1';

        if (row._tone && row._toneCol === col.key) {
          let toneBg = null;
          if (row._tone === 'danger') {
            toneBg = [254, 226, 226];
            cellColor = [153, 27, 27];
            font = 'F2';
          } else if (row._tone === 'warning') {
            toneBg = [254, 243, 199];
            cellColor = [146, 64, 14];
            font = 'F2';
          } else if (row._tone === 'success') {
            toneBg = [220, 252, 231];
            cellColor = [22, 101, 52];
            font = 'F2';
          }
          if (toneBg) {
            cmds.push(pdfRect(x + 0.5, curY - ROW_H + 0.5, w - 1, ROW_H - 1, toneBg, null));
          }
        }

        const rawStr = row[col.key] === null || row[col.key] === undefined ? '' : String(row[col.key]);
        const txt = fitPdfText(rawStr, w - 10, 8.2);
        let drawX = x + 5;
        if (col.align === 'right') {
          const estW = txt.length * 8.2 * 0.52;
          drawX = Math.max(x + 4, x + w - 6 - estW);
        } else if (col.align === 'center') {
          const estW = txt.length * 8.2 * 0.52;
          drawX = Math.max(x + 4, x + (w - estW) / 2);
        }
        cmds.push(pdfText(font, 8.2, drawX, curY - 12.8, txt, cellColor));
      });
      curY -= ROW_H;
    });
  }

  // Fila de totales si aplica
  if (sheet.totalsRow) {
    if (curY - 22 < MIN_BODY_Y) newPage();
    const totH = 21;
    cmds.push(pdfRect(MARGIN, curY - totH, CONTENT_W, totH, [230, 244, 241], [15, 118, 110], 0.8));
    sheet.columns.forEach((col, cIdx) => {
      const w = colWidths[cIdx];
      const x = colXs[cIdx];
      const val = sheet.totalsRow[col.key];
      const txt = fitPdfText(val === null || val === undefined ? '' : String(val), w - 10, 8.5);
      let drawX = x + 5;
      if (col.align === 'right') {
        const estW = txt.length * 8.5 * 0.54;
        drawX = Math.max(x + 4, x + w - 6 - estW);
      }
      cmds.push(pdfText('F2', 8.5, drawX, curY - 14, txt, [15, 23, 42]));
    });
    curY -= totH;
  }

  // Bloque de firmas al pie de la ultima pagina
  if (curY - 72 < MIN_BODY_Y) {
    pages.push(cmds);
    cmds = [];
    drawHeader(false);
  }
  const sigY = Math.max(FOOTER_Y + 38, curY - 56);
  const sigW = 190;
  const sig1X = MARGIN + 70;
  const sig2X = PAGE_W - MARGIN - 70 - sigW;
  cmds.push(pdfSetStrokeRgb(100, 116, 139));
  cmds.push('0.7 w');
  cmds.push(`${sig1X} ${sigY} m ${sig1X + sigW} ${sigY} l S`);
  cmds.push(`${sig2X} ${sigY} m ${sig2X + sigW} ${sigY} l S`);
  cmds.push(pdfText('F2', 8.2, sig1X + 35, sigY - 12, 'Responsable de Farmacia', [51, 65, 85]));
  cmds.push(pdfText('F2', 8.2, sig2X + 18, sigY - 12, 'V°B° Administración / Dirección', [51, 65, 85]));

  pages.push(cmds);

  // Pie de pagina en todas las paginas
  const totalPages = pages.length;
  pages.forEach((pCmds, idx) => {
    pCmds.push(pdfSetStrokeRgb(203, 213, 225));
    pCmds.push('0.5 w');
    pCmds.push(`${MARGIN} ${FOOTER_Y + 12} m ${PAGE_W - MARGIN} ${FOOTER_Y + 12} l S`);
    pCmds.push(pdfText('F1', 7.5, MARGIN, FOOTER_Y, `${spec.meta.hospital} · ${spec.meta.sistema}`, [100, 116, 139]));
    pCmds.push(pdfText('F2', 7.5, PAGE_W - MARGIN - 65, FOOTER_Y, `Página ${idx + 1} de ${totalPages}`, [71, 85, 105]));
  });

  // Ensamblar objetos PDF 1.4
  const objects = [];
  const addObj = (bodyBufOrStr) => {
    const num = objects.length + 1;
    const buf = Buffer.isBuffer(bodyBufOrStr) ? bodyBufOrStr : Buffer.from(bodyBufOrStr, 'binary');
    objects.push({ num, buf });
    return num;
  };

  // Fuentes (1, 2, 3)
  const f1 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');

  // Logo XObject opcional (4)
  let logoObjNum = null;
  if (pdfLogoRgb) {
    const dict = Buffer.from(
      `<< /Type /XObject /Subtype /Image /Width ${pdfLogoRgb.width} /Height ${pdfLogoRgb.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${pdfLogoRgb.compressedRgb.length} >>\nstream\n`,
      'ascii'
    );
    const endStream = Buffer.from('\nendstream', 'ascii');
    logoObjNum = addObj(Buffer.concat([dict, pdfLogoRgb.compressedRgb, endStream]));
  }

  // Pages container placeholder (5 o 4)
  const pagesObjIndex = objects.length;
  const pagesObjNum = addObj(''); // se rellena luego

  const resourcesStr = `<< /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >>${logoObjNum ? ` /XObject << /ImLogo ${logoObjNum} 0 R >>` : ''} >>`;

  const pageRefs = [];
  for (const pCmds of pages) {
    const streamStr = pCmds.join('\n');
    const streamLen = Buffer.byteLength(streamStr, 'binary');
    const contentNum = addObj(`<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream`);
    const pageNum = addObj(
      `<< /Type /Page /Parent ${pagesObjNum} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources ${resourcesStr} /Contents ${contentNum} 0 R >>`
    );
    pageRefs.push(`${pageNum} 0 R`);
  }

  objects[pagesObjIndex].buf = Buffer.from(
    `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pageRefs.length} >>`,
    'ascii'
  );

  const catalogNum = addObj(`<< /Type /Catalog /Pages ${pagesObjNum} 0 R >>`);

  // Escribir PDF con offsets exactos para xref
  const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')];
  let byteOffset = chunks[0].length;
  const offsets = [0]; // obj 0 libre

  for (const obj of objects) {
    offsets.push(byteOffset);
    const head = Buffer.from(`${obj.num} 0 obj\n`, 'ascii');
    const tail = Buffer.from('\nendobj\n', 'ascii');
    chunks.push(head, obj.buf, tail);
    byteOffset += head.length + obj.buf.length + tail.length;
  }

  const xrefStart = byteOffset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i < offsets.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'ascii'));

  return Buffer.concat(chunks);
}

module.exports = {
  buildXlsxReport,
  buildPdfReport,
  buildReportSpec,
  normalizeReportType,
};
