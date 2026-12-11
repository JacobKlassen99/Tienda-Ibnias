import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { Acreedor, Deuda, PagoDeuda, Planilla, PlanillaDetalle, Trabajador } from '../src/types';
import {
  buildCuentasPorPagarReportData,
} from '../src/utils/cuentasPorPagarHelpers';
import {
  buildSalaryReceiptDoc,
  buildSueldosReportData,
  resolveSalaryConceptAndNotes,
} from '../src/utils/sueldosHelpers';
import { formatReceiptBs, formatReceiptCurrency } from '../src/utils/adminFormat';
import { PrintableSheetBody, PrintableDocument } from '../src/components/admin/PrintDocumentModal';

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function makeAcreedor(id: string, nombre: string): Acreedor {
  return {
    ID: id,
    Nombre: nombre,
    Telefono: '',
    Observacion: '',
    Activo: true,
    CreadoEn: '2025-01-01',
    ActualizadoEn: '2025-01-01',
  };
}

function makeDeuda(partial: Partial<Deuda> & { ID: string; AcreedorID: string }): Deuda {
  return {
    Detalle: 'Préstamo',
    FechaInicial: '2026-01-01',
    Moneda: 'BS',
    CapitalInicial: 0,
    TipoCambioInicial: 1,
    CapitalInicialBs: 0,
    MetodoRecepcion: 'Efectivo',
    NumeroRecibo: '',
    Modalidad: 'NORMAL',
    TasaAnual: 0,
    CuotaMensual: 0,
    IntervaloDias: 30,
    Estado: 'ACTIVA',
    Observacion: '',
    CreadoEn: '2026-01-01',
    ActualizadoEn: '2026-01-01',
    ...partial,
  };
}

function makePago(partial: Partial<PagoDeuda> & { ID: string; AcreedorID: string }): PagoDeuda {
  return {
    DeudaID: '',
    CuotaID: '',
    TipoPago: 'NORMAL',
    FechaProgramada: '',
    FechaReal: '2026-01-15',
    DiasInteres: 0,
    Moneda: 'BS',
    TipoCambio: 1,
    ImportePago: 0,
    ImporteBs: 0,
    Capital: 0,
    Interes: 0,
    CapitalBs: 0,
    InteresBs: 0,
    SaldoAnterior: 0,
    SaldoRestante: 0,
    MetodoPago: 'Efectivo',
    NumeroRecibo: '',
    Detalle: '',
    Observacion: '',
    GrupoPagoID: '',
    CreadoEn: '2026-01-15',
    ActualizadoEn: '2026-01-15',
    ...partial,
  };
}

function makeTrabajador(id: string, nombre: string): Trabajador {
  return {
    ID: id,
    Nombre: nombre,
    Activo: true,
    RecibeSueldo: true,
    TipoSueldo: 'FIJO',
    ImporteMensual: 2500,
    PrecioHora: 0,
    FrecuenciaPago: 'MENSUAL',
    MetodoPago: 'Efectivo',
    Observacion: '',
    CreadoEn: '2025-01-01',
    ActualizadoEn: '2025-01-01',
  };
}

function makePlanilla(id: string, anio: number, mes: number): Planilla {
  return {
    ID: id,
    Anio: anio,
    Mes: mes,
    Estado: 'CERRADA',
    Observacion: '',
    CreadoEn: `${anio}-${String(mes).padStart(2, '0')}-01`,
    ActualizadoEn: `${anio}-${String(mes).padStart(2, '0')}-01`,
  };
}

function makePlanillaLine(
  partial: Partial<PlanillaDetalle> & { ID: string; TrabajadorID: string; NombreTrabajador: string }
): PlanillaDetalle {
  return {
    PlanillaID: 'PL-1',
    TipoSueldo: 'FIJO',
    Periodo: 'MENSUAL',
    FechaDesde: '2025-12-01',
    FechaHasta: '2025-12-31',
    Cantidad: 1,
    Precio: 1480.5,
    TotalBs: 1480.5,
    FechaPago: '2025-12-18',
    MetodoPago: 'Efectivo',
    NumeroRecibo: 'S-0012',
    Estado: 'PAGADO',
    Observacion: '',
    CreadoEn: '2025-12-18',
    ActualizadoEn: '2025-12-18',
    ...partial,
  };
}

describe('1. Reporte de Cuentas por pagar — Verificación contable exacta (Jacob Klassen Nov 2026)', () => {
  it('Calcula exactamente saldo inicial 16,700.00, préstamos 8,768.00, pagos 0.00, cierre 25,468.00 y saldos acumulados por fila', () => {
    const acreedores = [makeAcreedor('JK', 'Jacob Klassen')];
    const deudas: Deuda[] = [
      // Historial anterior a Nov 2026 que resulta en 16,700.00 Bs exactos
      makeDeuda({
        ID: 'D-PRE-1',
        AcreedorID: 'JK',
        FechaInicial: '2026-08-10',
        CapitalInicial: 20000,
        Detalle: 'Préstamo agosto',
      }),
      makeDeuda({
        ID: 'D-PRE-2',
        AcreedorID: 'JK',
        FechaInicial: '2026-10-05',
        CapitalInicial: 1700,
        Detalle: 'Préstamo octubre',
      }),
      // Movimientos Noviembre 2026
      makeDeuda({
        ID: 'D-NOV-1',
        AcreedorID: 'JK',
        FechaInicial: '2026-11-07',
        CapitalInicial: 2500,
        Detalle: 'Préstamo 07/11',
      }),
      makeDeuda({
        ID: 'D-NOV-2',
        AcreedorID: 'JK',
        FechaInicial: '2026-11-24',
        CapitalInicial: 3000,
        Detalle: 'Préstamo 24/11',
      }),
      makeDeuda({
        ID: 'D-NOV-3',
        AcreedorID: 'JK',
        FechaInicial: '2026-11-26',
        CapitalInicial: 1568,
        Detalle: 'Préstamo 26/11',
      }),
      makeDeuda({
        ID: 'D-NOV-4',
        AcreedorID: 'JK',
        FechaInicial: '2026-11-28',
        CapitalInicial: 1700,
        Detalle: 'Préstamo 28/11',
      }),
      // Movimiento posterior al período (Dic 2026) — NO debe entrar al cierre de Nov 2026
      makeDeuda({
        ID: 'D-DIC-1',
        AcreedorID: 'JK',
        FechaInicial: '2026-12-03',
        CapitalInicial: 5000,
        Detalle: 'Préstamo diciembre',
      }),
    ];
    const pagos: PagoDeuda[] = [
      makePago({
        ID: 'P-PRE-1',
        AcreedorID: 'JK',
        DeudaID: 'D-PRE-1',
        FechaReal: '2026-09-15',
        ImportePago: 5000,
        Detalle: 'Pago septiembre',
      }),
    ];

    const report = buildCuentasPorPagarReportData({
      acreedores,
      deudas,
      pagos,
      periodMode: 'mensual',
      anio: 2026,
      mes: 11,
      desde: '',
      hasta: '',
      acreedorId: 'JK',
    });

    assert.equal(report.totales.saldoInicialBs, 16700);
    assert.equal(report.totales.prestamosPeriodoBs, 8768);
    assert.equal(report.totales.pagosPeriodoBs, 0);
    assert.equal(report.totales.saldoCierreBs, 25468);

    assert.equal(report.movimientos.length, 4);
    assert.deepEqual(
      report.movimientos.map((m) => ({
        fecha: m.fechaDisplay,
        prestamo: m.prestamo,
        saldoAcumulado: m.saldoAcumulado,
      })),
      [
        { fecha: '07/11/2026', prestamo: 2500, saldoAcumulado: 19200 },
        { fecha: '24/11/2026', prestamo: 3000, saldoAcumulado: 22200 },
        { fecha: '26/11/2026', prestamo: 1568, saldoAcumulado: 23768 },
        { fecha: '28/11/2026', prestamo: 1700, saldoAcumulado: 25468 },
      ]
    );

    // En Resumen por acreedor, Jacob Klassen en Bs aparece en UNA SOLA FILA consolidada
    assert.equal(report.resumenAcreedores.length, 1);
    assert.equal(report.resumenAcreedores[0].saldoInicial, 16700);
    assert.equal(report.resumenAcreedores[0].prestamosPeriodo, 8768);
    assert.equal(report.resumenAcreedores[0].pagosPeriodo, 0);
    assert.equal(report.resumenAcreedores[0].saldoCierre, 25468);
  });

  it('Separa estrictamente Bs y USD, conserva saldos negativos a favor de Tienda Ibnias e independiza préstamos PLAN sin duplicar', () => {
    const acreedores = [
      makeAcreedor('A1', 'Carlos'),
      makeAcreedor('A2', 'Banco Unión'),
    ];
    const deudas: Deuda[] = [
      makeDeuda({ ID: 'D1', AcreedorID: 'A1', Moneda: 'BS', FechaInicial: '2026-01-10', CapitalInicial: 1000 }),
      makeDeuda({ ID: 'D2', AcreedorID: 'A1', Moneda: 'USD', FechaInicial: '2026-01-12', CapitalInicial: 500, TipoCambioInicial: 6.96 }),
      makeDeuda({
        ID: 'D-PLAN',
        AcreedorID: 'A2',
        Moneda: 'USD',
        Modalidad: 'PLAN',
        Detalle: 'Crédito vehículo',
        FechaInicial: '2026-01-05',
        CapitalInicial: 10000,
        TipoCambioInicial: 6.96,
      }),
    ];
    const pagos: PagoDeuda[] = [
      // Sobrepago en Bs -> saldo negativo (-250 Bs) a favor de Tienda Ibnias
      makePago({
        ID: 'P1',
        AcreedorID: 'A1',
        DeudaID: 'D1',
        GrupoPagoID: 'GP-100',
        Moneda: 'BS',
        FechaReal: '2026-01-20',
        ImportePago: 1000,
        Detalle: 'Pago acumulado',
      }),
      makePago({
        ID: 'P2',
        AcreedorID: 'A1',
        DeudaID: '',
        GrupoPagoID: 'GP-100',
        Moneda: 'BS',
        FechaReal: '2026-01-20',
        ImportePago: 250,
        Detalle: 'Pago acumulado',
      }),
      // Pago cuota de préstamo PLAN (capital 800 + interés 100 = 900 pagado -> saldo capital = 9200)
      makePago({
        ID: 'P-PLAN-1',
        AcreedorID: 'A2',
        DeudaID: 'D-PLAN',
        TipoPago: 'PROGRAMADO',
        Moneda: 'USD',
        FechaReal: '2026-02-05',
        ImportePago: 900,
        Capital: 800,
        Interes: 100,
        TipoCambio: 6.96,
        Detalle: 'Cuota #1',
      }),
    ];

    const report = buildCuentasPorPagarReportData({
      acreedores,
      deudas,
      pagos,
      periodMode: 'todas',
      anio: 2026,
      mes: 2,
      desde: '',
      hasta: '',
    });

    // El pago acumulado GP-100 debe haberse colapsado en UN solo movimiento de 1,250 Bs
    const gpRow = report.movimientos.find((m) => m.grupoPagoId === 'GP-100');
    assert.ok(gpRow, 'Debe existir una sola fila colapsada para GP-100');
    assert.equal(gpRow!.devolucion, 1250);
    assert.equal(gpRow!.saldoAcumulado, -250);

    // Bs y USD completamente separados
    assert.equal(report.totales.saldoCierreBs, -250);
    assert.equal(report.totales.saldoCierreUsd, 9700); // 500 (A1 USD) + 9200 (A2 PLAN USD)

    // Resumen por acreedor: A1 BS (a favor), A1 USD, y A2 PLAN (independiente)
    assert.equal(report.resumenAcreedores.length, 3);
    const a1Bs = report.resumenAcreedores.find((r) => r.acreedorId === 'A1' && r.moneda === 'BS');
    assert.ok(a1Bs);
    assert.equal(a1Bs!.saldoCierre, -250);
    assert.equal(a1Bs!.esSaldoAFavor, true);

    const a2Plan = report.resumenAcreedores.find((r) => r.modalidad === 'PLAN');
    assert.ok(a2Plan);
    assert.equal(a2Plan!.saldoCierre, 9200);
  });

  it('Elimina por completo la sección inferior heredada Saldos al cierre en ReportesAdminModule', () => {
    const src = readSource('src/components/admin/ReportesAdminModule.tsx');
    assert.doesNotMatch(src, /Saldos al cierre \(/);
    assert.doesNotMatch(src, /activeClosingRows/);
  });
});

describe('2. Reporte de Sueldos — Conceptos reales, vistas y filtros', () => {
  it('Extrae conceptos reales históricos (aguinaldo, bono, finiquito) sin alterar datos ni duplicar observaciones', () => {
    const planillaDic = makePlanilla('PL-DEC', 2025, 12);

    const aguinaldo = resolveSalaryConceptAndNotes(
      makePlanillaLine({
        ID: 'L1',
        TrabajadorID: 'T1',
        NombreTrabajador: 'Ana Pérez',
        Observacion: 'Aguinaldo 2025',
      }),
      planillaDic
    );
    assert.equal(aguinaldo.concepto, 'Aguinaldo 2025');
    assert.equal(aguinaldo.observacionRestante, '');

    const bonoConNota = resolveSalaryConceptAndNotes(
      makePlanillaLine({
        ID: 'L2',
        TrabajadorID: 'T1',
        NombreTrabajador: 'Ana Pérez',
        Observacion: 'Bono escolar 2025 — Pago en efectivo',
      }),
      planillaDic
    );
    assert.equal(bonoConNota.concepto, 'Bono escolar 2025');
    assert.equal(bonoConNota.observacionRestante, 'Pago en efectivo');

    const sueldoRegular = resolveSalaryConceptAndNotes(
      makePlanillaLine({
        ID: 'L3',
        TrabajadorID: 'T1',
        NombreTrabajador: 'Ana Pérez',
        Periodo: 'PRIMERA',
        Observacion: 'Entregado en tienda',
      }),
      planillaDic
    );
    assert.equal(sueldoRegular.concepto, 'Sueldo — Diciembre 2025 (1ª quincena)');
    assert.equal(sueldoRegular.observacionRestante, 'Entregado en tienda');
  });

  it('Genera Todos los pagos y Resumen por trabajador con Todas las fechas y criterios PAGADO / TRABAJADO', () => {
    const trabajadores = [makeTrabajador('T1', 'Ana Pérez'), makeTrabajador('T2', 'Luis Gómez')];
    const planillas = [makePlanilla('PL-2025-12', 2025, 12), makePlanilla('PL-2026-01', 2026, 1)];
    const lineas = [
      makePlanillaLine({
        ID: 'L1',
        PlanillaID: 'PL-2025-12',
        TrabajadorID: 'T1',
        NombreTrabajador: 'Ana Pérez',
        TotalBs: 1480.5,
        FechaPago: '2025-12-18',
        Observacion: 'Aguinaldo 2025',
        Estado: 'PAGADO',
      }),
      makePlanillaLine({
        ID: 'L2',
        PlanillaID: 'PL-2026-01',
        TrabajadorID: 'T1',
        NombreTrabajador: 'Ana Pérez',
        TotalBs: 2500,
        FechaPago: '',
        Estado: 'PENDIENTE',
        Observacion: '',
      }),
      makePlanillaLine({
        ID: 'L3',
        PlanillaID: 'PL-2026-01',
        TrabajadorID: 'T2',
        NombreTrabajador: 'Luis Gómez',
        TotalBs: 3000,
        FechaPago: '2026-02-02',
        Estado: 'PAGADO',
        Observacion: 'Finiquito laboral',
      }),
    ];

    const allDates = buildSueldosReportData({
      trabajadores,
      planillas,
      lineas,
      periodMode: 'todas',
      anio: 2026,
      mes: 1,
      desde: '',
      hasta: '',
      trabajadorId: '',
      criterio: 'PAGADO',
    });

    assert.equal(allDates.pagos.length, 2);
    assert.equal(allDates.totalPagado, 4480.5);
    assert.equal(allDates.totalPendiente, 2500);
    assert.equal(allDates.resumenTrabajadores.length, 2);
    const ana = allDates.resumenTrabajadores.find((w) => w.trabajadorId === 'T1')!;
    assert.equal(ana.cantidadRegistros, 2);
    assert.equal(ana.totalPagado, 1480.5);
    assert.equal(ana.totalPendiente, 2500);

    // En Enero 2026: por fecha de pago (PAGADO) Luis pagó en Febrero (no entra),
    // pero por período de sueldo (TRABAJADO) sí pertenece a Enero 2026
    const janPagado = buildSueldosReportData({
      trabajadores,
      planillas,
      lineas,
      periodMode: 'mensual',
      anio: 2026,
      mes: 1,
      desde: '',
      hasta: '',
      trabajadorId: 'T2',
      criterio: 'PAGADO',
    });
    assert.equal(janPagado.pagos.length, 0);

    const janTrabajado = buildSueldosReportData({
      trabajadores,
      planillas,
      lineas,
      periodMode: 'mensual',
      anio: 2026,
      mes: 1,
      desde: '',
      hasta: '',
      trabajadorId: 'T2',
      criterio: 'TRABAJADO',
    });
    assert.equal(janTrabajado.pagos.length, 1);
    assert.equal(janTrabajado.pagos[0].concepto, 'Finiquito laboral');
  });
});

describe('3 y 4. Recibos unificados de Sueldos y Cuentas por pagar', () => {
  it('Formatea importes de recibos con símbolo de moneda detrás del importe', () => {
    assert.equal(formatReceiptBs(1480.5), '1,480.50\u00A0Bs');
    assert.equal(formatReceiptCurrency(500, 'USD'), '500.00\u00A0USD');
  });

  it('Renderiza recibo de Sueldos con 3 columnas en negrita, concepto real, sin Periodo redundante, moneda detrás del importe y ~25mm para firmas', () => {
    const line = makePlanillaLine({
      ID: 'L-AGUINALDO',
      PlanillaID: 'PL-2025-12',
      TrabajadorID: 'T1',
      NombreTrabajador: 'Ana Pérez',
      TotalBs: 1480.5,
      FechaPago: '2025-12-18',
      MetodoPago: 'Efectivo',
      NumeroRecibo: '00412',
      Observacion: 'Aguinaldo 2025',
    });
    const doc = buildSalaryReceiptDoc({
      line,
      planilla: makePlanilla('PL-2025-12', 2025, 12),
    });

    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc }));

    assert.match(html, /data-print-official-logo="true"/);
    assert.match(html, /Tienda Ibnias/i);
    assert.match(html, /RECIBO DE PAGO/);
    assert.match(html, /Recibo N° 00412/);
    assert.match(html, /Trabajador:/);
    assert.match(html, /Ana Pérez/);
    assert.match(html, /Método de pago:/);
    assert.doesNotMatch(html, /Periodo:/);
    assert.doesNotMatch(html, /Sueldo fijo \(Mensual\)/);
    assert.match(html, /data-salary-receipt-table="true"/);
    assert.match(html, /<th[^>]*font-bold[^>]*>Fecha<\/th>/);
    assert.match(html, /<th[^>]*font-bold[^>]*>Concepto<\/th>/);
    assert.match(html, /<th[^>]*font-bold[^>]*>Importe<\/th>/);
    assert.match(html, /18\/12\/2025/);
    assert.match(html, /Aguinaldo 2025/);
    assert.match(html, /1,480\.50\u00A0Bs/);
    assert.match(html, /TOTAL PAGADO/);
    // Observación no debe duplicar "Aguinaldo 2025"
    assert.doesNotMatch(html, /Observación:/);
    // ~25 mm de espacio libre para firmas
    assert.match(html, /data-salary-receipt-signatures="true"[^>]*class="[^"]*mt-\[25mm\]/);
    assert.match(html, /Pagado por — Tienda Ibnias/);
    assert.match(html, /Recibido conforme — Ana Pérez/);
  });

  it('Aplica encabezados en negrita (font-bold) y ~25mm para firmas también en recibos de Cuentas por pagar', () => {
    const docNormal: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: 'CP-0210',
      date: '15/03/2026',
      receipt: {
        moduleSubtitle: 'Cuentas por pagar',
        receiptLayout: 'normal-loan',
        metaLines: [
          { label: 'Cliente', value: 'Jacob Klassen' },
          { label: 'Método de pago', value: 'Banco' },
        ],
        detailRows: [],
        normalBalanceColumns: {
          fecha: '15/03/2026',
          saldoAnterior: formatReceiptBs(10000),
          importePagado: formatReceiptBs(2500),
          saldoRestante: formatReceiptBs(7500),
        },
        totalLabel: 'TOTAL PAGADO',
        totalValue: formatReceiptBs(2500),
      },
      showSignature: true,
    };

    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc: docNormal }));
    assert.match(html, /<th[^>]*font-bold[^>]*>Fecha<\/th>/);
    assert.match(html, /<th[^>]*font-bold[^>]*>Saldo anterior<\/th>/);
    assert.match(html, /<th[^>]*font-bold[^>]*>Importe pagado<\/th>/);
    assert.match(html, /<th[^>]*font-bold[^>]*>Saldo restante<\/th>/);
    assert.match(html, /2,500\.00\u00A0Bs/);
    assert.match(html, /data-normal-receipt-signatures="true"[^>]*class="[^"]*mt-\[25mm\]/);
  });
});
