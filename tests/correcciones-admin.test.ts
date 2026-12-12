import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CuentasPorPagarModule } from '../src/components/admin/CuentasPorPagarModule';
import {
  buildDeudaExtracto,
  buildLocalRegistroGeneralRawRows,
  enrichAndGroupRegistroGeneral,
  getScheduledMonthNameES,
  groupActiveNormalLoansByClient,
  resolveBackendReceiptNumber,
} from '../src/utils/cuentasPorPagarHelpers';
import {
  clearAdminReportsCache,
  fetchCachedReporteDeudas,
  fetchCachedReporteGeneral,
  getAdminReportsCacheStats,
  getCachedReporteDeudas,
  getCachedReporteGeneral,
  getCachedReporteSueldos,
  getCachedVentasComparar,
  getCachedVentasResumen,
  preloadDefaultAdminReports,
  refreshAffectedAdminReports,
} from '../src/sync/adminReportsCache';
import { clearAdminMemory } from '../src/sync/syncService';
import type { Acreedor, AdminMemoryData, Deuda, PagoDeuda, PlanPagoCuota } from '../src/types';

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeDeuda(overrides: Partial<Deuda> & { ID: string; AcreedorID: string }): Deuda {
  return {
    Modalidad: 'NORMAL',
    FechaInicial: '2026-01-10',
    Detalle: 'Préstamo',
    Moneda: 'BS',
    CapitalInicial: 1000,
    TasaAnual: 0,
    CuotaMensual: 0,
    IntervaloDias: 0,
    Estado: 'ACTIVA',
    Observacion: '',
    CreadoEn: '',
    ActualizadoEn: '',
    TipoCambioInicial: 1,
    CapitalInicialBs: 1000,
    MetodoRecepcion: 'Efectivo',
    NumeroRecibo: '',
    ...overrides,
  };
}

describe('1 & 3. Menús administrativos verticales e icono UserRound en Clientes', () => {
  it('AdminSubmenuGrid renderiza siempre en una sola columna vertical (escritorio y móvil)', () => {
    const src = readSource('src/components/admin/AdminUiPrimitives.tsx');
    assert.match(src, /data-admin-submenu-layout="vertical"/);
    assert.match(src, /flex flex-col gap-2 w-full/);
    const submenuBlock = src.slice(src.indexOf('export const AdminSubmenuGrid'));
    assert.doesNotMatch(submenuBlock, /sm:grid-cols-2|sm:grid-cols-3|xl:grid-cols-4/);
  });

  it('Cuentas por pagar ordena Préstamos, Clientes (UserRound) y Registro general', () => {
    const src = readSource('src/components/admin/CuentasPorPagarModule.tsx');
    const gridIdx = src.indexOf('<AdminSubmenuGrid');
    const block = src.slice(gridIdx, gridIdx + 1200);
    const idxPrestamos = block.indexOf("title: 'Préstamos'");
    const idxClientes = block.indexOf("title: 'Clientes'");
    const idxRegistro = block.indexOf("title: 'Registro general'");

    assert.ok(idxPrestamos > -1, 'Debe existir acceso Préstamos');
    assert.ok(idxClientes > idxPrestamos, 'Clientes debe ir debajo de Préstamos');
    assert.ok(idxRegistro > idxClientes, 'Registro general debe ir debajo de Clientes');
    assert.match(block, /icon:\s*<UserRound\s*\/>/, 'Clientes debe usar icono UserRound');
    assert.doesNotMatch(block, /<Landmark/, 'Clientes no debe usar Landmark');
  });

  it('Sueldos, Ventas y Reportes mantienen el orden vertical solicitado', () => {
    const sueldos = readSource('src/components/admin/SueldosModule.tsx');
    const sBlock = sueldos.slice(
      sueldos.indexOf('<AdminSubmenuGrid'),
      sueldos.indexOf('<AdminSubmenuGrid') + 800
    );
    assert.ok(
      sBlock.indexOf("title: 'Planillas de sueldos'") < sBlock.indexOf("title: 'Trabajadores'")
    );

    const ventas = readSource('src/components/admin/VentasUtilidadesModule.tsx');
    const vBlock = ventas.slice(
      ventas.indexOf('<AdminSubmenuGrid'),
      ventas.indexOf('<AdminSubmenuGrid') + 1500
    );
    assert.ok(
      vBlock.indexOf("title: 'Registro mensual'") < vBlock.indexOf("title: 'Historial mensual'")
    );
    assert.ok(
      vBlock.indexOf("title: 'Historial mensual'") <
        vBlock.indexOf("title: 'Resumen por periodo'")
    );
    assert.ok(
      vBlock.indexOf("title: 'Resumen por periodo'") <
        vBlock.indexOf("title: 'Comparación anual'")
    );

    const reportes = readSource('src/components/admin/ReportesAdminModule.tsx');
    const rBlock = reportes.slice(
      reportes.indexOf('<AdminSubmenuGrid'),
      reportes.indexOf('<AdminSubmenuGrid') + 1200
    );
    assert.ok(
      rBlock.indexOf("title: 'Reporte general'") < rBlock.indexOf("title: 'Cuentas por pagar'")
    );
    assert.ok(
      rBlock.indexOf("title: 'Cuentas por pagar'") < rBlock.indexOf("title: 'Sueldos'")
    );
  });
});

describe('2. Préstamos normales agrupados por cliente y Planes de pago', () => {
  const acreedores: Acreedor[] = [
    {
      ID: 'A1',
      Nombre: 'Jacob Klassen',
      Telefono: '',
      Observacion: '',
      Activo: true,
      CreadoEn: '',
      ActualizadoEn: '',
    },
    {
      ID: 'A2',
      Nombre: 'María López',
      Telefono: '',
      Observacion: '',
      Activo: true,
      CreadoEn: '',
      ActualizadoEn: '',
    },
    {
      ID: 'A3',
      Nombre: 'Cliente Sin Deudas',
      Telefono: '',
      Observacion: '',
      Activo: true,
      CreadoEn: '',
      ActualizadoEn: '',
    },
  ];

  const deudas: Deuda[] = [
    ...Array.from({ length: 10 }, (_, idx) =>
      makeDeuda({
        ID: `D-JK-${idx + 1}`,
        AcreedorID: 'A1',
        Modalidad: 'NORMAL',
        FechaInicial: `2026-01-${String(idx + 1).padStart(2, '0')}`,
        Detalle: `Préstamo ${idx + 1}`,
        Moneda: 'BS',
        CapitalInicial: idx === 0 ? 18185 : 14444.44,
        CapitalInicialBs: idx === 0 ? 18185 : 14444.44,
      })
    ),
    makeDeuda({
      ID: 'D-ML-BS',
      AcreedorID: 'A2',
      Modalidad: 'NORMAL',
      FechaInicial: '2026-02-01',
      Detalle: 'Capital operativo Bs',
      Moneda: 'BS',
      CapitalInicial: 5000,
      CapitalInicialBs: 5000,
    }),
    makeDeuda({
      ID: 'D-ML-USD',
      AcreedorID: 'A2',
      Modalidad: 'NORMAL',
      FechaInicial: '2026-02-05',
      Detalle: 'Importación USD',
      Moneda: 'USD',
      CapitalInicial: 1200,
      TipoCambioInicial: 7,
      CapitalInicialBs: 8400,
    }),
    makeDeuda({
      ID: 'D-ML-PLAN',
      AcreedorID: 'A2',
      Modalidad: 'PLAN',
      FechaInicial: '2026-01-10',
      Detalle: 'Plan camioneta',
      Moneda: 'USD',
      CapitalInicial: 10000,
      TipoCambioInicial: 7,
      CapitalInicialBs: 70000,
      TasaAnual: 8,
      CuotaMensual: 500,
      IntervaloDias: 30,
    }),
    makeDeuda({
      ID: 'D-A3-CANC',
      AcreedorID: 'A3',
      Modalidad: 'NORMAL',
      FechaInicial: '2025-11-01',
      Detalle: 'Cancelada',
      Moneda: 'BS',
      CapitalInicial: 1000,
      Estado: 'CANCELADA',
    }),
  ];

  const pagosA3: PagoDeuda[] = [
    {
      ID: 'P-A3-CANC',
      DeudaID: 'D-A3-CANC',
      AcreedorID: 'A3',
      CuotaID: '',
      TipoPago: 'NORMAL',
      FechaReal: '2025-12-01',
      FechaProgramada: '',
      DiasInteres: 0,
      NumeroRecibo: 'CP-0001',
      Detalle: 'Cancelación total',
      Moneda: 'BS',
      TipoCambio: 1,
      SaldoAnterior: 1000,
      ImportePago: 1000,
      Interes: 0,
      Capital: 1000,
      SaldoRestante: 0,
      ImporteBs: 1000,
      InteresBs: 0,
      CapitalBs: 1000,
      MetodoPago: 'Efectivo',
      Observacion: '',
      CreadoEn: '',
      ActualizadoEn: '',
    },
  ];

  it('agrupa préstamos normales activos por cliente, separa Bs y USD, y excluye clientes sin deudas activas', () => {
    const groups = groupActiveNormalLoansByClient({ acreedores, deudas, pagos: pagosA3 });
    assert.equal(groups.length, 2);

    const jacob = groups.find((g) => g.acreedorId === 'A1');
    assert.ok(jacob);
    assert.equal(jacob.nombre, 'Jacob Klassen');
    assert.equal(jacob.activeCount, 10);
    assert.equal(jacob.saldoBs, 148184.96);
    assert.equal(jacob.saldoUsd, 0);

    const maria = groups.find((g) => g.acreedorId === 'A2');
    assert.ok(maria);
    assert.equal(maria.activeCount, 2, 'No debe incluir préstamos con modalidad PLAN');
    assert.equal(maria.saldoBs, 5000);
    assert.equal(maria.saldoUsd, 1200);

    const sinDeudas = groups.find((g) => g.acreedorId === 'A3');
    assert.equal(sinDeudas, undefined, 'No debe incluir clientes sin deudas activas');
  });

  it('renderiza la pantalla Préstamos con PLANES DE PAGO y PRÉSTAMOS NORMALES agrupados por cliente', () => {
    const adminData: AdminMemoryData = {
      acreedores,
      deudas,
      planes_pago: [],
      pagos_deudas: pagosA3,
      trabajadores: [],
      planillas: [],
      planillas_detalle: [],
      ventas_mensuales: [],
      versiones: {},
      snapshots: {},
      lastSyncedAt: '2026-06-01T10:00:00Z',
    };

    const html = renderToStaticMarkup(
      React.createElement(CuentasPorPagarModule, {
        token: 'tok-1',
        adminKey: 'adm-1',
        adminData,
        syncing: false,
        syncError: null,
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
        initialSection: 'planes',
      })
    );

    assert.ok(html.includes('PLANES DE PAGO'));
    assert.ok(html.includes('PRÉSTAMOS NORMALES'));
    assert.ok(html.includes('Plan camioneta'));
    assert.ok(html.includes('Jacob Klassen'));
    assert.ok(html.includes('10 deudas activas'));
    assert.ok(!html.includes('Cliente Sin Deudas'), 'Clientes sin deudas activas no aparecen en Préstamos');
  });
});

describe('4. Precarga administrativa compartida, deduplicación, actualización y limpieza', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearAdminReportsCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearAdminReportsCache();
  });

  it('precarga reportes al desbloquear, reutiliza caché sin re-descargar, refresca en segundo plano y limpia al bloquear', async () => {
    const calls: string[] = [];
    let deudasVersion = 1;

    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      const action = String(body.action || '');
      calls.push(action);

      let data: unknown = {};
      if (action === 'admin.reportes.general') {
        data = {
          periodo: { tipo: 'MENSUAL', desde: '2026-07-01', hasta: '2026-07-31' },
          ventas: {
            MesesRegistrados: 1,
            registros: [],
            totales: {
              VentasEfectivo: 0,
              VentasBanco: 0,
              VentasCuenta: 0,
              TotalVentas: 5000,
              Utilidades: 1500,
              Compras: 2000,
            },
          },
          sueldos: { totalBs: 1000, pagadoBs: 1000, lineas: [] },
          deudas: {
            totales: { PrestamosBs: 3000, PagosBs: 500, InteresesBs: 0, CapitalBs: 500 },
            registroGeneral: [],
            saldosAlCierre: [],
          },
          totales: {
            VentasBs: 5000,
            UtilidadesBs: 1500,
            ComprasBs: 2000,
            SueldosPagadosBs: 1000,
            PagosAcreedoresBs: 500,
            InteresesBs: 0,
            CapitalBs: 500,
            TotalDesembolsosBs: 1500,
          },
        };
      } else if (action === 'admin.reportes.deudas') {
        data = {
          periodo: { tipo: 'ANUAL', desde: '2026-01-01', hasta: '2026-12-31' },
          totales: {
            PrestamosBs: 10000 * deudasVersion,
            PagosBs: 2500,
            InteresesBs: 0,
            CapitalBs: 2500,
          },
          registroGeneral: [],
          saldosAlCierre: [],
        };
      } else if (action === 'admin.reportes.sueldos') {
        data = {
          periodo: { tipo: 'MENSUAL', desde: '2026-07-01', hasta: '2026-07-31' },
          criterio: 'PAGADO',
          totalBs: 1000,
          pagadoBs: 1000,
          lineas: [],
        };
      } else if (action === 'admin.ventas.resumen') {
        data = {
          periodo: { tipo: 'ANUAL', anio: 2026 },
          registros: [],
          totales: {
            VentasEfectivo: 0,
            VentasBanco: 0,
            VentasCuenta: 0,
            TotalVentas: 5000,
            Utilidades: 1500,
            Compras: 2000,
          },
        };
      } else if (action === 'admin.ventas.comparar') {
        data = {
          Anio: 2026,
          AnioAnterior: 2025,
          Meses: [],
          TotalActual: {
            VentasEfectivo: 0,
            VentasBanco: 0,
            VentasCuenta: 0,
            TotalVentas: 5000,
            Utilidades: 1500,
            Compras: 2000,
          },
          TotalAnterior: {
            VentasEfectivo: 0,
            VentasBanco: 0,
            VentasCuenta: 0,
            TotalVentas: 4000,
            Utilidades: 1200,
            Compras: 1800,
          },
        };
      }

      return new Response(JSON.stringify({ success: true, data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await preloadDefaultAdminReports('tok-1', 'adm-1', new Date(2026, 6, 15));

    assert.ok(getCachedReporteDeudas({ Anio: 2026 }), 'Registro general anual precargado');
    assert.ok(getCachedReporteGeneral({ Anio: 2026, Mes: 7 }), 'Reporte general mensual precargado');
    assert.ok(getCachedReporteDeudas({ Anio: 2026, Mes: 7 }), 'Reporte deudas mensual precargado');
    assert.ok(
      getCachedReporteSueldos({ Anio: 2026, Mes: 7, Criterio: 'PAGADO' }),
      'Reporte sueldos mensual precargado'
    );
    assert.ok(getCachedVentasResumen({ Anio: 2026 }), 'Resumen anual de ventas precargado');
    assert.ok(
      getCachedVentasComparar({ Anio: 2026, AnioAnterior: 2025 }),
      'Comparación anual precargada'
    );

    const callsAfterPreload = calls.length;
    assert.equal(callsAfterPreload, 6);

    const cachedGeneral = await fetchCachedReporteGeneral('tok-1', 'adm-1', { Anio: 2026, Mes: 7 });
    const cachedDeudas = await fetchCachedReporteDeudas('tok-1', 'adm-1', { Anio: 2026 });
    assert.equal(cachedGeneral.fromCache, true);
    assert.equal(cachedDeudas.fromCache, true);
    assert.equal(calls.length, callsAfterPreload, 'No debe volver a consultar si ya está en caché');

    const [r1, r2] = await Promise.all([
      fetchCachedReporteDeudas('tok-1', 'adm-1', { Anio: 2025 }),
      fetchCachedReporteDeudas('tok-1', 'adm-1', { Anio: 2025 }),
    ]);
    assert.equal(r1.success, true);
    assert.equal(r2.success, true);
    assert.equal(
      calls.length,
      callsAfterPreload + 1,
      'Dos solicitudes simultáneas al mismo filtro comparten 1 sola petición'
    );

    deudasVersion = 2;
    await refreshAffectedAdminReports(['deudas', 'pagos_deudas'], 'tok-1', 'adm-1');
    assert.equal(getCachedReporteDeudas({ Anio: 2026 })?.totales.PrestamosBs, 20000);

    clearAdminMemory();
    const stats = getAdminReportsCacheStats();
    assert.deepEqual(stats, {
      general: 0,
      deudas: 0,
      sueldos: 0,
      ventasResumen: 0,
      ventasComparar: 0,
    });
  });

  it('deriva Registro general local desde memoria sincronizada y nunca muestra totales Bs 0.00 temporales sin datos cargados', () => {
    const acreedores: Acreedor[] = [
      {
        ID: 'A1',
        Nombre: 'Carlos Ruiz',
        Telefono: '',
        Observacion: '',
        Activo: true,
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ];
    const deudas: Deuda[] = [
      makeDeuda({
        ID: 'D1',
        AcreedorID: 'A1',
        FechaInicial: '2026-04-10',
        Detalle: 'Compra mercadería',
        Moneda: 'USD',
        CapitalInicial: 2000,
        TipoCambioInicial: 7,
        CapitalInicialBs: 14000,
        MetodoRecepcion: 'Banco',
      }),
    ];
    const raw = buildLocalRegistroGeneralRawRows({
      acreedores,
      deudas,
      pagos: [],
      filterType: 'anio',
      anio: 2026,
      mes: 4,
      desde: '2026-01-01',
      hasta: '2026-12-31',
    });
    const enriched = enrichAndGroupRegistroGeneral({ rawRows: raw, acreedores, deudas, pagos: [] });
    assert.equal(enriched.rows.length, 1);
    assert.equal(enriched.totals.prestamosUsd, 2000);
    assert.equal(enriched.totals.prestamosBs, 0);

    // Cuando todavía no hay ni caché ni lastSyncedAt, Registro general muestra "—" en lugar de "Bs 0,00"
    const emptyAdminData: AdminMemoryData = {
      acreedores: [],
      deudas: [],
      planes_pago: [],
      pagos_deudas: [],
      trabajadores: [],
      planillas: [],
      planillas_detalle: [],
      ventas_mensuales: [],
      versiones: {},
      snapshots: {},
      lastSyncedAt: null,
    };
    const unloadedHtml = renderToStaticMarkup(
      React.createElement(CuentasPorPagarModule, {
        token: 'tok-1',
        adminKey: 'adm-1',
        adminData: emptyAdminData,
        syncing: false,
        syncError: null,
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
        initialSection: 'registro',
      })
    );
    assert.ok(!unloadedHtml.includes('Bs 0,00'), 'No debe mostrar Bs 0,00 temporal antes de cargar');
    assert.ok(!unloadedHtml.includes('$ 0,00'), 'No debe mostrar $ 0,00 temporal antes de cargar');
  });
});

describe('5. Extracto contable: columna Detalle con mes programado para cuotas', () => {
  it('extrae el mes programado en español sin desfase de zona horaria', () => {
    assert.equal(getScheduledMonthNameES('2026-07-01'), 'Julio');
    assert.equal(getScheduledMonthNameES('2026-08-31'), 'Agosto');
    assert.equal(getScheduledMonthNameES('2026-12-15'), 'Diciembre');
  });

  it('muestra detalle original en fila inicial, mes de FechaProgramada en cuotas (aun pagadas en otro mes), y detalle en pagos extraordinarios/normales', () => {
    const planDeuda = makeDeuda({
      ID: 'DP1',
      AcreedorID: 'A1',
      Modalidad: 'PLAN',
      FechaInicial: '2026-06-15',
      Detalle: 'Crédito maquinaria',
      Moneda: 'USD',
      CapitalInicial: 5000,
      TipoCambioInicial: 7,
      CapitalInicialBs: 35000,
      TasaAnual: 10,
      CuotaMensual: 500,
      IntervaloDias: 30,
      NumeroRecibo: 'CP-0001',
    });

    const cuotas: PlanPagoCuota[] = [
      {
        ID: 'C1',
        DeudaID: 'DP1',
        NumeroCuota: 1,
        FechaProgramada: '2026-07-15',
        DiasAcumulados: 30,
        DiasPeriodo: 30,
        SaldoAnterior: 5000,
        PagoPrevisto: 500,
        InteresPrevisto: 41.67,
        CapitalPrevisto: 458.33,
        SaldoPrevisto: 4541.67,
        Estado: 'PAGADA',
        PagoID: 'P1',
        ActualizadoEn: '',
      },
      {
        ID: 'C2',
        DeudaID: 'DP1',
        NumeroCuota: 2,
        FechaProgramada: '2026-08-15',
        DiasAcumulados: 61,
        DiasPeriodo: 31,
        SaldoAnterior: 4541.67,
        PagoPrevisto: 500,
        InteresPrevisto: 38.5,
        CapitalPrevisto: 461.5,
        SaldoPrevisto: 4080.17,
        Estado: 'PENDIENTE',
        PagoID: '',
        ActualizadoEn: '',
      },
      {
        ID: 'C3',
        DeudaID: 'DP1',
        NumeroCuota: 3,
        FechaProgramada: '2026-09-15',
        DiasAcumulados: 92,
        DiasPeriodo: 31,
        SaldoAnterior: 4080.17,
        PagoPrevisto: 500,
        InteresPrevisto: 34.0,
        CapitalPrevisto: 466.0,
        SaldoPrevisto: 3614.17,
        Estado: 'PENDIENTE',
        PagoID: '',
        ActualizadoEn: '',
      },
    ];

    const pagos: PagoDeuda[] = [
      {
        ID: 'P1',
        DeudaID: 'DP1',
        AcreedorID: 'A1',
        CuotaID: 'C1',
        TipoPago: 'PROGRAMADO',
        FechaReal: '2026-08-03',
        FechaProgramada: '2026-07-15',
        DiasInteres: 49,
        NumeroRecibo: 'CP-0010',
        Detalle: 'Pago cuota #1',
        Moneda: 'USD',
        TipoCambio: 7,
        SaldoAnterior: 5000,
        ImportePago: 500,
        Interes: 41.67,
        Capital: 458.33,
        SaldoRestante: 4541.67,
        ImporteBs: 3500,
        InteresBs: 291.69,
        CapitalBs: 3208.31,
        MetodoPago: 'Banco',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
      {
        ID: 'P2',
        DeudaID: 'DP1',
        AcreedorID: 'A1',
        CuotaID: '',
        TipoPago: 'EXTRAORDINARIO',
        FechaReal: '2026-08-10',
        FechaProgramada: '',
        DiasInteres: 0,
        NumeroRecibo: 'CP-0011',
        Detalle: 'Abono directo a capital',
        Moneda: 'USD',
        TipoCambio: 7,
        SaldoAnterior: 4541.67,
        ImportePago: 1000,
        Interes: 0,
        Capital: 1000,
        SaldoRestante: 3541.67,
        ImporteBs: 7000,
        InteresBs: 0,
        CapitalBs: 7000,
        MetodoPago: 'Efectivo',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ];

    const extractoCompleto = buildDeudaExtracto({
      deuda: planDeuda,
      pagos,
      cuotas,
      mode: 'completo',
      todayISO: '2026-08-20',
    });

    assert.equal(extractoCompleto.rows.length, 5);
    assert.equal(extractoCompleto.rows[0].detalle, 'Crédito maquinaria');
    assert.equal(
      extractoCompleto.rows[1].detalle,
      'Julio',
      'Cuota de julio pagada en agosto debe mostrar Julio'
    );
    assert.equal(extractoCompleto.rows[1].recibo, 'CP-0010', 'El recibo interno se conserva intacto');
    assert.equal(extractoCompleto.rows[2].detalle, 'Abono directo a capital');
    assert.equal(extractoCompleto.rows[3].detalle, 'Agosto');
    assert.equal(extractoCompleto.rows[3].estado, 'Vencido');
    assert.equal(extractoCompleto.rows[4].detalle, 'Septiembre');
    assert.equal(extractoCompleto.rows[4].estado, 'Pendiente');
  });
});

describe('6. Correlativos de recibos CP del backend', () => {
  it('conserva recibos históricos y toma estrictamente el correlativo CP asignado por backend sin inventar IDs', () => {
    const fromTop = resolveBackendReceiptNumber({
      responseObj: { NumeroRecibo: 'CP-0042' },
    });
    assert.equal(fromTop, 'CP-0042');

    const syncedPagos: PagoDeuda[] = [
      {
        ID: 'P-1',
        DeudaID: 'D-1',
        AcreedorID: 'A1',
        CuotaID: '',
        TipoPago: 'NORMAL',
        GrupoPagoID: 'GP-2026-09',
        FechaReal: '2026-09-01',
        FechaProgramada: '',
        DiasInteres: 0,
        NumeroRecibo: 'CP-0043',
        Detalle: 'Pago acumulado',
        Moneda: 'BS',
        TipoCambio: 1,
        SaldoAnterior: 500,
        ImportePago: 500,
        Interes: 0,
        Capital: 500,
        SaldoRestante: 0,
        ImporteBs: 500,
        InteresBs: 0,
        CapitalBs: 500,
        MetodoPago: 'Efectivo',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
      {
        ID: 'P-2',
        DeudaID: 'D-2',
        AcreedorID: 'A1',
        CuotaID: '',
        TipoPago: 'NORMAL',
        GrupoPagoID: 'GP-2026-09',
        FechaReal: '2026-09-01',
        FechaProgramada: '',
        DiasInteres: 0,
        NumeroRecibo: 'CP-0043',
        Detalle: 'Pago acumulado',
        Moneda: 'BS',
        TipoCambio: 1,
        SaldoAnterior: 700,
        ImportePago: 300,
        Interes: 0,
        Capital: 300,
        SaldoRestante: 400,
        ImporteBs: 300,
        InteresBs: 0,
        CapitalBs: 300,
        MetodoPago: 'Efectivo',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ];
    const fromSyncedGroup = resolveBackendReceiptNumber({
      responseObj: { GrupoPagoID: 'GP-2026-09' },
      syncedPagos,
      grupoPagoId: 'GP-2026-09',
    });
    assert.equal(fromSyncedGroup, 'CP-0043');

    const missing = resolveBackendReceiptNumber({
      responseObj: { ID: 'P-999' },
      pagoId: 'P-999',
    });
    assert.equal(missing, '');
  });
});
