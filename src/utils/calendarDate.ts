export interface CalendarYMD {
  year: number;
  month: number;
  day: number;
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) return 0;
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS_IN_MONTH[month - 1];
}

export function isValidCalendarYMD(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  const maxDay = getDaysInMonth(year, month);
  return day >= 1 && day <= maxDay;
}

function serialToCalendarYMD(serial: number): CalendarYMD | null {
  if (!Number.isInteger(serial) || serial <= 30000 || serial > 150000) {
    return null;
  }
  // Epoch de Google Sheets / Excel: 1899-12-30 en UTC puro (sin desplazamiento local)
  const utcMs = Date.UTC(1899, 11, 30) + serial * 86_400_000;
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return isValidCalendarYMD(year, month, day) ? { year, month, day } : null;
}

/**
 * Parsea fechas calendario contables SIN pasar DD/MM/YYYY por `new Date(texto)`
 * ni usar `.toISOString()`.
 *
 * Soporta únicamente formatos de fecha calendario explícitos:
 * - "DD/MM/YYYY" o "D/M/YYYY" (y con separador "-" o ".")
 * - "YYYY-MM-DD" (o prefijo "YYYY-MM-DDTHH:mm..." / "YYYY/MM/DD")
 * - Serial numérico de Google Sheets (> 30000)
 *
 * Devuelve `null` ante cadenas inválidas (por ej. 31/02/2026 o texto arbitrario),
 * sin reemplazar nunca una fecha inválida por la fecha actual.
 */
export function parseCalendarDate(input: unknown): CalendarYMD | null {
  if (input === null || input === undefined || input === '') {
    return null;
  }

  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return serialToCalendarYMD(Math.trunc(input));
  }

  const raw = String(input).trim();
  if (!raw) return null;

  // 1. Serial numérico puro de Sheets
  if (/^\d{4,6}$/.test(raw)) {
    return serialToCalendarYMD(Number(raw));
  }

  // 2. Formato ISO / AAAA-MM-DD (acepta sufijo horario sin convertir zona horaria)
  const ymdMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    return isValidCalendarYMD(year, month, day) ? { year, month, day } : null;
  }

  // 3. Formato contable DD/MM/YYYY (siempre día/mes/año, nunca MM/DD/YYYY)
  const dmyMatch = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:[\sT].*)?$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    return isValidCalendarYMD(year, month, day) ? { year, month, day } : null;
  }

  return null;
}

export function formatCalendarYMDToISO(ymd: CalendarYMD): string {
  const y = String(ymd.year).padStart(4, '0');
  const m = String(ymd.month).padStart(2, '0');
  const d = String(ymd.day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatCalendarYMDToDMY(ymd: CalendarYMD): string {
  const y = String(ymd.year).padStart(4, '0');
  const m = String(ymd.month).padStart(2, '0');
  const d = String(ymd.day).padStart(2, '0');
  return `${d}/${m}/${y}`;
}

/**
 * Convierte una fecha calendario a "YYYY-MM-DD" (para <input type="date"> y comparación ISO)
 * o devuelve "" si es inválida.
 */
export function toCalendarISO(input: unknown): string {
  const parsed = parseCalendarDate(input);
  return parsed ? formatCalendarYMDToISO(parsed) : '';
}

/**
 * Convierte una fecha calendario a "DD/MM/YYYY" (para visualización y Google Sheets)
 * o devuelve "" si es inválida.
 */
export function toCalendarDMY(input: unknown): string {
  const parsed = parseCalendarDate(input);
  return parsed ? formatCalendarYMDToDMY(parsed) : '';
}

/**
 * Devuelve una clave numérica YYYYMMDD para ordenar o comparar fechas calendario sin Date ni zonas horarias.
 */
export function toCalendarKey(input: unknown): number {
  const parsed = parseCalendarDate(input);
  if (!parsed) return 0;
  return parsed.year * 10000 + parsed.month * 100 + parsed.day;
}

/**
 * Fecha calendario local de hoy en formato "YYYY-MM-DD" sin usar `.toISOString()`.
 */
export function getLocalTodayCalendarISO(): string {
  const now = new Date();
  return formatCalendarYMDToISO({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

/**
 * Fecha calendario local de hoy en formato "DD/MM/YYYY" sin usar `.toISOString()`.
 */
export function getLocalTodayCalendarDMY(): string {
  const now = new Date();
  return formatCalendarYMDToDMY({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}
