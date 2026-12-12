import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  formatBs,
  formatCurrency,
  formatReceiptBs,
  formatReceiptCurrency,
  formatReceiptUsd,
  formatUsd,
} from '../src/utils/adminFormat';
import { buildDeudaExtracto } from '../src/utils/cuentasPorPagarHelpers';
import { resolveGeneralReportAuditMetrics } from '../src/utils/reportesGeneralHelpers';
import { AdminSubmenuGrid } from '../src/components/admin/AdminUiPrimitives';
import { VentasUtilidadesModule } from '../src/components/admin/VentasUtilidadesModule';
import { SueldosModule } from '../src/components/admin/SueldosModule';
import {
  AdminMemoryData,
  Deuda,
  PagoDeuda,
  Planilla,
  PlanillaDetalle,
  PlanPagoCuota,
} from '../src/types';

const ROOT = path.resolve(process.cwd());
function readSource(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function emptyAdminData(): AdminMemoryData {
  return {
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
    loadedModules: [
      'acreedores',
      'deudas',
      'planes_pago',
      'pagos_deudas',
      'trabajadores',
      'planillas',
      'planillas_detalle',
      'ventas_mensuales',
    ],
  };
}

describe('Mejoras visuales, funcionales y reportes administrativos', () => {
  it('10. Unifica formato de moneda con el símbolo detrás del importe (Bs y $ sin $us)', () => {
    assert.equal(formatBs(290505.61), '290,505.61\u00A0Bs');
    assert.equal(formatUsd(18138), '18,138.00\u00A0$');
    assert.equal(formatCurrency(500, 'USD'), '500.00\u00A0$');
    assert.equal(formatReceiptBs(1480.5), '1,480.50\u00A0Bs');
    assert.equal(formatReceiptUsd(500), '500.00\u00A0$');
    assert.equal(formatReceiptCurrency(1480.5, 'BS'), '1,480.50\u00A0Bs');
    assert.equal(formatReceiptCurrency(500, 'USD'), '500.00\u00A0$');

    const cxpSrc = readSource('src/components/admin/CuentasPorPagarModule.tsx');
    assert.doesNotMatch(cxpSrc, /\$us/);
  });

  it('1 y 9. AdminSubmenuGrid distingue botón primario (#D20201) y secundarios (#FFFFFF + Liquid Glass neutro)', () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminSubmenuGrid, {
        items: [
          {
            id: 'prim',
            variant: 'primary',
            title: 'Registro mensual',
            meta: 'Registrar ventas, utilidades y compras.',
            icon: React.createElement('span', null, 'P'),
            onClick: () => {},
          },
          {
            id: 'sec',
            variant: 'secondary',
            title: 'Historial mensual',
            meta: '3 meses',
            icon: React.createElement('span', null, 'S'),
            onClick: () => {},
          },
        ],
      })
    );
    assert.match(html, /data-submenu-variant="primary"[^>]*bg-\[#D20201\]/);
    assert.match(html, /data-submenu-variant="secondary"[^>]*bg-white/);
    assert.match(html, /liquid-glass-icon/);

    const css = readSource('src/index.css');
    assert.match(css, /\.liquid-glass-icon\s*\{/);
    assert.match(css, /\.liquid-glass-icon-active\s*\{/);
  });

  it('2 y 3. Renombra módulo a Reportes y reemplaza Acreedor por Cliente en UI y exportaciones', () => {
    const reportesSrc = readSource('src/components/admin/ReportesAdminModule.tsx');
    const cierreSrc = readSource('src/components/admin/CierreMensualModule.tsx');
    assert.match(reportesSrc, /Por cliente/);
    assert.doesNotMatch(reportesSrc, /Por acreedor|Sin acreedores|Acreedor'\s*\}|header:\s*'Acreedor'/);
    assert.doesNotMatch(cierreSrc, />\s*Acreedor\s*</);
  });

  it('7. Extracto de préstamo con plan muestra TOTALES REALES en reales y TOTALES DEL PLAN en completo sin duplicar pagos', () => {
    const deuda: Deuda = {
      ID: 'D-PLAN-1',
      AcreedorID: 'A1',
      Modalidad: 'PLAN',
      FechaInicial: '2026-01-01',
      Detalle: 'Préstamo maquinaria',
      Moneda: 'USD',
      CapitalInicial: 1000,
      TasaAnual: 12,
      CuotaMensual: 550,
      IntervaloDias: 30,
      Estado: 'ACTIVA',
      Observacion: '',
      CreadoEn: '',
      ActualizadoEn: '',
      TipoCambioInicial: 6.96,
      CapitalInicialBs: 6960,
      MetodoRecepcion: 'Efectivo',
      NumeroRecibo: '',
    };
    const cuotas: PlanPagoCuota[] = [
      {
        ID: 'C1',
        DeudaID: 'D-PLAN-1',
        NumeroCuota: 1,
        FechaProgramada: '2026-02-01',
        DiasAcumulados: 30,
        DiasPeriodo: 30,
        SaldoAnterior: 1000,
        CapitalPrevisto: 500,
        InteresPrevisto: 50,
        PagoPrevisto: 550,
        SaldoPrevisto: 500,
        Estado: 'PAGADA',
        PagoID: 'P1',
        ActualizadoEn: '',
      },
      {
        ID: 'C2',
        DeudaID: 'D-PLAN-1',
        NumeroCuota: 2,
        FechaProgramada: '2026-03-01',
        DiasAcumulados: 60,
        DiasPeriodo: 30,
        SaldoAnterior: 500,
        CapitalPrevisto: 500,
        InteresPrevisto: 25,
        PagoPrevisto: 525,
        SaldoPrevisto: 0,
        Estado: 'PENDIENTE',
        PagoID: '',
        ActualizadoEn: '',
      },
    ];
    const pagos: PagoDeuda[] = [
      {
        ID: 'P1',
        DeudaID: 'D-PLAN-1',
        AcreedorID: 'A1',
        CuotaID: 'C1',
        TipoPago: 'PROGRAMADO',
        FechaReal: '2026-02-01',
        FechaProgramada: '2026-02-01',
        DiasInteres: 30,
        NumeroRecibo: 'REC-001',
        Moneda: 'USD',
        TipoCambio: 6.96,
        ImportePago: 550,
        ImporteBs: 3828,
        Interes: 50,
        InteresBs: 348,
        Capital: 500,
        CapitalBs: 3480,
        SaldoAnterior: 1000,
        SaldoRestante: 500,
        MetodoPago: 'Efectivo',
        Detalle: 'Cuota #1',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ];

    const realExtracto = buildDeudaExtracto({
      deuda,
      pagos,
      cuotas,
      mode: 'reales',
      todayISO: '2026-02-15',
    });
    assert.equal(realExtracto.totalsLabel, 'TOTALES REALES');
    assert.equal(realExtracto.totalPagadoReal, 550);
    assert.equal(realExtracto.totalInteresReal, 50);
    assert.equal(realExtracto.totalCapitalReal, 500);
    assert.equal(realExtracto.saldoActual, 500);

    const planExtracto = buildDeudaExtracto({
      deuda,
      pagos,
      cuotas,
      mode: 'completo',
      todayISO: '2026-02-15',
    });
    assert.equal(planExtracto.totalsLabel, 'TOTALES DEL PLAN');
    // Pago real (550) + cuota pendiente (525) = 1075 sin duplicar cuota 1
    assert.equal(planExtracto.totalPagadoPlan, 1075);
    assert.equal(planExtracto.totalInteresPlan, 75);
    assert.equal(planExtracto.totalCapitalPlan, 1000);
    assert.equal(planExtracto.saldoFinalProyectado, 0);
  });

  it('6. Auditoría de Reporte general limita fechas de corte futuras, evita Compras==Ventas y separa sueldos pendientes', () => {
    const baseData = emptyAdminData();
    const planilla: Planilla = {
      ID: 'PL-1',
      Anio: 2026,
      Mes: 12,
      Estado: 'ABIERTA',
      Observacion: '',
      CreadoEn: '',
      ActualizadoEn: '',
    };
    baseData.planillas = [planilla];
    const lineas: PlanillaDetalle[] = [
      {
        ID: 'L1',
        PlanillaID: 'PL-1',
        TrabajadorID: 'T1',
        NombreTrabajador: 'Carlos',
        Periodo: 'MENSUAL',
        TipoSueldo: 'FIJO',
        FechaDesde: '2026-12-01',
        FechaHasta: '2026-12-31',
        Cantidad: 1,
        Precio: 3000,
        TotalBs: 3000,
        Estado: 'PAGADO',
        FechaPago: '2026-12-05',
        MetodoPago: 'Efectivo',
        NumeroRecibo: 'REC-101',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
      {
        ID: 'L2',
        PlanillaID: 'PL-1',
        TrabajadorID: 'T2',
        NombreTrabajador: 'Lucía',
        Periodo: 'MENSUAL',
        TipoSueldo: 'FIJO',
        FechaDesde: '2026-12-01',
        FechaHasta: '2026-12-31',
        Cantidad: 1,
        Precio: 1500,
        TotalBs: 1500,
        Estado: 'PENDIENTE',
        FechaPago: '',
        MetodoPago: '',
        NumeroRecibo: '',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ];
    baseData.planillas_detalle = lineas;
    baseData.deudas = [
      {
        ID: 'D-PAST',
        AcreedorID: 'A1',
        Modalidad: 'NORMAL',
        FechaInicial: '2026-12-02',
        Detalle: 'Préstamo real',
        Moneda: 'BS',
        CapitalInicial: 2000,
        TasaAnual: 0,
        CuotaMensual: 0,
        IntervaloDias: 30,
        Estado: 'ACTIVA',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
        TipoCambioInicial: 1,
        CapitalInicialBs: 2000,
        MetodoRecepcion: 'Efectivo',
        NumeroRecibo: '',
      },
      {
        ID: 'D-FUTURE',
        AcreedorID: 'A1',
        Modalidad: 'NORMAL',
        FechaInicial: '2026-12-28',
        Detalle: 'Préstamo futuro',
        Moneda: 'BS',
        CapitalInicial: 5000,
        TasaAnual: 0,
        CuotaMensual: 0,
        IntervaloDias: 30,
        Estado: 'ACTIVA',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
        TipoCambioInicial: 1,
        CapitalInicialBs: 5000,
        MetodoRecepcion: 'Efectivo',
        NumeroRecibo: '',
      },
    ];

    const audited = resolveGeneralReportAuditMetrics(
      {
        periodo: { Anio: 2026, Mes: 12 },
        deudas: {
          recibidas: [],
          pagos: [],
          acreedores: [],
          registroGeneral: [],
          totales: {
            PrestamosBs: 2000,
            PagosBs: 0,
            InteresBs: 0,
            CapitalBs: 0,
            RegistroPrestamoBs: 2000,
            RegistroDevolucionBs: 0,
            SaldoBs: 7000,
            SaldoUSD: 0,
          },
        },
        sueldos: {
          lineas: [],
          trabajadores: [],
          totalBs: 3000,
          pagadoBs: 3000,
        },
        ventas: {
          registros: [
            {
              ID: 'V1',
              Anio: 2026,
              Mes: 12,
              VentasEfectivo: 6000,
              VentasBanco: 4000,
              VentasCuenta: 0,
              TotalVentas: 10000,
              Utilidades: 2500,
              Compras: 7500,
              Observacion: '',
              CreadoEn: '',
              ActualizadoEn: '',
            },
          ],
          totales: {
            VentasEfectivo: 6000,
            VentasBanco: 4000,
            VentasCuenta: 0,
            TotalVentas: 10000,
            Utilidades: 2500,
            Compras: 7500,
            MargenUtilidades: 25,
          },
          MesesRegistrados: 1,
        },
        criterioVentas: 'MENSUAL',
        totales: {
          SueldosPagadosBs: 3000,
          PagosAcreedoresBs: 0,
          InteresesBs: 0,
          CapitalBs: 0,
          TotalDesembolsosBs: 3000,
          VentasBs: 10000,
          UtilidadesBs: 2500,
          ComprasBs: 10000, // Simula bug donde ComprasBs repite VentasBs
        },
      },
      baseData,
      {
        periodMode: 'mensual',
        anio: 2026,
        mes: 12,
        desde: '',
        hasta: '',
        todayISO: '2026-12-12',
      }
    );

    assert.equal(audited.cutoffISO, '2026-12-12');
    assert.equal(audited.isFutureCutoffClamped, true);
    assert.equal(audited.ventasBs, 10000);
    assert.equal(audited.comprasBs, 7500);
    assert.equal(audited.sueldosPagadoBs, 3000);
    assert.equal(audited.sueldosPendienteBs, 1500);
    assert.equal(audited.sueldosTotalBs, 4500);
    assert.equal(audited.overrideSaldoCierreBs, 2000);
  });

  it('9. Home de Ventas y Sueldos muestran mes calendario actual y jerarquía primaria/secundaria', () => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    const data = emptyAdminData();
    data.ventas_mensuales = [
      {
        ID: 'V-PAST',
        Anio: currentYear - 1,
        Mes: 1,
        VentasEfectivo: 9000,
        VentasBanco: 0,
        VentasCuenta: 0,
        TotalVentas: 9000,
        Utilidades: 3000,
        Compras: 6000,
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ];
    data.planillas = [
      {
        ID: 'PL-PAST',
        Anio: currentYear - 1,
        Mes: 1,
        Estado: 'CERRADA',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ];

    const ventasHtml = renderToStaticMarkup(
      React.createElement(VentasUtilidadesModule, {
        token: 't',
        adminKey: 'k',
        adminData: data,
        syncing: false,
        syncError: null,
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );
    assert.match(ventasHtml, /Registro mensual/);
    assert.match(ventasHtml, /Sin registro/);
    assert.doesNotMatch(ventasHtml, new RegExp(`Enero ${currentYear - 1}`));

    const sueldosHtml = renderToStaticMarkup(
      React.createElement(SueldosModule, {
        token: 't',
        adminKey: 'k',
        adminData: data,
        syncing: false,
        syncError: null,
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );
    assert.match(sueldosHtml, /Planillas de sueldos/);
    assert.match(sueldosHtml, /Sin planilla/);
    assert.ok(currentYear > 2020 && currentMonth >= 1);
  });
});
