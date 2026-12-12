import type { RegistroItem } from '../types';
import { formatBs } from './adminFormat';
import { getModuleMetaByOrigen } from './generalModules';

export interface RegistroDisplayInfo {
  primaryText: string;
  secondaryText: string | null;
  quantityPriceText: string | null;
  formattedAmount: string;
  isBonus: boolean;
}

function normalizeForCompare(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function roundMoney2Local(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatQuantityClean(qty: number): string {
  if (!Number.isFinite(qty)) return '0';
  const rounded = Math.round(qty * 10000) / 10000;
  return String(rounded);
}

const REDUNDANT_DETAIL_BY_ORIGEN: Record<string, Set<string>> = {
  Vencidos: new Set(['vencido', 'vencidos', 'producto vencido', 'productos vencidos']),
  Inventario: new Set(['retiro', 'retiros', 'inventario', 'retiro de inventario']),
  'Efectivo y Banco': new Set([
    'efectivo y banco',
    'caja y banco',
    'gastos de caja y banco',
    'gasto de caja y banco',
  ]),
  'Compra bienes y Construccion': new Set([
    'compra y construccion',
    'compra bienes y construccion',
    'compras y construccion',
    'compra de bienes y construccion',
  ]),
  Bonificaciones: new Set(['bonificacion', 'bonificaciones']),
};

const EMPTY_PLACEHOLDER_DETAILS = new Set([
  '',
  'detalle',
  '-',
  '—',
  'sin categoria',
  'sin detalle',
]);

/**
 * Determina si un detalle simplemente repite el nombre del módulo o es un placeholder sin valor.
 */
export function isRedundantRegistroDetail(
  detalle: string | undefined,
  item: Pick<RegistroItem, 'origen' | 'hoja' | 'producto'>
): boolean {
  if (!detalle) return true;
  if (item.origen === 'Bonificaciones' || item.hoja === 'Bonificaciones') return true;

  const normDet = normalizeForCompare(detalle);
  if (EMPTY_PLACEHOLDER_DETAILS.has(normDet)) return true;

  const meta = getModuleMetaByOrigen(item.origen);
  if (
    normDet === normalizeForCompare(meta.label) ||
    normDet === normalizeForCompare(meta.shortLabel) ||
    normDet === normalizeForCompare(item.origen) ||
    normDet === normalizeForCompare(item.hoja)
  ) {
    return true;
  }

  const moduleRedundant = REDUNDANT_DETAIL_BY_ORIGEN[item.origen];
  if (moduleRedundant && moduleRedundant.has(normDet)) {
    return true;
  }

  const normProd = normalizeForCompare(item.producto || '');
  if (normProd && normDet === normProd) {
    return true;
  }

  return false;
}

/**
 * Construye la información unificada de Detalle / Concepto y Cantidad · Precio
 * para un registro general, aplicando reglas consistentes en PC y móvil.
 */
export function formatRegistroDisplay(item: RegistroItem): RegistroDisplayInfo {
  const isBonus = item.origen === 'Bonificaciones' || item.hoja === 'Bonificaciones';
  const cleanProducto = (item.producto || '').trim();
  const cleanDetalle = (item.detalle || '').trim();
  const hasRelevantDetail = !isRedundantRegistroDetail(cleanDetalle, item);

  let primaryText: string;
  let secondaryText: string | null = null;

  if (hasRelevantDetail && cleanProducto) {
    primaryText = cleanDetalle;
    secondaryText = cleanProducto;
  } else if (cleanProducto) {
    primaryText = cleanProducto;
  } else if (hasRelevantDetail) {
    primaryText = cleanDetalle;
  } else {
    primaryText = isBonus ? 'Bonificación' : 'Sin descripción';
  }

  let quantityPriceText: string | null = null;
  const isInventario =
    item.origen === 'Inventario' || item.hoja === 'Retiro de inventario';
  const isVencidos = item.origen === 'Vencidos' || item.hoja === 'Vencidos';

  if (isInventario || isVencidos) {
    const parts: string[] = [];
    if (typeof item.cantidad === 'number' && Number.isFinite(item.cantidad) && item.cantidad > 0) {
      parts.push(`Cant: ${formatQuantityClean(item.cantidad)}`);
    }
    const unitPrice = isVencidos ? item.precioCompra : item.precio;
    if (typeof unitPrice === 'number' && Number.isFinite(unitPrice) && unitPrice > 0) {
      parts.push(`Precio: ${formatBs(unitPrice)}`);
    }
    if (parts.length > 0) {
      quantityPriceText = parts.join(' · ');
    }
  }

  const formattedAmount = isBonus ? `+${formatBs(item.monto)}` : formatBs(item.monto);

  return {
    primaryText,
    secondaryText,
    quantityPriceText,
    formattedAmount,
    isBonus,
  };
}

/**
 * Calcula el importe total de un producto vencido: Cantidad × Precio de compra,
 * redondeado a 2 decimales con el redondeo monetario estándar.
 */
export function computeVencidoTotal(cantidad: number, precioCompra: number): number {
  const safeQty = Number.isFinite(cantidad) && cantidad > 0 ? cantidad : 0;
  const safePrice = Number.isFinite(precioCompra) && precioCompra > 0 ? precioCompra : 0;
  return roundMoney2Local(safeQty * safePrice);
}

/**
 * Construye el arreglo exacto de 6 columnas para editar una fila en la hoja Vencidos:
 * [Fecha, Cantidad, Producto, PrecioCompra, PrecioVentaHistoricoPreservado, Total]
 */
export function buildVencidoEditRowValues(params: {
  fechaDMY: string;
  cantidad: number;
  producto: string;
  precioCompra: number;
  existingRecord: Pick<RegistroItem, 'precioVenta' | 'rawValores'>;
}): (string | number)[] {
  const precioCompraRounded = roundMoney2Local(params.precioCompra);
  const rawHistoricalVenta = params.existingRecord.rawValores?.[4];
  const preservedPrecioVenta: string | number =
    rawHistoricalVenta === ''
      ? ''
      : typeof params.existingRecord.precioVenta === 'number' &&
          Number.isFinite(params.existingRecord.precioVenta)
        ? roundMoney2Local(params.existingRecord.precioVenta)
        : 0;
  const total = computeVencidoTotal(params.cantidad, precioCompraRounded);

  return [
    params.fechaDMY,
    params.cantidad,
    params.producto.trim(),
    precioCompraRounded,
    preservedPrecioVenta,
    total,
  ];
}
