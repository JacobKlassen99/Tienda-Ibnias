import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import { formatDateES, getLocalTodayISO } from '../../utils/adminFormat';
import { OFFICIAL_LOGO_URL } from '../../utils/brandAssets';
import { AdminShareMenuButton } from './AdminShareMenuButton';
import { useRegisterBackModal } from '../../hooks/useBackNavigation';

export type PrintFormat = 'a4' | 'half-a4';

export interface PrintTableColumn {
  label: string;
  align?: 'left' | 'right' | 'center';
}

export interface PrintTableSection {
  heading?: string;
  columns: PrintTableColumn[];
  rows: string[][];
  totalsRow?: string[];
  emptyMessage?: string;
  tableStyle?: 'standard' | 'accounting';
}

export interface PrintKeyValue {
  label: string;
  value: string;
  highlight?: boolean;
}

export interface PrintReceiptLineItem {
  label: string;
  value: string;
}

export interface PrintReceiptPlanColumns {
  fecha?: string;
  concepto?: string;
  detalle?: string;
  saldoAnterior: string;
  interes: string;
  capital: string;
  saldoPendiente: string;
}

export interface PrintReceiptNormalColumns {
  fecha?: string;
  concepto?: string;
  detalle?: string;
  saldoAnterior: string;
  importePagado: string;
  saldoRestante: string;
}

export interface PrintReceiptSalaryRow {
  fecha: string;
  concepto: string;
  observacion?: string;
  horas?: string;
  precioHora?: string;
  importe: string;
}

export interface PrintReceiptData {
  moduleSubtitle: string;
  receiptLayout?: 'standard' | 'plan-loan' | 'normal-loan' | 'salary';
  metaLines: PrintReceiptLineItem[];
  detailRows: PrintReceiptLineItem[];
  totalLabel: string;
  totalValue: string;
  exchangeLines?: PrintReceiptLineItem[];
  pendingBalanceLabel?: string;
  pendingBalanceValue?: string;
  planBreakdownColumns?: PrintReceiptPlanColumns;
  normalBalanceColumns?: PrintReceiptNormalColumns;
  salaryTableRow?: PrintReceiptSalaryRow;
}

export interface PrintableDocument {
  format: PrintFormat;
  orientation?: 'portrait' | 'landscape';
  title: string;
  subtitle?: string;
  receiptNumber?: string;
  date?: string;
  recipientLabel?: string;
  recipientName?: string;
  summaryItems?: PrintKeyValue[];
  tables?: PrintTableSection[];
  footerBox?: {
    title: string;
    subtitle?: string;
    value: string;
    tone?: 'emerald' | 'neutral';
  };
  receipt?: PrintReceiptData;
  notes?: string;
  showSignature?: boolean;
  signatureLeftLabel?: string;
  signatureRightLabel?: string;
}

interface PrintDocumentModalProps {
  document: PrintableDocument | null;
  onClose: () => void;
}

// Ancho real fijo de hoja A4 vertical (794px) y horizontal (1122px)
const A4_SHEET_WIDTH_PX = 794;
const A4_LANDSCAPE_WIDTH_PX = 1122;

const PrintOfficialLogo: React.FC<{ size?: 'receipt' | 'report' }> = ({ size = 'receipt' }) => (
  <img
    src={OFFICIAL_LOGO_URL}
    alt="Tienda Ibnias"
    data-print-official-logo="true"
    className={`${
      size === 'report' ? 'h-9' : 'h-8'
    } w-auto max-w-[130px] object-contain shrink-0 block`}
    style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
  />
);

export const PrintableSheetBody: React.FC<{ doc: PrintableDocument; forPreview?: boolean }> = ({
  doc,
  forPreview = false,
}) => {
  const isHalf = doc.format === 'half-a4';
  const previewWidth =
    !isHalf && doc.orientation === 'landscape' ? A4_LANDSCAPE_WIDTH_PX : A4_SHEET_WIDTH_PX;
  const visibleTables = (doc.tables || []).filter(
    (t) => t.rows.length > 0 || Boolean(t.emptyMessage)
  );

  // Diseño contable limpio y tradicional para recibos en media hoja A4
  if (doc.receipt) {
    const r = doc.receipt;

    // Diseño exclusivo para recibos de préstamos con plan de pagos (#12)
    if (r.receiptLayout === 'plan-loan' && r.planBreakdownColumns) {
      const cols = r.planBreakdownColumns;
      const tcLine = r.exchangeLines?.find((ex) => ex.label.trim().toUpperCase() === 'TC');
      const equivLines = (r.exchangeLines || []).filter(
        (ex) => ex.label.trim().toUpperCase() !== 'TC'
      );
      return (
        <div
          className="bg-white text-[#000000] print-receipt-sheet px-8 py-4.5"
          style={forPreview ? { width: `${A4_SHEET_WIDTH_PX}px` } : undefined}
        >
          {/* Encabezado: Logotipo oficial + RECIBO DE PAGO | Recibo N° + Fecha + TC */}
          <div className="flex items-start justify-between gap-4 pb-2.5 border-b-[1.5px] border-[#D20201]">
            <div className="flex items-center gap-3 min-w-0">
              <PrintOfficialLogo size="receipt" />
              <div className="h-7 w-px bg-slate-200 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="text-[14.5px] font-bold text-[#000000] leading-tight uppercase tracking-wide">
                  {doc.title || 'RECIBO DE PAGO'}
                </h1>
                {r.moduleSubtitle && (
                  <p className="text-[11px] text-[#000000] leading-tight mt-0.5">
                    {r.moduleSubtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="text-right text-[11px] text-[#000000] shrink-0 tabular-nums whitespace-nowrap">
              {doc.receiptNumber && (
                <p className="font-bold text-xs text-[#D20201]">
                  Recibo N° {doc.receiptNumber}
                </p>
              )}
              <p className={doc.receiptNumber ? 'mt-0.5' : ''}>
                Fecha:{' '}
                <span className="font-semibold text-[#000000]">
                  {doc.date || formatDateES(getLocalTodayISO())}
                </span>
              </p>
              {tcLine && (
                <p className="mt-0.5" data-plan-receipt-tc="true">
                  TC: <span className="font-semibold text-[#000000]">{tcLine.value}</span>
                </p>
              )}
            </div>
          </div>

          {/* Datos generales apilados: Cliente, Cuota (justo debajo de Cliente) y Método de pago */}
          {r.metaLines.length > 0 && (
            <div
              data-plan-receipt-meta="true"
              className="mt-2.5 pb-2 border-b border-slate-200 space-y-1 text-[11.5px] text-[#000000]"
            >
              {r.metaLines.map((item, idx) => (
                <div key={`${item.label}-${idx}`} className="flex items-baseline gap-1.5 min-w-0">
                  <span className="text-[#000000] shrink-0">{item.label}:</span>
                  <span className="font-semibold text-[#000000] min-w-0">{item.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Tabla horizontal única: Fecha | Concepto | Detalle | Saldo anterior | Interés | Capital | Saldo pendiente */}
          <div className="mt-3">
            <table className="w-full border-collapse text-[11px] text-[#000000]" data-plan-receipt-table="true">
              <thead>
                <tr className="border-y border-slate-300 bg-white text-[#000000]">
                  {cols.fecha && (
                    <th className="py-1.5 px-1.5 text-left font-bold whitespace-nowrap w-[72px]">
                      Fecha
                    </th>
                  )}
                  <th className="py-1.5 px-1.5 text-left font-bold">
                    Concepto
                  </th>
                  <th className="py-1.5 px-1.5 text-left font-bold">
                    Detalle
                  </th>
                  <th className="py-1.5 px-1.5 text-right font-bold whitespace-nowrap">
                    Saldo anterior
                  </th>
                  <th className="py-1.5 px-1.5 text-right font-bold whitespace-nowrap">
                    Interés
                  </th>
                  <th className="py-1.5 px-1.5 text-right font-bold whitespace-nowrap">
                    Capital
                  </th>
                  <th className="py-1.5 px-1.5 text-right font-bold whitespace-nowrap">
                    Saldo pendiente
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-300 bg-white text-[#000000]">
                  {cols.fecha && (
                    <td className="py-2 px-1.5 text-left font-medium tabular-nums whitespace-nowrap align-top">
                      {cols.fecha}
                    </td>
                  )}
                  <td className="py-2 px-1.5 text-left font-semibold text-[#000000] align-top break-words">
                    {cols.concepto?.trim() || 'Préstamo'}
                  </td>
                  <td className="py-2 px-1.5 text-left font-medium text-[#000000] align-top break-words">
                    {cols.detalle?.trim() || '—'}
                  </td>
                  <td className="py-2 px-1.5 text-right font-semibold tabular-nums whitespace-nowrap align-top">
                    {cols.saldoAnterior}
                  </td>
                  <td className="py-2 px-1.5 text-right font-semibold tabular-nums whitespace-nowrap align-top">
                    {cols.interes}
                  </td>
                  <td className="py-2 px-1.5 text-right font-semibold tabular-nums whitespace-nowrap align-top">
                    {cols.capital}
                  </td>
                  <td className="py-2 px-1.5 text-right font-bold tabular-nums whitespace-nowrap align-top">
                    {cols.saldoPendiente}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Parte inferior: Izquierda Equiv. Bs | Derecha Total pagado con línea superior */}
          <div className="mt-3 flex items-start justify-between gap-6">
            <div className="min-w-0 pt-1.5 space-y-0.5">
              {equivLines.map((ex, idx) => (
                <div
                  key={`${ex.label}-${idx}`}
                  data-plan-receipt-equiv="true"
                  className="flex items-baseline gap-1.5 text-[13px] font-bold text-[#000000]"
                >
                  <span>{ex.label}:</span>
                  <span className="tabular-nums whitespace-nowrap">{ex.value}</span>
                </div>
              ))}
            </div>

            <div className="min-w-[210px] border-t border-slate-400 pt-1.5 flex items-baseline justify-between gap-4">
              <span className="text-xs font-extrabold tracking-wide uppercase text-[#000000] whitespace-nowrap">
                {r.totalLabel}
              </span>
              <span className="text-[14px] font-extrabold text-[#000000] tabular-nums whitespace-nowrap">
                {r.totalValue}
              </span>
            </div>
          </div>

          {/* Observación opcional */}
          {doc.notes && doc.notes.trim() !== '' && (
            <p className="mt-2.5 pt-1.5 border-t border-slate-200 text-[11px] text-[#000000] whitespace-pre-line">
              <span className="font-semibold text-[#000000]">Observación: </span>
              {doc.notes}
            </p>
          )}

          {/* Firmas con ~25 mm libres para firmar a mano */}
          {doc.showSignature && (
            <div
              data-plan-receipt-signatures="true"
              className="mt-[25mm] pt-1 grid grid-cols-2 gap-10 text-center text-[10.5px] text-[#000000] break-inside-avoid"
            >
              <div>
                <div className="border-t border-slate-500 pt-1 mx-4">
                  {doc.signatureLeftLabel || 'Pagado por — Tienda Ibnias'}
                </div>
              </div>
              <div>
                <div className="border-t border-slate-500 pt-1 mx-4">
                  {doc.signatureRightLabel || 'Recibido conforme'}
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    // Diseño limpio y uniforme para recibos de deudas normales (saldo acumulado)
    if (r.receiptLayout === 'normal-loan' && r.normalBalanceColumns) {
      const cols = r.normalBalanceColumns;
      const tcLine = r.exchangeLines?.find((ex) => ex.label.trim().toUpperCase() === 'TC');
      const equivLines = (r.exchangeLines || []).filter(
        (ex) => ex.label.trim().toUpperCase() !== 'TC'
      );
      return (
        <div
          className="bg-white text-[#000000] print-receipt-sheet px-8 py-4.5"
          style={forPreview ? { width: `${A4_SHEET_WIDTH_PX}px` } : undefined}
        >
          {/* Encabezado: Logotipo oficial + RECIBO DE PAGO | Recibo N° + Fecha + TC */}
          <div className="flex items-start justify-between gap-4 pb-2.5 border-b-[1.5px] border-[#D20201]">
            <div className="flex items-center gap-3 min-w-0">
              <PrintOfficialLogo size="receipt" />
              <div className="h-7 w-px bg-slate-200 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="text-[14.5px] font-bold text-[#000000] leading-tight uppercase tracking-wide">
                  {doc.title || 'RECIBO DE PAGO'}
                </h1>
                {r.moduleSubtitle && (
                  <p className="text-[11px] text-[#000000] leading-tight mt-0.5">
                    {r.moduleSubtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="text-right text-[11px] text-[#000000] shrink-0 tabular-nums whitespace-nowrap">
              {doc.receiptNumber && (
                <p className="font-bold text-xs text-[#D20201]">
                  Recibo N° {doc.receiptNumber}
                </p>
              )}
              <p className={doc.receiptNumber ? 'mt-0.5' : ''}>
                Fecha:{' '}
                <span className="font-semibold text-[#000000]">
                  {doc.date || formatDateES(getLocalTodayISO())}
                </span>
              </p>
              {tcLine && (
                <p className="mt-0.5" data-normal-receipt-tc="true">
                  TC: <span className="font-semibold text-[#000000]">{tcLine.value}</span>
                </p>
              )}
            </div>
          </div>

          {/* Bloque compacto con Cliente y Método de pago */}
          {r.metaLines.length > 0 && (
            <div
              data-normal-receipt-meta="true"
              className="mt-2.5 pb-2 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-[11.5px] text-[#000000]"
            >
              {r.metaLines.map((item, idx) => (
                <div key={`${item.label}-${idx}`} className="flex items-baseline gap-1.5 min-w-0">
                  <span className="text-[#000000] shrink-0">{item.label}:</span>
                  <span className="font-semibold text-[#000000] min-w-0">{item.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Tabla horizontal única: Fecha | Concepto | Detalle | Saldo anterior | Importe pagado | Saldo restante */}
          <div className="mt-3">
            <table className="w-full border-collapse text-[11px] text-[#000000]" data-normal-receipt-table="true">
              <thead>
                <tr className="border-y border-slate-300 bg-white text-[#000000]">
                  {cols.fecha && (
                    <th className="py-1.5 px-2 text-left font-bold whitespace-nowrap w-[78px]">
                      Fecha
                    </th>
                  )}
                  <th className="py-1.5 px-2 text-left font-bold whitespace-nowrap">
                    Concepto
                  </th>
                  <th className="py-1.5 px-2 text-left font-bold">
                    Detalle
                  </th>
                  <th className="py-1.5 px-2 text-right font-bold whitespace-nowrap">
                    Saldo anterior
                  </th>
                  <th className="py-1.5 px-2 text-right font-bold whitespace-nowrap">
                    Importe pagado
                  </th>
                  <th className="py-1.5 px-2 text-right font-bold whitespace-nowrap">
                    Saldo restante
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-300 bg-white text-[#000000]">
                  {cols.fecha && (
                    <td className="py-2 px-2 text-left font-medium tabular-nums whitespace-nowrap align-top">
                      {cols.fecha}
                    </td>
                  )}
                  <td className="py-2 px-2 text-left font-semibold text-[#000000] whitespace-nowrap align-top">
                    {cols.concepto?.trim() || 'Pagado'}
                  </td>
                  <td className="py-2 px-2 text-left font-medium text-[#000000] align-top break-words">
                    {cols.detalle?.trim() || '—'}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold tabular-nums whitespace-nowrap align-top">
                    {cols.saldoAnterior}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold tabular-nums whitespace-nowrap align-top">
                    {cols.importePagado}
                  </td>
                  <td className="py-2 px-2 text-right font-bold tabular-nums whitespace-nowrap align-top">
                    {cols.saldoRestante}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Parte inferior: Izquierda Equiv. Bs (si USD) | Derecha TOTAL PAGADO grande y negrita */}
          <div className="mt-3 flex items-start justify-between gap-6">
            <div className="min-w-0 pt-1.5 space-y-0.5">
              {equivLines.map((ex, idx) => (
                <div
                  key={`${ex.label}-${idx}`}
                  data-normal-receipt-equiv="true"
                  className="flex items-baseline gap-1.5 text-[13px] font-bold text-[#000000]"
                >
                  <span>{ex.label}:</span>
                  <span className="tabular-nums whitespace-nowrap">{ex.value}</span>
                </div>
              ))}
            </div>

            <div className="min-w-[215px] border-t border-slate-400 pt-1.5 flex items-baseline justify-between gap-4">
              <span className="text-xs font-extrabold tracking-wide uppercase text-[#000000] whitespace-nowrap">
                {r.totalLabel}
              </span>
              <span className="text-[15px] font-extrabold text-[#000000] tabular-nums whitespace-nowrap">
                {r.totalValue}
              </span>
            </div>
          </div>

          {/* Observación opcional */}
          {doc.notes && doc.notes.trim() !== '' && (
            <p className="mt-2.5 pt-1.5 border-t border-slate-200 text-[11px] text-[#000000] whitespace-pre-line">
              <span className="font-semibold text-[#000000]">Observación: </span>
              {doc.notes}
            </p>
          )}

          {/* Firmas con ~25 mm libres para firmar a mano */}
          {doc.showSignature && (
            <div
              data-normal-receipt-signatures="true"
              className="mt-[25mm] pt-1 grid grid-cols-2 gap-10 text-center text-[10.5px] text-[#000000] break-inside-avoid"
            >
              <div>
                <div className="border-t border-slate-500 pt-1 mx-4">
                  {doc.signatureLeftLabel || 'Pagado por — Tienda Ibnias'}
                </div>
              </div>
              <div>
                <div className="border-t border-slate-500 pt-1 mx-4">
                  {doc.signatureRightLabel || 'Recibido conforme'}
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    // Diseño unificado para recibos de pago de sueldos (mismo estilo institucional que Cuentas por pagar)
    if (r.receiptLayout === 'salary' && r.salaryTableRow) {
      const row = r.salaryTableRow;
      return (
        <div
          className="bg-white text-[#000000] print-receipt-sheet px-8 py-4.5"
          style={forPreview ? { width: `${A4_SHEET_WIDTH_PX}px` } : undefined}
        >
          {/* Encabezado: Logotipo oficial + RECIBO DE PAGO | Recibo N° + Fecha */}
          <div className="flex items-start justify-between gap-4 pb-2.5 border-b-[1.5px] border-[#D20201]">
            <div className="flex items-center gap-3 min-w-0">
              <PrintOfficialLogo size="receipt" />
              <div className="h-7 w-px bg-slate-200 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="text-[14.5px] font-bold text-[#000000] leading-tight uppercase tracking-wide">
                  {doc.title || 'RECIBO DE PAGO'}
                </h1>
                {r.moduleSubtitle && (
                  <p className="text-[11px] text-[#000000] leading-tight mt-0.5">
                    {r.moduleSubtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="text-right text-[11px] text-[#000000] shrink-0 tabular-nums whitespace-nowrap">
              {doc.receiptNumber && (
                <p className="font-bold text-xs text-[#D20201]">
                  Recibo N° {doc.receiptNumber}
                </p>
              )}
              <p className={doc.receiptNumber ? 'mt-0.5' : ''}>
                Fecha:{' '}
                <span className="font-semibold text-[#000000]">
                  {doc.date || formatDateES(getLocalTodayISO())}
                </span>
              </p>
            </div>
          </div>

          {/* Datos principales: Trabajador y Método de pago apilados verticalmente a la izquierda */}
          {r.metaLines.length > 0 && (
            <div
              data-salary-receipt-meta="true"
              className="mt-2.5 pb-2 border-b border-slate-200 flex flex-col items-start space-y-1 text-[11.5px] text-[#000000]"
            >
              {r.metaLines.map((item, idx) => (
                <div key={`${item.label}-${idx}`} className="flex items-baseline gap-1.5 min-w-0">
                  <span className="font-bold text-[#000000] shrink-0">{item.label}:</span>
                  <span className="font-medium text-[#000000] min-w-0">{item.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Tabla horizontal de 6 columnas: Fecha | Concepto | Observación | Horas | Precio/hora | Importe */}
          <div className="mt-3">
            <table className="w-full border-collapse text-[11px] text-[#000000]" data-salary-receipt-table="true">
              <thead>
                <tr className="border-y border-slate-300 bg-white text-[#000000]">
                  <th className="py-1.5 px-1.5 text-left font-bold whitespace-nowrap w-[74px]">
                    Fecha
                  </th>
                  <th className="py-1.5 px-1.5 text-left font-bold w-[25%]">
                    Concepto
                  </th>
                  <th className="py-1.5 px-1.5 text-left font-bold">
                    Observación
                  </th>
                  <th className="py-1.5 px-1.5 text-right font-bold whitespace-nowrap w-[62px]">
                    Horas
                  </th>
                  <th className="py-1.5 px-1.5 text-right font-bold whitespace-nowrap w-[88px]">
                    Precio/hora
                  </th>
                  <th className="py-1.5 px-1.5 text-right font-bold whitespace-nowrap w-[98px]">
                    Importe
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-300 bg-white text-[#000000]">
                  <td className="py-2 px-1.5 text-left font-medium tabular-nums whitespace-nowrap align-top">
                    {row.fecha}
                  </td>
                  <td className="py-2 px-1.5 text-left font-semibold text-[#000000] align-top break-words">
                    {row.concepto}
                  </td>
                  <td className="py-2 px-1.5 text-left font-medium text-[#000000] align-top break-words whitespace-pre-line">
                    {row.observacion?.trim() || '—'}
                  </td>
                  <td className="py-2 px-1.5 text-right font-medium tabular-nums whitespace-nowrap align-top">
                    {row.horas?.trim() || '—'}
                  </td>
                  <td className="py-2 px-1.5 text-right font-medium tabular-nums whitespace-nowrap align-top">
                    {row.precioHora?.trim() || '—'}
                  </td>
                  <td className="py-2 px-1.5 text-right font-bold tabular-nums whitespace-nowrap align-top">
                    {row.importe}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* TOTAL PAGADO en negrita con fondo destacado */}
          <div
            data-salary-receipt-total="true"
            className="mt-3 px-2.5 py-1.5 bg-white border-y-2 border-slate-800 flex items-baseline justify-between gap-4"
          >
            <span className="text-xs font-extrabold tracking-wide uppercase text-[#000000]">
              {r.totalLabel}
            </span>
            <span className="text-[14px] font-extrabold text-[#000000] tabular-nums whitespace-nowrap">
              {r.totalValue}
            </span>
          </div>

          {/* Firmas con ~25 mm libres para firmar a mano */}
          {doc.showSignature && (
            <div
              data-salary-receipt-signatures="true"
              className="mt-[25mm] pt-1 grid grid-cols-2 gap-10 text-center text-[10.5px] text-[#000000] break-inside-avoid"
            >
              <div>
                <div className="border-t border-slate-500 pt-1 mx-4">
                  {doc.signatureLeftLabel || 'Pagado por — Tienda Ibnias'}
                </div>
              </div>
              <div>
                <div className="border-t border-slate-500 pt-1 mx-4">
                  {doc.signatureRightLabel || 'Recibido conforme'}
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    return (
      <div
        className="bg-white text-[#000000] print-receipt-sheet px-8 py-4.5"
        style={forPreview ? { width: `${A4_SHEET_WIDTH_PX}px` } : undefined}
      >
        {/* Encabezado: Logotipo oficial + Título a la izquierda | Recibo N° + Fecha a la derecha */}
        <div className="flex items-start justify-between gap-4 pb-2.5 border-b-[1.5px] border-[#D20201]">
          <div className="flex items-center gap-3 min-w-0">
            <PrintOfficialLogo size="receipt" />
            <div className="h-7 w-px bg-slate-200 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className="text-[14.5px] font-bold text-[#000000] leading-tight">
                {doc.title}
              </h1>
              <p className="text-[11px] text-[#000000] leading-tight mt-0.5">
                {r.moduleSubtitle}
              </p>
            </div>
          </div>

          <div className="text-right text-[11px] text-[#000000] shrink-0 tabular-nums whitespace-nowrap">
            {doc.receiptNumber && (
              <p className="font-bold text-xs text-[#D20201]">
                Recibo N° {doc.receiptNumber}
              </p>
            )}
            <p className={doc.receiptNumber ? 'mt-0.5' : ''}>
              Fecha:{' '}
              <span className="font-semibold text-[#000000]">
                {doc.date || formatDateES(getLocalTodayISO())}
              </span>
            </p>
          </div>
        </div>

        {/* Datos generales en líneas simples (sin recuadros) */}
        {r.metaLines.length > 0 && (
          <div className="mt-2.5 pb-2 border-b border-slate-200 space-y-1 text-[11.5px] text-[#000000]">
            {r.metaLines.map((item, idx) => (
              <div key={`${item.label}-${idx}`} className="flex items-baseline gap-2">
                <span className="text-[#000000] w-32 shrink-0">{item.label}:</span>
                <span className="font-semibold text-[#000000] min-w-0">{item.value}</span>
              </div>
            ))}
          </div>
        )}

        {/* Detalle financiero alineado */}
        <div className="mt-2.5 text-[11.5px] text-[#000000]">
          {r.detailRows.length > 0 && (
            <div className="space-y-1 pb-1.5">
              {r.detailRows.map((row, idx) => (
                <div
                  key={`${row.label}-${idx}`}
                  className="flex items-baseline justify-between gap-4 py-0.5"
                >
                  <span className="text-[#000000]">{row.label}</span>
                  <span className="font-semibold text-[#000000] tabular-nums whitespace-nowrap">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* TOTAL PAGADO destacado */}
          <div className="mt-1 px-2.5 py-1.5 bg-white border-y-2 border-slate-800 flex items-baseline justify-between gap-4">
            <span className="text-xs font-extrabold tracking-wide uppercase text-[#000000]">
              {r.totalLabel}
            </span>
            <span className="text-[14px] font-extrabold text-[#000000] tabular-nums whitespace-nowrap">
              {r.totalValue}
            </span>
          </div>

          {/* Tipo de cambio y equivalente en Bs cuando corresponda */}
          {r.exchangeLines && r.exchangeLines.length > 0 && (
            <div className="mt-1.5 space-y-0.5 text-[11px] text-[#000000]">
              {r.exchangeLines.map((ex, idx) => (
                <div
                  key={`${ex.label}-${idx}`}
                  className="flex items-baseline justify-between gap-4"
                >
                  <span>{ex.label}:</span>
                  <span className="font-semibold text-[#000000] tabular-nums whitespace-nowrap">
                    {ex.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Saldo pendiente tras línea separadora */}
          {r.pendingBalanceValue !== undefined && (
            <div className="mt-2 pt-1.5 border-t border-slate-300 flex items-baseline justify-between gap-4 text-xs">
              <span className="font-bold text-[#000000]">
                {r.pendingBalanceLabel || 'Saldo pendiente'}:
              </span>
              <span className="font-bold text-[#000000] tabular-nums whitespace-nowrap">
                {r.pendingBalanceValue}
              </span>
            </div>
          )}
        </div>

        {/* Observación opcional en línea simple */}
        {doc.notes && doc.notes.trim() !== '' && (
          <p className="mt-2 pt-1.5 border-t border-slate-200 text-[11px] text-[#000000] whitespace-pre-line">
            <span className="font-semibold text-[#000000]">Observación: </span>
            {doc.notes}
          </p>
        )}

        {/* Firmas limpias con ~25 mm de espacio libre */}
        {doc.showSignature && (
          <div className="mt-[25mm] pt-1 grid grid-cols-2 gap-10 text-center text-[10.5px] text-[#000000] break-inside-avoid">
            <div>
              <div className="border-t border-slate-500 pt-1 mx-4">
                {doc.signatureLeftLabel || 'Pagado por — Tienda Ibnias'}
              </div>
            </div>
            <div>
              <div className="border-t border-slate-500 pt-1 mx-4">
                {doc.signatureRightLabel || 'Recibido conforme'}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`bg-white text-[#000000] ${
        isHalf
          ? 'print-receipt-sheet px-7 py-5'
          : 'print-a4-sheet px-8 py-7'
      }`}
      style={forPreview ? { width: `${previewWidth}px` } : undefined}
    >
      {/* Encabezado institucional con logotipo oficial — fecha única */}
      <div className="flex items-start justify-between gap-4 pb-3 border-b-2 border-[#D20201]">
        <div className="flex items-center gap-3 min-w-0">
          <PrintOfficialLogo size="report" />
          <div className="h-8 w-px bg-slate-200 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h1 className="text-base font-bold text-[#000000] leading-tight">
              {doc.title}
            </h1>
            {doc.subtitle && (
              <p className="text-[11px] text-[#000000] mt-0.5">{doc.subtitle}</p>
            )}
          </div>
        </div>

        <div className="text-right text-[11px] text-[#000000] shrink-0 tabular-nums whitespace-nowrap">
          {doc.receiptNumber && (
            <p className="font-bold text-xs text-[#D20201]">
              Recibo N° {doc.receiptNumber}
            </p>
          )}
          <p className="mt-0.5">
            Fecha:{' '}
            <span className="font-semibold text-[#000000]">
              {doc.date || formatDateES(getLocalTodayISO())}
            </span>
          </p>
        </div>
      </div>

      {/* Titular / Destinatario */}
      {doc.recipientName && (
        <div className="mt-2.5 pb-2 border-b border-slate-200 flex items-baseline justify-between gap-2 text-xs text-[#000000]">
          <div>
            <span className="text-[#000000]">{doc.recipientLabel || 'Titular'}: </span>
            <span className="font-bold text-[#000000]">{doc.recipientName}</span>
          </div>
        </div>
      )}

      {/* Resumen compacto en fondo blanco (ahorro de tinta) */}
      {doc.summaryItems && doc.summaryItems.length > 0 && (
        <div
          className={`mt-3 grid gap-2 ${
            doc.summaryItems.length <= 3
              ? 'grid-cols-3'
              : 'grid-cols-4'
          }`}
        >
          {doc.summaryItems.map((item, idx) => (
            <div
              key={`${item.label}-${idx}`}
              className={`rounded-lg px-2.5 py-1.5 border ${
                item.highlight
                  ? 'border-[#D20201] bg-white'
                  : 'border-slate-300 bg-white'
              }`}
            >
              <p className="text-[9.5px] font-semibold uppercase tracking-wide text-[#000000] leading-tight">
                {item.label}
              </p>
              <p
                className={`text-xs font-bold mt-0.5 tabular-nums whitespace-nowrap ${
                  item.highlight ? 'text-[#D20201]' : 'text-[#000000]'
                }`}
              >
                {item.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Tablas estructuradas con columnas fijas y montos sin salto */}
      {visibleTables.length > 0 && (
        <div className="mt-3.5 space-y-3.5">
          {visibleTables.map((section, sIdx) => (
            <div key={section.heading || sIdx}>
              {section.heading && (
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#D20201] mb-1">
                  {section.heading}
                </h2>
              )}
              {section.rows.length === 0 ? (
                <p className="text-[11px] text-[#000000] italic py-1.5">
                  {section.emptyMessage}
                </p>
              ) : (() => {
                const isAccounting = section.tableStyle === 'accounting';
                return (
                  <table
                    className={`w-full text-[11px] text-[#000000] ${
                      forPreview ? 'border-separate border-spacing-0' : 'border-collapse'
                    }`}
                  >
                    <thead className={forPreview ? 'sticky top-0 z-20 bg-white' : ''}>
                      <tr
                        className={
                          isAccounting
                            ? 'border-y border-slate-300 bg-white text-[#000000]'
                            : 'border-y border-slate-400 bg-white text-[#000000]'
                        }
                      >
                        {section.columns.map((col, cIdx) => (
                          <th
                            key={cIdx}
                            className={`py-1.5 px-2 font-bold text-[#000000] whitespace-nowrap bg-white ${
                              forPreview
                                ? isAccounting
                                  ? 'sticky top-0 z-20 border-y border-slate-300 shadow-[0_1px_0_#cbd5e1]'
                                  : 'sticky top-0 z-20 border-y border-slate-400 shadow-[0_1px_0_#94a3b8]'
                                : ''
                            } ${
                              col.align === 'right'
                                ? 'text-right'
                                : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                            }`}
                          >
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody
                      className={
                        isAccounting
                          ? 'divide-y divide-dotted divide-slate-300'
                          : 'divide-y divide-slate-200'
                      }
                    >
                      {section.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="break-inside-avoid">
                          {row.map((cell, cIdx) => {
                            const align = section.columns[cIdx]?.align;
                            const colLabel = section.columns[cIdx]?.label.toLowerCase() || '';
                            let statusColorClass = 'text-[#000000]';
                            if (isAccounting && colLabel === 'estado') {
                              const lower = cell.toLowerCase();
                              if (lower.includes('pagad')) statusColorClass = 'text-emerald-700 font-semibold';
                              else if (lower.includes('vencid')) statusColorClass = 'text-rose-700 font-semibold';
                              else statusColorClass = 'text-[#000000]';
                            }
                            return (
                              <td
                                key={cIdx}
                                className={`py-1.5 px-2 align-top ${statusColorClass} ${
                                  align === 'right'
                                    ? 'text-right tabular-nums whitespace-nowrap'
                                    : align === 'center'
                                    ? 'text-center whitespace-nowrap'
                                    : 'text-left'
                                }`}
                              >
                                {cell}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                    {section.totalsRow && (
                      <tfoot>
                        <tr
                          className={
                            isAccounting
                              ? 'border-t-2 border-slate-700 border-b border-slate-400 bg-white font-bold text-[#000000] break-inside-avoid'
                              : 'border-t-2 border-[#D20201] border-b border-slate-300 bg-white font-bold text-[#000000] break-inside-avoid'
                          }
                        >
                          {section.totalsRow.map((cell, cIdx) => {
                            const align = section.columns[cIdx]?.align;
                            return (
                              <td
                                key={cIdx}
                                className={`py-1.5 px-2 ${
                                  align === 'right'
                                    ? `text-right tabular-nums whitespace-nowrap ${
                                        isAccounting ? 'text-[#000000]' : 'text-[#D20201]'
                                      }`
                                    : align === 'center'
                                    ? 'text-center whitespace-nowrap'
                                    : 'text-left'
                                }`}
                              >
                                {cell}
                              </td>
                            );
                          })}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                );
              })()}
            </div>
          ))}
        </div>
      )}

      {/* Bloque separado opcional (ej. Bonificaciones fuera de la matriz de gastos) */}
      {doc.footerBox && (
        <div
          className={`mt-3.5 px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-4 break-inside-avoid ${
            doc.footerBox.tone === 'emerald'
              ? 'border-[#A8D5BB] bg-white text-[#1B5E39]'
              : 'border-slate-300 bg-white text-[#000000]'
          }`}
        >
          <div className="min-w-0">
            <p className="text-xs font-bold">{doc.footerBox.title}</p>
            {doc.footerBox.subtitle && (
              <p className="text-[10.5px] mt-0.5">{doc.footerBox.subtitle}</p>
            )}
          </div>
          <span className="text-sm font-extrabold tabular-nums whitespace-nowrap shrink-0">
            {doc.footerBox.value}
          </span>
        </div>
      )}

      {/* Observación única */}
      {doc.notes && doc.notes.trim() !== '' && (
        <div className="mt-3 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-[11px] text-[#000000] whitespace-pre-line break-inside-avoid">
          <span className="font-bold text-[#000000]">Observación: </span>
          {doc.notes}
        </div>
      )}

      {/* Firmas para recibos */}
      {doc.showSignature && (
        <div className="mt-7 pt-3 grid grid-cols-2 gap-10 text-center text-[11px] text-[#000000] break-inside-avoid">
          <div>
            <div className="border-t border-slate-500 pt-1.5 mx-6">
              {doc.signatureLeftLabel || 'Entregado por (Tienda Ibnias)'}
            </div>
          </div>
          <div>
            <div className="border-t border-slate-500 pt-1.5 mx-6">
              {doc.signatureRightLabel || 'Recibido conforme'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const PrintDocumentModal: React.FC<PrintDocumentModalProps> = ({
  document: doc,
  onClose,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useRegisterBackModal(Boolean(doc), onClose);
  const [fitScale, setFitScale] = useState<number>(1);
  const [zoomMultiplier, setZoomMultiplier] = useState<number>(1);

  const sheetWidthPx =
    doc && doc.format !== 'half-a4' && doc.orientation === 'landscape'
      ? A4_LANDSCAPE_WIDTH_PX
      : A4_SHEET_WIDTH_PX;

  useEffect(() => {
    if (!doc) return;
    setZoomMultiplier(1);
    const cls = doc.format === 'half-a4' ? 'printing-half-a4' : 'printing-a4';
    window.document.body.classList.add('printing-document', cls);
    if (doc.format !== 'half-a4' && doc.orientation === 'landscape') {
      window.document.body.classList.add('printing-landscape');
    }
    return () => {
      window.document.body.classList.remove(
        'printing-document',
        'printing-half-a4',
        'printing-a4',
        'printing-landscape'
      );
    };
  }, [doc]);

  useLayoutEffect(() => {
    if (!doc) return;

    const measure = () => {
      if (viewportRef.current) {
        const availableWidth = Math.max(220, viewportRef.current.clientWidth - 24);
        const computed = Math.min(1, availableWidth / sheetWidthPx);
        setFitScale(computed);
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    if (viewportRef.current) ro.observe(viewportRef.current);

    return () => {
      ro.disconnect();
    };
  }, [doc, sheetWidthPx]);

  if (!doc) return null;

  const effectiveScale = Math.min(1.5, Math.max(0.28, fitScale * zoomMultiplier));

  const handlePrint = () => {
    window.print();
  };

  return (
    <>
      {/* Vista previa proporcional ajustada al tamaño real del documento (oculta al imprimir) */}
      <div className="fixed inset-0 z-[80] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 no-print">
        <div className="w-full max-w-5xl max-h-[92vh] bg-slate-200/95 rounded-2xl shadow-2xl border border-slate-300 flex flex-col overflow-hidden">
          {/* Barra superior compacta: 2 filas en móvil para nunca cortar el título, 1 fila en escritorio */}
          <div className="bg-white px-3.5 sm:px-5 py-2.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0">
            <div className="flex items-center justify-between gap-2 min-w-0 sm:flex-1">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 leading-snug">
                  {doc.title}
                </h3>
                {doc.receiptNumber && (
                  <p className="text-[11px] font-semibold text-[#D20201] tabular-nums leading-tight sm:hidden">
                    Recibo N° {doc.receiptNumber}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="sm:hidden h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Cerrar vista de impresión"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              {/* Controles de zoom */}
              <div className="flex items-center gap-1 shrink-0 bg-slate-100 rounded-lg p-0.5 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setZoomMultiplier((z) => Math.max(0.7, +(z - 0.15).toFixed(2)))}
                  className="h-8 w-8 rounded-md hover:bg-white text-slate-700 flex items-center justify-center cursor-pointer"
                  aria-label="Reducir zoom"
                  title="Reducir zoom"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMultiplier(1)}
                  className="h-8 px-2 rounded-md hover:bg-white text-[11px] font-semibold text-slate-700 tabular-nums cursor-pointer flex items-center gap-1"
                  title="Ajustar al ancho"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>{Math.round(effectiveScale * 100)}%</span>
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMultiplier((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                  className="h-8 w-8 rounded-md hover:bg-white text-slate-700 flex items-center justify-center cursor-pointer"
                  aria-label="Aumentar zoom"
                  title="Aumentar zoom"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <AdminShareMenuButton
                  document={doc}
                  onPrint={handlePrint}
                  ariaLabel="Imprimir, guardar PDF, guardar PNG o compartir"
                />
                <button
                  type="button"
                  onClick={onClose}
                  className="hidden sm:flex h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 items-center justify-center cursor-pointer"
                  aria-label="Cerrar vista de impresión"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Contenedor único de desplazamiento con zoom nativo para conservar encabezados fijos opacos */}
          <div
            ref={viewportRef}
            data-print-preview-viewport="true"
            className="min-h-0 flex-1 overflow-auto px-3 pb-3 pt-0 relative"
          >
            <div className="mx-auto w-fit pt-3">
              <div
                ref={sheetRef}
                data-print-preview-sheet="true"
                className="bg-white shadow-lg border border-slate-300"
                style={{
                  width: `${sheetWidthPx}px`,
                  zoom: effectiveScale,
                }}
              >
                <PrintableSheetBody doc={doc} forPreview />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Contenedor exclusivo para impresión nativa */}
      <div id="ibnias-print-root" className="hidden print:block">
        <PrintableSheetBody doc={doc} />
      </div>
    </>
  );
};
