import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ADMIN_MENU_ITEMS } from '../src/components/AdminView';
import { HistorialPostCierreModule } from '../src/components/admin/CierreMensualModule';
import {
  buildAuditDetailModel,
  classifyAuditOperation,
  countPendingAuditAdjustments,
  isClosureLifecycleAuditItem,
} from '../src/utils/historialPostCierreHelpers';
import { buildCuentasPorPagarReportData } from '../src/utils/cuentasPorPagarHelpers';
import {
  Acreedor,
  Deuda,
  HistorialPostCierreItem,
  PagoDeuda,
} from '../src/types';

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

describe('1. Botón Editar plan de pago en CuentasPorPagarModule', () => {
  it('Muestra icono de lápiz + "Editar plan de pago" en PC y tablet (md+) y solo icono en celular, con estilo blanco/borde/texto negro', () => {
    const src = readSource('src/components/admin/CuentasPorPagarModule.tsx');

    const planLabelMatches = src.match(/Editar plan de pago/g) || [];
    assert.ok(
      planLabelMatches.length >= 4,
      'Debe existir texto, title y aria-label "Editar plan de pago" en PC/tablet y móvil'
    );
    assert.match(
      src,
      /data-edit-plan-btn=\{isPlan \? 'true' : undefined\}/,
      'Debe marcar el botón de editar plan de pago'
    );
    assert.match(
      src,
      /h-9 w-9 md:w-auto md:px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-black/,
      'Debe usar fondo blanco, borde discreto, esquinas redondeadas, altura h-9 y texto negro'
    );
    assert.match(
      src,
      /<span className="hidden md:inline text-xs font-semibold text-black whitespace-nowrap">\s*Editar plan de pago\s*<\/span>/,
      'Debe mostrar el texto solo en tablet y PC (md+) y ocultar el texto en celular'
    );
  });
});

describe('2 y 3. Renombre Ajustes al cierre e indicador numérico ámbar de pendientes', () => {
  it('Renombra visiblemente Historial posterior al cierre a Ajustes al cierre dentro de CONTROL CONTABLE debajo de Cierre mensual', () => {
    const controlItems = ADMIN_MENU_ITEMS.filter((i) => i.group === 'control');
    assert.equal(controlItems.length, 2);
    assert.equal(controlItems[0].id, 'cierre_mensual');
    assert.equal(controlItems[0].label, 'Cierre mensual');
    assert.equal(controlItems[1].id, 'historial_post_cierre');
    assert.equal(controlItems[1].label, 'Ajustes al cierre');

    const adminViewSrc = readSource('src/components/AdminView.tsx');
    assert.ok(!adminViewSrc.includes('Historial posterior al cierre'));
    assert.ok(adminViewSrc.includes('data-pending-ajustes-badge="desktop"'));
    assert.ok(adminViewSrc.includes('data-pending-ajustes-badge="mobile"'));
    assert.ok(adminViewSrc.includes('bg-amber-100 text-amber-800'));
    assert.ok(adminViewSrc.includes('countPendingAuditAdjustments'));
  });

  it('Cuenta solo ajustes pendientes reales y excluye cierres y reaperturas normales de mes', () => {
    const items: HistorialPostCierreItem[] = [
      {
        ID: 'C-1',
        Fecha: '2026-02-01T10:00:00Z',
        Periodo: '2026-01',
        Anio: 2026,
        Mes: 1,
        Modulo: 'Cierres_Mensuales',
        Operacion: 'CERRAR_MES',
        Anterior: '{"Estado":"ABIERTO"}',
        Nuevo: '{"Estado":"CERRADO"}',
        Contabilizado: false,
      },
      {
        ID: 'C-2',
        Fecha: '2026-02-02T10:00:00Z',
        Periodo: '2026-01',
        Anio: 2026,
        Mes: 1,
        Modulo: 'Cierres_Mensuales',
        Operacion: 'admin.cierres.estado',
        Anterior: '{"Estado":"CERRADO"}',
        Nuevo: '{"Estado":"ABIERTO"}',
        Contabilizado: false,
      },
      {
        ID: 'A-1',
        Fecha: '2026-02-05T10:00:00Z',
        Periodo: '2026-01',
        Anio: 2026,
        Mes: 1,
        Modulo: 'admin.deudas',
        Operacion: 'IMPORTACION_HISTORICA',
        Anterior: '',
        Nuevo: '{"deudas":[]}',
        Contabilizado: false,
      },
      {
        ID: 'A-2',
        Fecha: '2026-02-06T10:00:00Z',
        Periodo: '2026-01',
        Anio: 2026,
        Mes: 1,
        Modulo: 'Ventas_Mensuales',
        Operacion: 'EDITAR',
        Anterior: '{"TotalVentas":1000}',
        Nuevo: '{"TotalVentas":1200}',
        Contabilizado: true,
      },
    ];

    assert.equal(isClosureLifecycleAuditItem(items[0]), true);
    assert.equal(isClosureLifecycleAuditItem(items[1]), true);
    assert.equal(isClosureLifecycleAuditItem(items[2]), false);
    assert.equal(isClosureLifecycleAuditItem(items[3]), false);

    assert.equal(countPendingAuditAdjustments(items), 1);

    const allDone = items.map((i) => (i.ID === 'A-1' ? { ...i, Contabilizado: true } : i));
    assert.equal(countPendingAuditAdjustments(allDone), 0);
  });
});

describe('4 y 5. Simplificación de Ajustes al cierre y confirmación de contabilización', () => {
  it('Clasifica cierres y reaperturas claramente sin rotularlos genéricamente como Modificación', () => {
    const cierre = classifyAuditOperation('admin.cierres.estado', {
      modulo: 'Cierres_Mensuales',
      anterior: '{"Estado":"ABIERTO"}',
      nuevo: '{"Estado":"CERRADO"}',
    });
    assert.equal(cierre.category, 'cierre');
    assert.equal(cierre.label, 'Cierre de mes');

    const reapertura = classifyAuditOperation('admin.cierres.estado', {
      modulo: 'Cierres_Mensuales',
      anterior: '{"Estado":"CERRADO"}',
      nuevo: '{"Estado":"ABIERTO"}',
    });
    assert.equal(reapertura.category, 'reapertura');
    assert.equal(reapertura.label, 'Reapertura de mes');
  });

  it('Usa Pendientes por defecto, oculta cierres normales de Pendientes y muestra mensaje exacto si no hay pendientes', () => {
    const onlyClosureItems: HistorialPostCierreItem[] = [
      {
        ID: 'C-ONLY',
        Fecha: '2026-02-01T10:00:00Z',
        Periodo: '2026-01',
        Anio: 2026,
        Mes: 1,
        Modulo: 'Cierres_Mensuales',
        Operacion: 'CERRAR_MES',
        Anterior: '{"Estado":"ABIERTO"}',
        Nuevo: '{"Estado":"CERRADO"}',
        Contabilizado: false,
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(HistorialPostCierreModule, {
        items: onlyClosureItems,
        onMarkContabilizado: async () => {},
      })
    );

    assert.ok(html.includes('Ajustes al cierre'));
    assert.ok(!html.includes('Historial posterior al cierre'));
    assert.ok(html.includes('No hay ajustes pendientes de contabilizar.'));
    assert.ok(html.includes('Pendientes (0)'));
    assert.ok(!html.includes('Confirmar contabilización'));
  });

  it('Configura ConfirmDialog con título, mensaje y botones exactos para Confirmar contabilización', () => {
    const src = readSource('src/components/admin/CierreMensualModule.tsx');
    assert.ok(!src.includes('Marcar contabilizado'));
    assert.ok(src.includes('Confirmar contabilización'));
    assert.ok(
      src.includes('¿Confirmas que este ajuste ya fue registrado o revisado en tu contabilidad?')
    );
    assert.ok(src.includes('cancelLabel="Cancelar"'));
    assert.ok(src.includes('confirmLabel="Confirmar"'));
    assert.ok(src.includes('<ConfirmDialog'));
  });
});

describe('6. Agrupación correcta de movimientos históricos por GrupoPagoID (caso Wilfred Hiebert)', () => {
  const acreedores: Acreedor[] = [
    {
      ID: 'ACR-WH',
      Nombre: 'Wilfred Hiebert',
      Telefono: '',
      Observacion: '',
      Activo: true,
      CreadoEn: '2025-11-01T00:00:00Z',
      ActualizadoEn: '2026-01-14T00:00:00Z',
    },
  ];

  const makeDeuda = (overrides: Partial<Deuda>): Deuda => ({
    ID: 'D-1',
    AcreedorID: 'ACR-WH',
    FechaInicial: '2025-11-01',
    Moneda: 'BS',
    CapitalInicial: 0,
    TipoCambioInicial: 1,
    CapitalInicialBs: 0,
    Modalidad: 'NORMAL',
    TasaAnual: 0,
    CuotaMensual: 0,
    IntervaloDias: 30,
    Detalle: '',
    MetodoRecepcion: 'Efectivo',
    Estado: 'ACTIVA',
    Observacion: '',
    NumeroRecibo: '',
    CreadoEn: '2025-11-01T00:00:00Z',
    ActualizadoEn: '2026-01-14T00:00:00Z',
    ...overrides,
  });

  const deudas: Deuda[] = [
    makeDeuda({
      ID: 'D-2025-A',
      FechaInicial: '2025-11-01',
      CapitalInicial: 5000,
      CapitalInicialBs: 5000,
      Detalle: 'Saldo anterior A',
      Estado: 'CANCELADA',
    }),
    makeDeuda({
      ID: 'D-2025-B',
      FechaInicial: '2025-12-01',
      CapitalInicial: 8454,
      CapitalInicialBs: 8454,
      Detalle: 'Saldo anterior B',
      Estado: 'CANCELADA',
    }),
    makeDeuda({
      ID: 'D-2026-1',
      FechaInicial: '2026-01-14',
      CapitalInicial: 9049.5,
      CapitalInicialBs: 9049.5,
      Detalle: 'Ganancia de Diciembre',
      Estado: 'ACTIVA',
    }),
  ];

  const makePago = (overrides: Partial<PagoDeuda>): PagoDeuda => ({
    ID: 'P-1',
    DeudaID: 'D-2025-A',
    AcreedorID: 'ACR-WH',
    CuotaID: '',
    FechaProgramada: '',
    FechaReal: '2026-01-12',
    TipoPago: 'ACUMULADO',
    Moneda: 'BS',
    ImportePago: 0,
    TipoCambio: 1,
    ImporteBs: 0,
    Interes: 0,
    Capital: 0,
    InteresBs: 0,
    CapitalBs: 0,
    SaldoAnterior: 0,
    SaldoRestante: 0,
    DiasInteres: 0,
    MetodoPago: 'Efectivo',
    NumeroRecibo: '',
    Detalle: 'SACADO',
    GrupoPagoID: '',
    CreadoEn: '2026-02-03T11:20:00Z',
    ActualizadoEn: '2026-02-03T11:20:00Z',
    Observacion: '',
    ...overrides,
  });

  const pagosDeudas: PagoDeuda[] = [
    makePago({
      ID: 'P-1A',
      DeudaID: 'D-2025-A',
      FechaReal: '2026-01-12',
      ImportePago: 5000,
      ImporteBs: 5000,
      Capital: 5000,
      CapitalBs: 5000,
      SaldoAnterior: 5000,
      SaldoRestante: 0,
      GrupoPagoID: 'GRP-20260112',
    }),
    makePago({
      ID: 'P-1B',
      DeudaID: 'D-2025-B',
      FechaReal: '2026-01-12',
      ImportePago: 4454,
      ImporteBs: 4454,
      Capital: 4454,
      CapitalBs: 4454,
      SaldoAnterior: 8454,
      SaldoRestante: 4000,
      GrupoPagoID: 'GRP-20260112',
    }),
    makePago({
      ID: 'P-2A',
      DeudaID: 'D-2025-B',
      FechaReal: '2026-01-14',
      ImportePago: 4000,
      ImporteBs: 4000,
      Capital: 4000,
      CapitalBs: 4000,
      SaldoAnterior: 4000,
      SaldoRestante: 0,
      GrupoPagoID: 'GRP-20260114',
    }),
    makePago({
      ID: 'P-2B',
      DeudaID: 'D-2026-1',
      FechaReal: '2026-01-14',
      ImportePago: 5049.5,
      ImporteBs: 5049.5,
      Capital: 5049.5,
      CapitalBs: 5049.5,
      SaldoAnterior: 9049.5,
      SaldoRestante: 4000,
      GrupoPagoID: 'GRP-20260114',
    }),
  ];

  it('Agrupa las 5 filas internas de la importación de Wilfred Hiebert en exactamente 3 movimientos reales incluso cuando la auditoría no copió GrupoPagoID', () => {
    const auditItem: HistorialPostCierreItem = {
      ID: 'AUD-WH-2026-01',
      Fecha: '2026-02-03T11:20:00Z',
      Periodo: '2026-01',
      Anio: 2026,
      Mes: 1,
      Modulo: 'admin.deudas',
      Operacion: 'IMPORTACION_HISTORICA',
      Anterior: '',
      Nuevo: JSON.stringify({
        deudas: [
          {
            ID: 'D-2026-1',
            AcreedorID: 'ACR-WH',
            Fecha: '2026-01-14',
            Moneda: 'BS',
            ImporteOriginal: 9049.5,
            Detalle: 'Ganancia de Diciembre',
          },
        ],
        pagos: [
          {
            AcreedorID: 'ACR-WH',
            DeudaID: 'D-2025-A',
            FechaReal: '2026-01-12',
            Moneda: 'BS',
            ImportePago: 5000,
            Detalle: 'SACADO',
          },
          {
            AcreedorID: 'ACR-WH',
            DeudaID: 'D-2025-B',
            FechaReal: '2026-01-12',
            Moneda: 'BS',
            ImportePago: 4454,
            Detalle: 'SACADO',
          },
          {
            AcreedorID: 'ACR-WH',
            DeudaID: 'D-2025-B',
            FechaReal: '2026-01-14',
            Moneda: 'BS',
            ImportePago: 4000,
            Detalle: 'SACADO',
          },
          {
            AcreedorID: 'ACR-WH',
            DeudaID: 'D-2026-1',
            FechaReal: '2026-01-14',
            Moneda: 'BS',
            ImportePago: 5049.5,
            Detalle: 'SACADO',
          },
        ],
      }),
      Contabilizado: false,
    };

    const detail = buildAuditDetailModel(auditItem, {
      acreedores,
      deudas,
      pagosDeudas,
    });

    assert.equal(detail.movements.length, 3);

    assert.equal(detail.movements[0].fechaLabel, '12/01/2026');
    assert.equal(detail.movements[0].detalle, 'SACADO');
    assert.equal(detail.movements[0].prestamo, 0);
    assert.equal(detail.movements[0].devolucion, 9454);

    assert.equal(detail.movements[1].fechaLabel, '14/01/2026');
    assert.equal(detail.movements[1].detalle, 'Ganancia de Diciembre');
    assert.equal(detail.movements[1].prestamo, 9049.5);
    assert.equal(detail.movements[1].devolucion, 0);

    assert.equal(detail.movements[2].fechaLabel, '14/01/2026');
    assert.equal(detail.movements[2].detalle, 'SACADO');
    assert.equal(detail.movements[2].prestamo, 0);
    assert.equal(detail.movements[2].devolucion, 9049.5);

    assert.equal(detail.currencyTotals.length, 1);
    assert.equal(detail.currencyTotals[0].totalPrestamos, 9049.5);
    assert.equal(detail.currencyTotals[0].totalDevoluciones, 18503.5);
    assert.equal(detail.currencyTotals[0].efectoNeto, -9454);
    assert.ok(
      detail.accountingEffectNote
        ?.replace(/\u00A0/g, ' ')
        .includes('reducción del saldo por pagar de 9,454.00 Bs')
    );
    assert.ok(detail.summaryText.includes('3 movimientos'));

    // Comparación directa con el reporte/extracto del cliente para enero 2026
    const report = buildCuentasPorPagarReportData({
      acreedores,
      deudas,
      pagos: pagosDeudas,
      periodMode: 'mensual',
      anio: 2026,
      mes: 1,
      desde: '2026-01-01',
      hasta: '2026-01-31',
      acreedorId: 'ACR-WH',
    });
    assert.equal(report.movimientos.length, detail.movements.length);
    assert.equal(report.totales.prestamosPeriodoBs, detail.currencyTotals[0].totalPrestamos);
    assert.equal(report.totales.pagosPeriodoBs, detail.currencyTotals[0].totalDevoluciones);
  });

  it('NO agrupa pagos distintos que solo comparten la misma fecha y el mismo detalle', () => {
    const distinctPagos: PagoDeuda[] = [
      makePago({
        ID: 'P-UNIQ-1',
        FechaReal: '2026-01-20',
        ImportePago: 1000,
        ImporteBs: 1000,
        Detalle: 'SACADO',
        GrupoPagoID: '',
      }),
      makePago({
        ID: 'P-UNIQ-2',
        FechaReal: '2026-01-20',
        ImportePago: 1000,
        ImporteBs: 1000,
        Detalle: 'SACADO',
        GrupoPagoID: '',
      }),
    ];

    const item: HistorialPostCierreItem = {
      ID: 'AUD-DISTINCT',
      Fecha: '2026-02-04T10:00:00Z',
      Periodo: '2026-01',
      Anio: 2026,
      Mes: 1,
      Modulo: 'admin.deudas',
      Operacion: 'IMPORTACION_HISTORICA',
      Anterior: '',
      Nuevo: JSON.stringify({
        pagos: [
          {
            ID: 'P-UNIQ-1',
            AcreedorID: 'ACR-WH',
            FechaReal: '2026-01-20',
            Moneda: 'BS',
            ImportePago: 1000,
            Detalle: 'SACADO',
          },
          {
            ID: 'P-UNIQ-2',
            AcreedorID: 'ACR-WH',
            FechaReal: '2026-01-20',
            Moneda: 'BS',
            ImportePago: 1000,
            Detalle: 'SACADO',
          },
        ],
      }),
      Contabilizado: false,
    };

    const detail = buildAuditDetailModel(item, {
      acreedores,
      deudas,
      pagosDeudas: distinctPagos,
    });

    assert.equal(detail.movements.length, 2, 'Dos pagos independientes nunca deben fusionarse');
    assert.equal(detail.movements[0].devolucion, 1000);
    assert.equal(detail.movements[1].devolucion, 1000);
  });
});
