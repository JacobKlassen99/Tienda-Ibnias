import { Deuda, DeudaMoneda, PagoDeuda } from '../types';
import {
  getDaysInMonth,
  getLocalTodayCalendarISO,
  toCalendarDMY,
  toCalendarISO,
} from './calendarDate';

export const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export const PAYMENT_METHODS = ['Efectivo', 'Banco', 'Transferencia'] as const;

const NBSP = '\u00A0';

/**
 * Devuelve la fecha local actual en formato YYYY-MM-DD sin usar toISOString().
 */
export function getLocalTodayISO(): string {
  return getLocalTodayCalendarISO();
}

/**
 * Normaliza mensajes provenientes del servidor para presentar lenguaje claro
 * (ej. "Cliente / Clientes" en lugar de "Acreedor / Acreedores", sin términos técnicos).
 */
export function translateAdminError(message?: string | null, fallback = 'Ocurrió un error.'): string {
  const raw = String(message ?? '').trim();
  if (!raw) return fallback;
  if (/^MES_CERRADO\b/i.test(raw)) {
    return 'Este período está cerrado. Solicita autorización para continuar con el registro.';
  }
  if (/^Error en el servidor:\s*HTTP\s*\d+/i.test(raw) || /\bHTTP\s*[45]\d{2}\b/i.test(raw)) {
    return 'No se pudo completar la conexión con el servidor. Intente nuevamente.';
  }
  return raw
    .replace(/\bMES_CERRADO\b\s*[:-]?\s*/gi, '')
    .replace(/\bGoogle Sheets\b/gi, 'el sistema')
    .replace(/\bGoogle Apps Script\b/gi, 'el servidor')
    .replace(/\bApps Script\b/gi, 'el servidor')
    .replace(/\bBackend\b/gi, 'servidor')
    .replace(/\bAcreedores\b/g, 'Clientes')
    .replace(/\bacreedores\b/g, 'clientes')
    .replace(/\bAcreedor\b/g, 'Cliente')
    .replace(/\bacreedor\b/g, 'cliente')
    .trim() || fallback;
}

/**
 * Formatea un número en estándar compatible con Excel:
 * separador de miles coma (,) y separador decimal punto (.)
 * Ejemplo: 290505.61 -> "290,505.61"
 */
export function formatNumber(value: number | string | null | undefined, decimals = 2): string {
  const num = typeof value === 'number' ? value : parseInputNumber(String(value ?? ''));
  if (!Number.isFinite(num)) return decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0';
  const normalized = Math.abs(num) < 1e-9 ? 0 : num;
  const sign = normalized < 0 ? '-' : '';
  const abs = Math.abs(normalized);
  const fixed = abs.toFixed(decimals);
  const [intPart, decPart] = fixed.split('.');
  const withThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decimals > 0 ? `${sign}${withThousands}.${decPart}` : `${sign}${withThousands}`;
}

/** Alias de compatibilidad hacia atrás (usa el nuevo estándar global 290,505.61) */
export const formatNumberES = formatNumber;

/**
 * Formatea horas con 2 decimales (ej. 96.50).
 */
export function formatHours(value: number | string | null | undefined): string {
  return formatNumber(value, 2);
}

/**
 * Formatea tipo de cambio con 2 decimales (ej. 12.05).
 */
export function formatExchangeRate(value: number | string | null | undefined): string {
  return formatNumber(value, 2);
}

/**
 * Formatea cantidades generales (enteros sin decimales innecesarios, fracciones con hasta 2 decimales y punto).
 */
export function formatQuantityES(value: number | string | null | undefined): string {
  const num = typeof value === 'number' ? value : parseInputNumber(String(value ?? ''));
  if (!Number.isFinite(num)) return '0';
  if (Math.abs(num - Math.round(num)) < 1e-6) {
    return formatNumber(Math.round(num), 0);
  }
  return formatNumber(num, 2);
}

/**
 * Importe en Bolivianos con espacio irrompible detrás del número: "290,505.61 Bs"
 */
export function formatBs(value: number | string | null | undefined): string {
  return `${formatNumber(value, 2)}${NBSP}Bs`;
}

/**
 * Importe en Dólares con espacio irrompible detrás del número: "18,138.00 $"
 */
export function formatUsd(value: number | string | null | undefined): string {
  return `${formatNumber(value, 2)}${NBSP}$`;
}

export function formatCurrency(
  value: number | string | null | undefined,
  moneda: DeudaMoneda | string = 'BS'
): string {
  return String(moneda).toUpperCase() === 'USD' ? formatUsd(value) : formatBs(value);
}

/**
 * Importe en Bolivianos para recibos con símbolo detrás del importe: "1,480.50 Bs"
 */
export function formatReceiptBs(value: number | string | null | undefined): string {
  return `${formatNumber(value, 2)}${NBSP}Bs`;
}

/**
 * Importe en Dólares para recibos con símbolo detrás del importe: "500.00 $"
 */
export function formatReceiptUsd(value: number | string | null | undefined): string {
  return `${formatNumber(value, 2)}${NBSP}$`;
}

/**
 * Formatea un importe para recibos colocando el símbolo de moneda detrás del número.
 */
export function formatReceiptCurrency(
  value: number | string | null | undefined,
  moneda: DeudaMoneda | string = 'BS'
): string {
  return String(moneda).toUpperCase() === 'USD'
    ? formatReceiptUsd(value)
    : formatReceiptBs(value);
}

export function formatPercentES(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatNumber(value, 2)}%`;
}

/**
 * Interpreta números escritos manualmente o pegados directamente desde Excel.
 * Soporta:
 * - "290,505.61" -> 290505.61
 * - "290505.61"  -> 290505.61
 * - "18,138.00"  -> 18138
 * - "18,138"     -> 18138
 * - "12.05"      -> 12.05
 * - "96.50"      -> 96.5
 * - "Bs 1,234.56" -> 1234.56
 * - "290.505,61" -> 290505.61 (formato heredado)
 * - "12,50"      -> 12.5
 * Devuelve NaN si el texto no es un número válido (y 0 si está vacío).
 */
export function parseInputNumber(value: string | number | null | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : NaN;
  }
  if (value === null || value === undefined) return 0;

  // Quitar símbolos monetarios, espacios y %
  let raw = String(value)
    .replace(/Bs\.?/gi, '')
    .replace(/USD/gi, '')
    .replace(/[$%\u00A0\s]/g, '')
    .trim();

  if (!raw) return 0;

  // Permitir signo inicial
  let sign = 1;
  if (raw.startsWith('-')) {
    sign = -1;
    raw = raw.slice(1);
  } else if (raw.startsWith('+')) {
    raw = raw.slice(1);
  }

  if (!raw || !/^[\d.,]+$/.test(raw)) {
    return NaN;
  }

  const lastDot = raw.lastIndexOf('.');
  const lastComma = raw.lastIndexOf(',');
  let normalized = raw;

  if (lastDot !== -1 && lastComma !== -1) {
    if (lastDot > lastComma) {
      // Estándar Excel/US: "290,505.61" -> comas son miles, punto es decimal
      normalized = raw.replace(/,/g, '');
    } else {
      // Formato europeo pegado: "290.505,61" -> puntos son miles, coma es decimal
      normalized = raw.replace(/\./g, '').replace(',', '.');
    }
  } else if (lastComma !== -1) {
    const parts = raw.split(',');
    if (parts.length > 2) {
      // Varias comas: "1,234,567" -> todas son separadores de miles
      normalized = raw.replace(/,/g, '');
    } else {
      // Una sola coma: "18,138" (3 dígitos -> miles) vs "12,50" (1-2 dígitos -> decimal)
      const decLen = parts[1].length;
      if (decLen === 3 && parts[0].length >= 1) {
        normalized = parts[0] + parts[1];
      } else {
        normalized = `${parts[0]}.${parts[1]}`;
      }
    }
  } else if (lastDot !== -1) {
    const parts = raw.split('.');
    if (parts.length > 2) {
      // Múltiples puntos tipo "1.234.567" -> miles
      normalized = raw.replace(/\./g, '');
    } else {
      // Un solo punto: siempre decimal en estándar Excel ("290505.61", "12.05", "96.50")
      normalized = raw;
    }
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? sign * parsed : NaN;
}

/**
 * Formatea un campo de entrada al perder foco (onBlur) manteniendo vacío si no hay valor.
 */
export function formatInputOnBlur(value: string, decimals = 2): string {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  const parsed = parseInputNumber(trimmed);
  if (!Number.isFinite(parsed)) return trimmed;
  return formatNumber(parsed, decimals);
}

/**
 * Normaliza fechas provenientes de Google Sheets (DD/MM/YYYY, ISO YYYY-MM-DD o serial)
 * a YYYY-MM-DD usando calendario puro sin pasar DD/MM/YYYY por `new Date(texto)`.
 */
export function normalizeToISODate(input?: string | number | null): string {
  if (input === null || input === undefined || input === '') return '';

  const calendarISO = toCalendarISO(input);
  if (calendarISO) {
    return calendarISO;
  }

  const raw = String(input).trim();
  // Nunca pasar formatos DD/MM/YYYY inválidos (ej. 31/02/2026) a new Date()
  if (/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/.test(raw)) {
    return '';
  }

  // Únicamente marcas temporales completas de servidor (ej. RFC/GMT) en módulos administrativos
  if (/(?:GMT|UTC|\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b)/i.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  return '';
}

/**
 * Formatea una fecha a DD/MM/AAAA para lectura sin desplazamientos de zona horaria.
 */
export function formatDateES(input?: string | number | null): string {
  const dmy = toCalendarDMY(input);
  if (dmy) return dmy;

  const iso = normalizeToISODate(input);
  if (!iso) return '—';
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '—';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function getMonthName(mes: number): string {
  return MONTH_NAMES_ES[mes - 1] || `Mes ${mes}`;
}

/**
 * Devuelve la fecha ISO de cierre (último día) para un periodo anual, mensual o personalizado.
 */
export function getPeriodCutoffISO(params: {
  mode: 'anual' | 'mensual' | 'personalizado';
  anio: number;
  mes?: number;
  hasta?: string;
}): string {
  if (params.mode === 'personalizado' && params.hasta) {
    return normalizeToISODate(params.hasta);
  }
  if (params.mode === 'mensual' && params.mes) {
    const lastDay = getDaysInMonth(params.anio, params.mes);
    return `${params.anio}-${String(params.mes).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  }
  return `${params.anio}-12-31`;
}

/**
 * Calcula el saldo actual de una deuda según la regla del backend:
 * CapitalInicial menos la suma de Capital de sus pagos.
 */
export function calcularSaldoDeuda(deuda: Deuda, pagos: PagoDeuda[]): number {
  const capitalPagado = pagos
    .filter((p) => p.DeudaID === deuda.ID)
    .reduce((acc, p) => acc + (Number(p.Capital) || 0), 0);
  const saldo = (Number(deuda.CapitalInicial) || 0) - capitalPagado;
  return Math.max(0, Math.round(saldo * 100) / 100);
}

/**
 * Calcula los saldos históricos reales al cierre de una fecha de corte (YYYY-MM-DD),
 * considerando únicamente deudas con FechaInicial <= corte y pagos con FechaReal <= corte.
 */
export function calcularSaldosAlCierre(
  deudas: Deuda[],
  pagos: PagoDeuda[],
  fechaCorteISO: string,
  acreedorId?: string
): { saldoBs: number; saldoUsd: number } {
  const corte = normalizeToISODate(fechaCorteISO);
  const deudaById = new Map<string, Deuda>();
  deudas.forEach((d) => deudaById.set(d.ID, d));

  let saldoBs = 0;
  let saldoUsd = 0;

  for (const d of deudas) {
    if (d.Modalidad !== 'PLAN') continue;
    if (acreedorId && d.AcreedorID !== acreedorId) continue;
    const fInit = normalizeToISODate(d.FechaInicial);
    if (corte && fInit && fInit > corte) continue;

    const capPagadoHastaCorte = pagos
      .filter((p) => {
        if (p.DeudaID !== d.ID) return false;
        const fPago = normalizeToISODate(p.FechaReal);
        return !corte || !fPago || fPago <= corte;
      })
      .reduce((acc, p) => acc + (Number(p.Capital) || 0), 0);

    const saldo = Math.max(0, Math.round(((Number(d.CapitalInicial) || 0) - capPagadoHastaCorte) * 100) / 100);
    if (d.Moneda === 'USD') {
      saldoUsd += saldo;
    } else {
      saldoBs += saldo;
    }
  }

  for (const d of deudas) {
    if (d.Modalidad !== 'NORMAL') continue;
    if (acreedorId && d.AcreedorID !== acreedorId) continue;
    const fInit = normalizeToISODate(d.FechaInicial);
    if (corte && fInit && fInit > corte) continue;
    const cap = Number(d.CapitalInicial) || 0;
    if (d.Moneda === 'USD') {
      saldoUsd += cap;
    } else {
      saldoBs += cap;
    }
  }

  for (const p of pagos) {
    const linked = p.DeudaID ? deudaById.get(p.DeudaID) : undefined;
    if (linked && linked.Modalidad !== 'NORMAL') continue;
    if (!linked && (p.TipoPago === 'PROGRAMADO' || p.TipoPago === 'EXTRAORDINARIO')) continue;

    const resolvedAcreedor = p.AcreedorID || linked?.AcreedorID || '';
    if (acreedorId && resolvedAcreedor !== acreedorId) continue;

    const fPago = normalizeToISODate(p.FechaReal);
    if (corte && fPago && fPago > corte) continue;

    const amt = Number(p.ImportePago) || 0;
    const moneda = String(p.Moneda || linked?.Moneda || 'BS').toUpperCase();
    if (moneda === 'USD') {
      saldoUsd -= amt;
    } else {
      saldoBs -= amt;
    }
  }

  return {
    saldoBs: Math.round(saldoBs * 100) / 100,
    saldoUsd: Math.round(saldoUsd * 100) / 100,
  };
}

// ============================================================================
// EXPORTACIÓN REAL A EXCEL (SpreadsheetML 2003 .xls UTF-8 sin librerías externas)
// ============================================================================

export interface ExcelColumn {
  header: string;
  align?: 'left' | 'right' | 'center';
  type?: 'string' | 'number';
}

export interface ExcelSheetSpec {
  name: string;
  title?: string;
  subtitle?: string;
  columns: ExcelColumn[];
  rows: (string | number | null | undefined)[][];
  totalsRow?: (string | number | null | undefined)[];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeExcelText(value: string): string {
  const trimmed = value ?? '';
  if (/^[=+\-@]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').trim();
  return (cleaned || 'Hoja1').slice(0, 31);
}

export function exportToExcel(filename: string, sheets: ExcelSheetSpec[]): void {
  const worksheetsXml = sheets
    .map((sheet) => {
      const sheetName = escapeXml(sanitizeSheetName(sheet.name));
      const rowsXml: string[] = [];

      if (sheet.title) {
        rowsXml.push(
          `<Row ss:Height="24"><Cell ss:StyleID="Title" ss:MergeAcross="${Math.max(
            0,
            sheet.columns.length - 1
          )}"><Data ss:Type="String">${escapeXml(sanitizeExcelText(sheet.title))}</Data></Cell></Row>`
        );
      }

      if (sheet.subtitle) {
        rowsXml.push(
          `<Row ss:Height="18"><Cell ss:StyleID="Subtitle" ss:MergeAcross="${Math.max(
            0,
            sheet.columns.length - 1
          )}"><Data ss:Type="String">${escapeXml(sanitizeExcelText(sheet.subtitle))}</Data></Cell></Row>`
        );
      }

      if (sheet.title || sheet.subtitle) {
        rowsXml.push('<Row ss:Height="8"></Row>');
      }

      rowsXml.push(
        `<Row ss:Height="22">${sheet.columns
          .map((col) => {
            const style = col.align === 'right' ? 'HeaderRight' : 'Header';
            return `<Cell ss:StyleID="${style}"><Data ss:Type="String">${escapeXml(
              sanitizeExcelText(col.header)
            )}</Data></Cell>`;
          })
          .join('')}</Row>`
      );

      for (const row of sheet.rows) {
        const cells = sheet.columns
          .map((col, idx) => {
            const raw = row[idx];
            if (col.type === 'number' && raw !== null && raw !== undefined && raw !== '') {
              const num = typeof raw === 'number' ? raw : parseInputNumber(String(raw));
              if (Number.isFinite(num)) {
                return `<Cell ss:StyleID="Number"><Data ss:Type="Number">${num}</Data></Cell>`;
              }
            }
            const text = raw === null || raw === undefined ? '' : String(raw);
            const style = col.align === 'right' ? 'CellRight' : 'Cell';
            return `<Cell ss:StyleID="${style}"><Data ss:Type="String">${escapeXml(
              sanitizeExcelText(text)
            )}</Data></Cell>`;
          })
          .join('');
        rowsXml.push(`<Row>${cells}</Row>`);
      }

      if (sheet.totalsRow && sheet.totalsRow.length > 0) {
        const cells = sheet.columns
          .map((col, idx) => {
            const raw = sheet.totalsRow?.[idx];
            if (col.type === 'number' && raw !== null && raw !== undefined && raw !== '') {
              const num = typeof raw === 'number' ? raw : parseInputNumber(String(raw));
              if (Number.isFinite(num)) {
                return `<Cell ss:StyleID="TotalNumber"><Data ss:Type="Number">${num}</Data></Cell>`;
              }
            }
            const text = raw === null || raw === undefined ? '' : String(raw);
            return `<Cell ss:StyleID="TotalLabel"><Data ss:Type="String">${escapeXml(
              sanitizeExcelText(text)
            )}</Data></Cell>`;
          })
          .join('');
        rowsXml.push(`<Row ss:Height="22">${cells}</Row>`);
      }

      const columnsXml = sheet.columns
        .map((col) => {
          const width = col.type === 'number' ? 95 : 135;
          return `<Column ss:AutoFitWidth="1" ss:Width="${width}"/>`;
        })
        .join('');

      return `<Worksheet ss:Name="${sheetName}"><Table>${columnsXml}${rowsXml.join('')}</Table></Worksheet>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1E293B"/>
    </Style>
    <Style ss:ID="Title">
      <Font ss:FontName="Calibri" ss:Size="13" ss:Bold="1" ss:Color="#D20201"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="Subtitle">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#64748B"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="Header">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#D20201" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="HeaderRight">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#D20201" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="Cell">
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="CellRight">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="Number">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="#,##0.00"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders>
    </Style>
    <Style ss:ID="TotalLabel">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0F172A"/>
      <Interior ss:Color="#FFF2F2" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="TotalNumber">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#D20201"/>
      <Interior ss:Color="#FFF2F2" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <NumberFormat ss:Format="#,##0.00"/>
    </Style>
  </Styles>
  ${worksheetsXml}
</Workbook>`;

  const safeFile = filename.endsWith('.xls') ? filename : `${filename}.xls`;
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeFile;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
