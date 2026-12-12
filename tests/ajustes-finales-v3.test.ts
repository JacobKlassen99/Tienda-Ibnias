import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BRAND_ACTIVE_HEX,
  BRAND_HOVER_HEX,
  BRAND_PRIMARY_HEX,
  BRAND_SOFT_HEX,
  OFFICIAL_APP_ICON_URL,
  OFFICIAL_LOGO_URL,
} from '../src/utils/brandAssets';
import {
  buildSalaryReceiptDoc,
  buildSueldosReportData,
} from '../src/utils/sueldosHelpers';
import {
  buildCuentasPorPagarReportData,
} from '../src/utils/cuentasPorPagarHelpers';
import {
  PrintableSheetBody,
  type PrintableDocument,
} from '../src/components/admin/PrintDocumentModal';
import { ReportesAdminModule } from '../src/components/admin/ReportesAdminModule';
import type {
  Acreedor,
  AdminMemoryData,
  Deuda,
  PagoDeuda,
  Planilla,
  PlanillaDetalle,
  Trabajador,
} from '../src/types';

const readSource = (relPath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

function makeWorker(id: string, nombre: string, activo: boolean): Trabajador {
  return {
    ID: id,
    Nombre: nombre,
    Activo: activo,
    RecibeSueldo: true,
    TipoSueldo: 'FIJO',
    ImporteMensual: 3000,
    PrecioHora: 0,
    FrecuenciaPago: 'MENSUAL',
    MetodoPago: 'Efectivo',
    Observacion: '',
    CreadoEn: '2025-01-01T00:00:00Z',
    ActualizadoEn: '2025-01-01T00:00:00Z',
  };
}

function makePlanilla(id: string, anio: number, mes: number): Planilla {
  return {
    ID: id,
    Anio: anio,
    Mes: mes,
    Estado: 'CERRADA',
    Observacion: '',
    CreadoEn: `${anio}-${String(mes).padStart(2, '0')}-01T00:00:00Z`,
    ActualizadoEn: `${anio}-${String(mes).padStart(2, '0')}-01T00:00:00Z`,
  };
}

function makeLine(overrides: Partial<PlanillaDetalle>): PlanillaDetalle {
  return {
    ID: overrides.ID || 'LIN-1',
    PlanillaID: overrides.PlanillaID || 'PL-1',
    TrabajadorID: overrides.TrabajadorID || 'TR-1',
    NombreTrabajador: overrides.NombreTrabajador || 'Ana Pérez',
    TipoSueldo: overrides.TipoSueldo || 'FIJO',
    Periodo: overrides.Periodo || 'MENSUAL',
    FechaDesde: overrides.FechaDesde || '2026-03-01',
    FechaHasta: overrides.FechaHasta || '2026-03-31',
    Cantidad: overrides.Cantidad ?? 1,
    Precio: overrides.Precio ?? 3000,
    TotalBs: overrides.TotalBs ?? 3000,
    Estado: overrides.Estado || 'PAGADO',
    FechaPago: overrides.FechaPago || '2026-03-31',
    MetodoPago: overrides.MetodoPago || 'Efectivo',
    NumeroRecibo: overrides.NumeroRecibo || 'SU-0100',
    Observacion: overrides.Observacion || '',
    CreadoEn: '2026-03-01T00:00:00Z',
    ActualizadoEn: '2026-03-31T00:00:00Z',
  };
}

function makeAcreedor(id: string, nombre: string): Acreedor {
  return {
    ID: id,
    Nombre: nombre,
    Telefono: '',
    Observacion: '',
    Activo: true,
    CreadoEn: '2025-01-01T00:00:00Z',
    ActualizadoEn: '2025-01-01T00:00:00Z',
  };
}

function makeDeuda(overrides: Partial<Deuda>): Deuda {
  return {
    ID: overrides.ID || 'D-1',
    AcreedorID: overrides.AcreedorID || 'A-1',
    Modalidad: overrides.Modalidad || 'NORMAL',
    FechaInicial: overrides.FechaInicial || '2026-01-10',
    Moneda: overrides.Moneda || 'BS',
    CapitalInicial: overrides.CapitalInicial ?? 1000,
    TasaAnual: overrides.TasaAnual ?? 0,
    CuotaMensual: overrides.CuotaMensual ?? 0,
    IntervaloDias: overrides.IntervaloDias ?? 0,
    TipoCambioInicial: overrides.TipoCambioInicial ?? 1,
    CapitalInicialBs: overrides.CapitalInicialBs ?? (overrides.CapitalInicial ?? 1000),
    MetodoRecepcion: overrides.MetodoRecepcion || 'Efectivo',
    NumeroRecibo: overrides.NumeroRecibo || '',
    Detalle: overrides.Detalle || 'Préstamo',
    Estado: overrides.Estado || 'ACTIVA',
    Observacion: overrides.Observacion || '',
    CreadoEn: '2026-01-10T00:00:00Z',
    ActualizadoEn: '2026-01-10T00:00:00Z',
  };
}

function makePago(overrides: Partial<PagoDeuda>): PagoDeuda {
  const importe = overrides.ImportePago ?? 500;
  const interes = overrides.Interes ?? 0;
  const capital = overrides.Capital ?? importe;
  return {
    ID: overrides.ID || 'P-1',
    DeudaID: overrides.DeudaID ?? 'D-1',
    AcreedorID: overrides.AcreedorID || 'A-1',
    CuotaID: overrides.CuotaID || '',
    GrupoPagoID: overrides.GrupoPagoID || '',
    FechaReal: overrides.FechaReal || '2026-02-10',
    FechaProgramada: overrides.FechaProgramada || '',
    DiasInteres: overrides.DiasInteres ?? 0,
    TipoPago: overrides.TipoPago || 'NORMAL',
    Moneda: overrides.Moneda || 'BS',
    SaldoAnterior: overrides.SaldoAnterior ?? 0,
    ImportePago: importe,
    Interes: interes,
    Capital: capital,
    SaldoRestante: overrides.SaldoRestante ?? 0,
    TipoCambio: overrides.TipoCambio ?? 1,
    ImporteBs: overrides.ImporteBs ?? importe,
    InteresBs: overrides.InteresBs ?? interes,
    CapitalBs: overrides.CapitalBs ?? capital,
    MetodoPago: overrides.MetodoPago || 'Efectivo',
    NumeroRecibo: overrides.NumeroRecibo || 'CP-0100',
    Detalle: overrides.Detalle || 'Pago',
    Observacion: overrides.Observacion || '',
    CreadoEn: '2026-02-10T00:00:00Z',
    ActualizadoEn: '2026-02-10T00:00:00Z',
  };
}

describe('1 y 2. Logotipo rojo transparente v3 y color institucional #D20201', () => {
  it('Define el logotipo rojo transparente, conserva icono glass PWA y usa la paleta #D20201', () => {
    assert.equal(OFFICIAL_LOGO_URL, '/brand/logo-tienda-ibnias-red-v3.png?v=3');
    assert.equal(OFFICIAL_APP_ICON_URL, '/brand/app-icon-ibnias-v2.png?v=2');
    assert.equal(BRAND_PRIMARY_HEX, '#D20201');
    assert.equal(BRAND_HOVER_HEX, '#B80201');
    assert.equal(BRAND_ACTIVE_HEX, '#9E0101');
    assert.equal(BRAND_SOFT_HEX, '#FFF2F2');

    const logoPath = path.resolve(process.cwd(), 'public/brand/logo-tienda-ibnias-red-v3.png');
    assert.ok(fs.existsSync(logoPath), 'Debe existir public/brand/logo-tienda-ibnias-red-v3.png');
    assert.ok(fs.statSync(logoPath).size > 5000);

    // PWA install button conserva azul estilo iOS (#007AFF)
    const pwaSrc = readSource('src/components/PWAInstallPrompt.tsx');
    assert.match(pwaSrc, /#007AFF/);
  });

  it('Elimina residuos del antiguo borgoña #8B1E2D / #881337 en los módulos principales', () => {
    const files = [
      'src/index.css',
      'src/components/Navbar.tsx',
      'src/components/LoginView.tsx',
      'src/components/AdminView.tsx',
      'src/components/admin/AdminUiPrimitives.tsx',
      'src/components/admin/PrintDocumentModal.tsx',
      'src/components/admin/CuentasPorPagarModule.tsx',
      'src/components/admin/ReportesAdminModule.tsx',
      'src/utils/adminFormat.ts',
    ];
    for (const file of files) {
      const src = readSource(file);
      assert.doesNotMatch(src, /#8B1E2D|#881337|#731a27/i, `${file} no debe conservar el borgoña antiguo`);
    }
  });
});

describe('3. CustomSelect con scroll automático a la opción seleccionada y marca Check', () => {
  it('Implementa centrado automático en escritorio y móvil y resalta la opción seleccionada con #FFF2F2/#D20201 y Check', () => {
    const src = readSource('src/components/CustomSelect.tsx');
    assert.match(src, /scrollOptionWithinContainer/);
    assert.match(src, /useLayoutEffect/);
    assert.match(src, /bg-\[#FFF2F2\] text-\[#D20201\] font-semibold/);
    assert.match(src, /strokeWidth=\{2\.5\}/);
    assert.match(src, /scrollOptionWithinContainer\(activeContainer, el, 'center'\)/);
    assert.match(src, /aria-selected=\{isSelected\}/);
  });
});

describe('4. Recibo de Sueldos con tabla de 6 columnas y datos reales de horas/precio', () => {
  const planillaMarzo = makePlanilla('PL-2026-03', 2026, 3);

  it('Sueldo por hora real: muestra Fecha | Concepto | Observación | Horas | Precio/hora | Importe y sin bloque inferior de Observación', () => {
    const line = makeLine({
      TipoSueldo: 'HORA',
      Cantidad: 96.5,
      Precio: 25,
      TotalBs: 2412.5,
      FechaPago: '2026-03-31',
      Observacion: 'Turno mañana y apoyo inventario',
    });
    const doc = buildSalaryReceiptDoc({ line, planilla: planillaMarzo });

    assert.equal(doc.notes, undefined, 'No debe duplicar bloque Observación debajo de TOTAL PAGADO');
    assert.equal(doc.receipt?.salaryTableRow?.horas, '96.50');
    assert.equal(doc.receipt?.salaryTableRow?.precioHora, '25.00\u00A0Bs');
    assert.equal(doc.receipt?.salaryTableRow?.observacion, 'Turno mañana y apoyo inventario');
    assert.equal(doc.receipt?.salaryTableRow?.concepto, 'Sueldo por hora — Marzo 2026');

    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc }));
    const headers = ['Fecha', 'Concepto', 'Observación', 'Horas', 'Precio/hora', 'Importe'];
    let lastIdx = -1;
    for (const h of headers) {
      const idx = html.indexOf(`>${h}</th>`);
      assert.ok(idx > lastIdx, `Columna "${h}" debe existir y mantener el orden exacto`);
      lastIdx = idx;
    }
    assert.ok(html.includes('>96.50</td>'));
    assert.ok(html.includes('25.00\u00A0Bs'));
    assert.ok(html.includes('2,412.50\u00A0Bs'));
    assert.doesNotMatch(html, /Observación:<\/span>/, 'No debe renderizar bloque inferior de Observación');
  });

  it('Sueldo fijo, Aguinaldo, Bono, Finiquito o histórico sin Precio real muestran — en Horas y Precio/hora sin inventar tarifas', () => {
    const fixedDoc = buildSalaryReceiptDoc({
      line: makeLine({
        TipoSueldo: 'FIJO',
        Cantidad: 1,
        Precio: 3000,
        TotalBs: 3000,
        Observacion: '',
      }),
      planilla: planillaMarzo,
    });
    assert.equal(fixedDoc.receipt?.salaryTableRow?.horas, '—');
    assert.equal(fixedDoc.receipt?.salaryTableRow?.precioHora, '—');
    assert.equal(fixedDoc.receipt?.salaryTableRow?.observacion, '—');

    // Aguinaldo a trabajador por hora: NO debe mostrar horas ni precio/hora
    const aguinaldoDoc = buildSalaryReceiptDoc({
      line: makeLine({
        TipoSueldo: 'HORA',
        Cantidad: 1,
        Precio: 1500,
        TotalBs: 1500,
        Observacion: 'Aguinaldo de Navidad 2025 - pago completo',
      }),
      planilla: planillaMarzo,
    });
    assert.equal(aguinaldoDoc.receipt?.salaryTableRow?.concepto, 'Aguinaldo de Navidad 2025');
    assert.equal(aguinaldoDoc.receipt?.salaryTableRow?.observacion, 'pago completo');
    assert.equal(aguinaldoDoc.receipt?.salaryTableRow?.horas, '—');
    assert.equal(aguinaldoDoc.receipt?.salaryTableRow?.precioHora, '—');

    // Registro histórico con TipoSueldo=HORA pero Precio=0 (Cantidad auxiliar): NO inventa Precio/hora ni muestra horas falsas
    const historicNoRateDoc = buildSalaryReceiptDoc({
      line: makeLine({
        TipoSueldo: 'HORA',
        Cantidad: 1,
        Precio: 0,
        TotalBs: 1850,
        Observacion: 'Pago histórico migrado',
      }),
      planilla: planillaMarzo,
    });
    assert.equal(historicNoRateDoc.receipt?.salaryTableRow?.horas, '—');
    assert.equal(historicNoRateDoc.receipt?.salaryTableRow?.precioHora, '—');
  });
});

describe('5. Recibos de Cuentas por pagar con columna Concepto después de Fecha', () => {
  it('Normal: renderiza Fecha | Concepto | Detalle | Saldo anterior | Importe pagado | Saldo restante sin Concepto arriba', () => {
    const doc: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: '00201',
      date: '11/11/2026',
      showSignature: true,
      receipt: {
        moduleSubtitle: 'Cuentas por pagar',
        receiptLayout: 'normal-loan',
        metaLines: [
          { label: 'Cliente', value: 'Juan Carlos' },
          { label: 'Método de pago', value: 'Efectivo' },
        ],
        detailRows: [],
        normalBalanceColumns: {
          fecha: '11/11/2026',
          concepto: 'Pagado',
          detalle: '—',
          saldoAnterior: '5,163.56\u00A0Bs',
          importePagado: '5,163.61\u00A0Bs',
          saldoRestante: '-0.05\u00A0Bs',
        },
        totalLabel: 'TOTAL PAGADO',
        totalValue: '5,163.61\u00A0Bs',
      },
    };
    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc }));
    const cols = ['Fecha', 'Concepto', 'Detalle', 'Saldo anterior', 'Importe pagado', 'Saldo restante'];
    let last = -1;
    for (const c of cols) {
      const idx = html.indexOf(`>${c}</th>`);
      assert.ok(idx > last, `Columna ${c} faltante o desordenada`);
      last = idx;
    }
    assert.ok(html.includes('>Pagado</td>'));
    assert.doesNotMatch(html, /Concepto:<\/span>/, 'Concepto no debe aparecer en el bloque superior');
  });

  it('Plan de pagos: renderiza Fecha | Concepto | Detalle | Saldo anterior | Interés | Capital | Saldo pendiente', () => {
    const doc: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: '00202',
      date: '15/03/2026',
      showSignature: true,
      receipt: {
        moduleSubtitle: 'Cuentas por pagar',
        receiptLayout: 'plan-loan',
        metaLines: [
          { label: 'Cliente', value: 'Banco Mercantil' },
          { label: 'Método de pago', value: 'Transferencia' },
        ],
        detailRows: [],
        planBreakdownColumns: {
          fecha: '15/03/2026',
          concepto: 'Crédito hipotecario — Cuota #3 (15/03/2026)',
          detalle: '—',
          saldoAnterior: '10,000.00\u00A0USD',
          interes: '100.00\u00A0USD',
          capital: '900.00\u00A0USD',
          saldoPendiente: '9,100.00\u00A0USD',
        },
        totalLabel: 'TOTAL PAGADO',
        totalValue: '1,000.00\u00A0USD',
        exchangeLines: [
          { label: 'TC', value: '12.05' },
          { label: 'Equiv. Bs', value: '12,050.00\u00A0Bs' },
        ],
      },
    };
    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc }));
    const cols = [
      'Fecha',
      'Concepto',
      'Detalle',
      'Saldo anterior',
      'Interés',
      'Capital',
      'Saldo pendiente',
    ];
    let last = -1;
    for (const c of cols) {
      const idx = html.indexOf(`>${c}</th>`);
      assert.ok(idx > last, `Columna ${c} faltante o desordenada en plan`);
      last = idx;
    }
    assert.doesNotMatch(html, /Concepto:<\/span>/);
  });
});

describe('6. Reporte de Sueldos: filtro Activos / Inactivos / Todos y simplificación', () => {
  const trabajadores = [
    makeWorker('T1', 'Ana Activa', true),
    makeWorker('T2', 'Luis Inactivo', false),
  ];
  const planillas = [makePlanilla('PL-2025-12', 2025, 12), makePlanilla('PL-2026-03', 2026, 3)];
  const lineas = [
    makeLine({
      ID: 'L1',
      PlanillaID: 'PL-2025-12',
      TrabajadorID: 'T1',
      NombreTrabajador: 'Ana Activa',
      FechaPago: '2025-12-30',
      TotalBs: 3000,
    }),
    makeLine({
      ID: 'L2',
      PlanillaID: 'PL-2025-12',
      TrabajadorID: 'T2',
      NombreTrabajador: 'Luis Inactivo',
      FechaPago: '2025-12-30',
      TotalBs: 2500,
    }),
    makeLine({
      ID: 'L3',
      PlanillaID: 'PL-2026-03',
      TrabajadorID: 'T2',
      NombreTrabajador: 'Luis Inactivo',
      FechaPago: '2026-03-20',
      TotalBs: 1200,
      Estado: 'PENDIENTE',
    }),
  ];

  it('Evalúa el estado actual del trabajador en cualquier período (Activos, Inactivos, Todos) recalculando totales', () => {
    const activos = buildSueldosReportData({
      trabajadores,
      planillas,
      lineas,
      periodMode: 'anual',
      anio: 2025,
      mes: 12,
      desde: '',
      hasta: '',
      criterio: 'PAGADO',
      workerStatusFilter: 'ACTIVOS',
    });
    assert.equal(activos.pagos.length, 1);
    assert.equal(activos.pagos[0].nombre, 'Ana Activa');
    assert.equal(activos.totalPagado, 3000);
    assert.equal(activos.totalTrabajadores, 1);

    const inactivos = buildSueldosReportData({
      trabajadores,
      planillas,
      lineas,
      periodMode: 'todas',
      anio: 2026,
      mes: 3,
      desde: '',
      hasta: '',
      criterio: 'PAGADO',
      workerStatusFilter: 'INACTIVOS',
    });
    assert.equal(inactivos.pagos.length, 1);
    assert.equal(inactivos.pagos[0].nombre, 'Luis Inactivo');
    assert.equal(inactivos.totalPagado, 2500);
    assert.equal(inactivos.totalPendiente, 1200);
    assert.equal(inactivos.resumenTrabajadores.length, 1);

    const todos = buildSueldosReportData({
      trabajadores,
      planillas,
      lineas,
      periodMode: 'todas',
      anio: 2026,
      mes: 3,
      desde: '',
      hasta: '',
      criterio: 'PAGADO',
      workerStatusFilter: 'TODOS',
    });
    assert.equal(todos.pagos.length, 2);
    assert.equal(todos.totalPagado, 5500);
    assert.equal(todos.totalTrabajadores, 2);
  });
});

describe('7 y 8. Reporte de Cuentas por pagar: Con saldo / Sin saldo / Todos, períodos históricos y 1 fila por acreedor', () => {
  const acreedores = [
    makeAcreedor('A1', 'Carlos Saldado'),
    makeAcreedor('A2', 'Elena Anticipo'),
    makeAcreedor('A3', 'Pedro Dual'),
    makeAcreedor('A4', 'Banco Plan'),
  ];
  const deudas = [
    // A1: préstamo en Enero 2026, pagado totalmente en Marzo 2026
    makeDeuda({ ID: 'D-A1', AcreedorID: 'A1', FechaInicial: '2026-01-10', Moneda: 'BS', CapitalInicial: 1000 }),
    // A2: préstamo en Enero 2026, sobrepagado en Febrero 2026 (saldo negativo -200 Bs = a favor de Tienda Ibnias)
    makeDeuda({ ID: 'D-A2', AcreedorID: 'A2', FechaInicial: '2026-01-15', Moneda: 'BS', CapitalInicial: 500 }),
    // A3: cuenta BS en cero y cuenta USD con saldo +400 USD (NO deben compensarse ni considerarse sin saldo)
    makeDeuda({ ID: 'D-A3-BS', AcreedorID: 'A3', FechaInicial: '2026-01-10', Moneda: 'BS', CapitalInicial: 300 }),
    makeDeuda({ ID: 'D-A3-USD', AcreedorID: 'A3', FechaInicial: '2026-01-12', Moneda: 'USD', CapitalInicial: 400 }),
    // A4: plan de pagos pendiente
    makeDeuda({
      ID: 'D-A4-PLAN',
      AcreedorID: 'A4',
      Modalidad: 'PLAN',
      FechaInicial: '2026-01-05',
      Moneda: 'USD',
      CapitalInicial: 2000,
      Detalle: 'Crédito equipo',
    }),
  ];
  const pagos = [
    makePago({ ID: 'P-A1', DeudaID: 'D-A1', AcreedorID: 'A1', FechaReal: '2026-03-05', Moneda: 'BS', ImportePago: 1000 }),
    makePago({ ID: 'P-A2', DeudaID: 'D-A2', AcreedorID: 'A2', FechaReal: '2026-02-10', Moneda: 'BS', ImportePago: 700 }),
    makePago({ ID: 'P-A3-BS', DeudaID: 'D-A3-BS', AcreedorID: 'A3', FechaReal: '2026-01-20', Moneda: 'BS', ImportePago: 300 }),
    makePago({
      ID: 'P-A4-1',
      DeudaID: 'D-A4-PLAN',
      AcreedorID: 'A4',
      FechaReal: '2026-02-05',
      TipoPago: 'PROGRAMADO',
      Moneda: 'USD',
      ImportePago: 550,
      Interes: 50,
      Capital: 500,
    }),
  ];

  it('Con saldo incluye saldo positivo, saldo negativo (a favor), multimoneda con saldo en una moneda y planes pendientes; Sin saldo exige cero en todas las monedas', () => {
    const conSaldo = buildCuentasPorPagarReportData({
      acreedores,
      deudas,
      pagos,
      periodMode: 'todas',
      anio: 2026,
      mes: 3,
      desde: '',
      hasta: '',
      accountStatusFilter: 'CON_SALDO',
    });

    const namesConSaldo = conSaldo.resumenPorAcreedor.map((g) => g.nombre);
    assert.deepEqual(namesConSaldo, ['Banco Plan', 'Elena Anticipo', 'Pedro Dual']);
    assert.ok(!namesConSaldo.includes('Carlos Saldado'));

    // Pedro Dual debe aparecer en UNA SOLA FILA con sus saldos Bs y USD separados
    const pedro = conSaldo.resumenPorAcreedor.find((g) => g.acreedorId === 'A3');
    assert.ok(pedro);
    assert.equal(pedro.hasBs, true);
    assert.equal(pedro.hasUsd, true);
    assert.equal(pedro.saldoCierreBs, 0);
    assert.equal(pedro.saldoCierreUsd, 400);
    assert.equal(pedro.cuentas.length, 2);

    // Elena Anticipo con saldo negativo -200 Bs
    const elena = conSaldo.resumenPorAcreedor.find((g) => g.acreedorId === 'A2');
    assert.ok(elena);
    assert.equal(elena.saldoCierreBs, -200);
    assert.equal(elena.esSaldoAFavorBs, true);

    // Sin saldo incluye ÚNICAMENTE a Carlos Saldado
    const sinSaldo = buildCuentasPorPagarReportData({
      acreedores,
      deudas,
      pagos,
      periodMode: 'todas',
      anio: 2026,
      mes: 3,
      desde: '',
      hasta: '',
      accountStatusFilter: 'SIN_SALDO',
    });
    assert.deepEqual(
      sinSaldo.resumenPorAcreedor.map((g) => g.nombre),
      ['Carlos Saldado']
    );
    assert.equal(sinSaldo.totales.saldoCierreBs, 0);
    assert.equal(sinSaldo.totales.prestamosPeriodoBs, 1000);
    assert.equal(sinSaldo.totales.pagosPeriodoBs, 1000);
  });

  it('En períodos históricos determina Con saldo / Sin saldo según el saldo al cierre del período seleccionado', () => {
    // En Febrero 2026, Carlos Saldado todavía debía 1,000 Bs (pagó recién el 05/03/2026) -> debe estar en CON_SALDO
    const febConSaldo = buildCuentasPorPagarReportData({
      acreedores,
      deudas,
      pagos,
      periodMode: 'mensual',
      anio: 2026,
      mes: 2,
      desde: '',
      hasta: '',
      accountStatusFilter: 'CON_SALDO',
    });
    assert.ok(
      febConSaldo.resumenPorAcreedor.some((g) => g.acreedorId === 'A1' && g.saldoCierreBs === 1000),
      'En Febrero 2026 Carlos Saldado aún tenía saldo 1,000 Bs al cierre'
    );

    const febSinSaldo = buildCuentasPorPagarReportData({
      acreedores,
      deudas,
      pagos,
      periodMode: 'mensual',
      anio: 2026,
      mes: 2,
      desde: '',
      hasta: '',
      accountStatusFilter: 'SIN_SALDO',
    });
    assert.equal(febSinSaldo.resumenPorAcreedor.length, 0);

    // En Marzo 2026, Carlos Saldado paga los 1,000 Bs -> pasa a SIN_SALDO al cierre de Marzo 2026
    const marSinSaldo = buildCuentasPorPagarReportData({
      acreedores,
      deudas,
      pagos,
      periodMode: 'mensual',
      anio: 2026,
      mes: 3,
      desde: '',
      hasta: '',
      accountStatusFilter: 'SIN_SALDO',
    });
    assert.deepEqual(
      marSinSaldo.resumenPorAcreedor.map((g) => g.acreedorId),
      ['A1']
    );
    assert.equal(marSinSaldo.totales.saldoInicialBs, 1000);
    assert.equal(marSinSaldo.totales.pagosPeriodoBs, 1000);
    assert.equal(marSinSaldo.totales.saldoCierreBs, 0);
  });

  it('ReportesAdminModule elimina selectores redundantes de cliente/trabajador e incluye barras de estado, criterio directo, Por cliente y moneda detrás del importe', () => {
    const src = readSource('src/components/admin/ReportesAdminModule.tsx');
    assert.doesNotMatch(src, /Todos los clientes/);
    assert.doesNotMatch(src, /Todos los trabajadores/);
    assert.match(src, /data-sueldos-status-bar="true"/);
    assert.match(src, /data-cxp-status-bar="true"/);
    assert.doesNotMatch(src, /data-sueldos-filters-btn="true"/);
    assert.match(src, /Por fecha de pago/);
    assert.match(src, /Por período de sueldo/);
    assert.match(src, /Por trabajador/);
    assert.match(src, /Por cliente/);
    assert.doesNotMatch(src, /Por acreedor/);
    assert.match(src, /formatReceiptBs\(/);
    assert.match(src, /formatReceiptUsd\(/);
    assert.match(src, /formatReceiptCurrency\(/);

    // Smoke render del menú de reportes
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
      loadedModules: [],
    };
    const html = renderToStaticMarkup(
      React.createElement(ReportesAdminModule, {
        token: 'tok',
        adminKey: 'adm',
        adminData: emptyAdminData,
        syncing: false,
        syncError: null,
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );
    assert.match(html, /liquid-glass-icon/);
    assert.match(html, /Reporte general/);
    assert.match(html, /Cuentas por pagar/);
    assert.match(html, /Sueldos/);
  });
});
