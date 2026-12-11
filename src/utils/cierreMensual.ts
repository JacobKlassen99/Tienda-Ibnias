import { CierreEstado, CierreMensual, HistorialPostCierreItem } from '../types';
import { MONTH_NAMES_ES } from './adminFormat';

export function getMonthKey(anio: number, mes: number): string {
  return `${anio}-${String(mes).padStart(2, '0')}`;
}

export function parsePeriodId(raw?: string | number | null): { anio: number; mes: number } | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  const ym = text.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ym) {
    const anio = Number(ym[1]);
    const mes = Number(ym[2]);
    if (anio > 2000 && mes >= 1 && mes <= 12) {
      return { anio, mes };
    }
  }
  const my = text.match(/^(\d{1,2})[-/](\d{4})$/);
  if (my) {
    const mes = Number(my[1]);
    const anio = Number(my[2]);
    if (anio > 2000 && mes >= 1 && mes <= 12) {
      return { anio, mes };
    }
  }
  const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoDate) {
    const anio = Number(isoDate[1]);
    const mes = Number(isoDate[2]);
    if (anio > 2000 && mes >= 1 && mes <= 12) {
      return { anio, mes };
    }
  }
  return null;
}

export function formatPeriodEs(anio: number, mes: number): string {
  if (!anio || !mes || mes < 1 || mes > 12) return 'Mes cerrado';
  return `${MONTH_NAMES_ES[mes - 1] || `Mes ${mes}`} ${anio}`;
}

export function extractPeriodFromClosedMonthError(
  error?: string
): { anio: number; mes: number; periodo: string } | null {
  if (!error) return null;
  const ym = error.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])\b/);
  if (ym) {
    const anio = Number(ym[1]);
    const mes = Number(ym[2]);
    return { anio, mes, periodo: getMonthKey(anio, mes) };
  }
  const my = error.match(/\b(0?[1-9]|1[0-2])[-/](20\d{2})\b/);
  if (my) {
    const mes = Number(my[1]);
    const anio = Number(my[2]);
    return { anio, mes, periodo: getMonthKey(anio, mes) };
  }
  return null;
}

function toStr(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const norm = value.trim().toLowerCase();
    return norm === 'true' || norm === '1' || norm === 'si' || norm === 'sí' || norm === 'contabilizado';
  }
  return false;
}

function extractRowsArray(data: unknown, candidateKeys: string[]): Record<string, unknown>[] {
  if (!data) return [];
  if (Array.isArray(data)) {
    return data.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
  }
  if (typeof data !== 'object') return [];
  const obj = data as Record<string, unknown>;

  // Formato snapshot matricial { encabezados, filas }
  if (Array.isArray(obj.encabezados) && Array.isArray(obj.filas)) {
    const headers = obj.encabezados.map((h) => toStr(h));
    const result: Record<string, unknown>[] = [];
    for (const row of obj.filas) {
      if (!Array.isArray(row)) continue;
      if (row.every((c) => c === '' || c === null || c === undefined)) continue;
      const rec: Record<string, unknown> = {};
      for (let i = 0; i < headers.length; i++) {
        if (headers[i]) rec[headers[i]] = i < row.length ? row[i] : '';
      }
      result.push(rec);
    }
    return result;
  }

  for (const key of candidateKeys) {
    if (Array.isArray(obj[key])) {
      return (obj[key] as unknown[]).filter(
        (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object'
      );
    }
  }
  return [];
}

/**
 * Normaliza la respuesta de `admin.cierres.listar` (hoja Cierres_Mensuales: ID, Estado, ActualizadoEn).
 */
export function normalizeCierresResponse(data: unknown): CierreMensual[] {
  const rows = extractRowsArray(data, ['cierres', 'registros', 'items', 'data', 'rows']);
  const byId = new Map<string, CierreMensual>();

  for (const r of rows) {
    const rawId = toStr(r.ID ?? r.Periodo ?? r.id ?? r.periodo);
    const parsedFromId = parsePeriodId(rawId);
    const anio = Number(r.Anio ?? r.anio) || parsedFromId?.anio || 0;
    const mes = Number(r.Mes ?? r.mes) || parsedFromId?.mes || 0;
    if (!anio || mes < 1 || mes > 12) continue;

    const id = getMonthKey(anio, mes);
    const estadoRaw = toStr(r.Estado ?? r.estado).toUpperCase();
    const estado: CierreEstado = estadoRaw === 'CERRADO' ? 'CERRADO' : 'ABIERTO';

    byId.set(id, {
      ID: id,
      Anio: anio,
      Mes: mes,
      Estado: estado,
      ActualizadoEn: toStr(r.ActualizadoEn ?? r.actualizadoEn) || undefined,
    });
  }

  return Array.from(byId.values()).sort((a, b) => b.Anio - a.Anio || b.Mes - a.Mes);
}

/**
 * Normaliza la respuesta de `admin.cierres.historial`
 * (hoja Historial_Cierres: ID, Fecha, Periodo, Modulo, Operacion, Anterior, Nuevo, Contabilizado, ActualizadoEn).
 */
export function normalizeHistorialCierresResponse(data: unknown): HistorialPostCierreItem[] {
  const rows = extractRowsArray(data, ['historial', 'registros', 'items', 'data', 'rows']);
  const items: HistorialPostCierreItem[] = [];

  for (const r of rows) {
    const id = toStr(r.ID ?? r.id);
    if (!id) continue;

    const periodoRaw = toStr(r.Periodo ?? r.periodo);
    const parsed = parsePeriodId(periodoRaw);
    const anio = Number(r.Anio ?? r.anio) || parsed?.anio || 0;
    const mes = Number(r.Mes ?? r.mes) || parsed?.mes || 0;
    const periodo = periodoRaw || (anio && mes ? getMonthKey(anio, mes) : '');

    const rawAnterior = r.Anterior ?? r.anterior;
    const rawNuevo = r.Nuevo ?? r.nuevo;

    items.push({
      ID: id,
      Fecha: toStr(r.Fecha ?? r.fecha ?? r.FechaHora),
      Periodo: periodo,
      Anio: anio,
      Mes: mes,
      Modulo: toStr(r.Modulo ?? r.modulo) || 'General',
      Operacion: toStr(r.Operacion ?? r.operacion ?? r.Accion).toUpperCase() || 'MODIFICACION',
      Anterior:
        typeof rawAnterior === 'string'
          ? rawAnterior.trim()
          : rawAnterior !== null && rawAnterior !== undefined
            ? JSON.stringify(rawAnterior)
            : '',
      Nuevo:
        typeof rawNuevo === 'string'
          ? rawNuevo.trim()
          : rawNuevo !== null && rawNuevo !== undefined
            ? JSON.stringify(rawNuevo)
            : '',
      Contabilizado: toBool(r.Contabilizado ?? r.contabilizado),
      ActualizadoEn: toStr(r.ActualizadoEn ?? r.actualizadoEn) || undefined,
    });
  }

  return items.sort((a, b) => {
    const ta = Date.parse(a.Fecha || a.ActualizadoEn || '');
    const tb = Date.parse(b.Fecha || b.ActualizadoEn || '');
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return tb - ta;
    return String(b.ID).localeCompare(String(a.ID));
  });
}

export function parseAuditJson(raw?: string): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { valor: parsed };
  } catch {
    return null;
  }
}

function formatCompactAuditValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) {
    return `${v.length} movimiento${v.length === 1 ? '' : 's'}`;
  }
  if (typeof v === 'object') {
    const rec = v as Record<string, unknown>;
    const preview = rec.Detalle ?? rec.Nombre ?? rec.Concepto ?? rec.Descripcion ?? rec.ImportePago ?? rec.CapitalInicial;
    if (preview !== undefined && preview !== null && typeof preview !== 'object') {
      return String(preview).trim();
    }
    return `${Object.keys(rec).length} campo${Object.keys(rec).length === 1 ? '' : 's'}`;
  }
  return '';
}

export function summarizeAuditPayload(raw?: string): string {
  if (!raw || !raw.trim()) return '—';
  const parsed = parseAuditJson(raw);
  if (!parsed) return raw.trim();

  const preferredKeys = [
    'Detalle',
    'detalle',
    'Producto',
    'producto',
    'Nombre',
    'nombre',
    'ImportePago',
    'Monto',
    'monto',
    'TotalVentas',
    'TotalBs',
    'CapitalInicial',
    'Precio',
    'precio',
    'Fecha',
    'fecha',
    'FechaReal',
    'Estado',
  ];

  const parts: string[] = [];
  const used = new Set<string>();
  for (const key of preferredKeys) {
    if (key in parsed && parsed[key] !== '' && parsed[key] !== null && parsed[key] !== undefined) {
      const formatted = formatCompactAuditValue(parsed[key]);
      if (!formatted) continue;
      parts.push(`${key}: ${formatted}`);
      used.add(key);
      if (parts.length >= 3) break;
    }
  }
  if (parts.length === 0) {
    for (const [k, v] of Object.entries(parsed)) {
      if (used.has(k) || v === '' || v === null || v === undefined) continue;
      const formatted = formatCompactAuditValue(v);
      if (!formatted) continue;
      parts.push(`${k}: ${formatted}`);
      if (parts.length >= 3) break;
    }
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}
