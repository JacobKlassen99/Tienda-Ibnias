import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildDeudaExtracto,
  cleanTechnicalImportNote,
  cleanTechnicalNormalDetail,
  cleanTechnicalNormalObservacion,
  isTechnicalImportNote,
  resolveClientExtractOptions,
} from '../src/utils/cuentasPorPagarHelpers';
import { GENERAL_MODULES_META } from '../src/utils/generalModules';
import { PrintableSheetBody } from '../src/components/admin/PrintDocumentModal';
import { buildSalaryReceiptDoc } from '../src/utils/sueldosHelpers';
import { Deuda, PagoDeuda, PlanPagoCuota, PlanillaDetalle } from '../src/types';

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeDeuda(overrides: Partial<Deuda> & Pick<Deuda, 'ID' | 'AcreedorID' | 'Modalidad' | 'Moneda' | 'CapitalInicial' | 'Detalle'>): Deuda {
  return {
    FechaInicial: '2025-10-01',
    TipoCambioInicial: overrides.Moneda === 'USD' ? 6.96 : 1,
    CapitalInicialBs: overrides.Moneda === 'USD' ? overrides.CapitalInicial * 6.96 : overrides.CapitalInicial,
    TasaAnual: 0,
    CuotaMensual: 0,
    IntervaloDias: 30,
    MetodoRecepcion: 'Transferencia',
    NumeroRecibo: '',
    Estado: 'ACTIVA',
    Observacion: '',
    CreadoEn: '2025-10-01T10:00:00Z',
    ActualizadoEn: '2025-10-01T10:00:00Z',
    ...overrides,
  };
}

function makePago(overrides: Partial<PagoDeuda> & Pick<PagoDeuda, 'ID' | 'DeudaID' | 'AcreedorID' | 'ImportePago' | 'Moneda'>): PagoDeuda {
  const tc = overrides.TipoCambio ?? (overrides.Moneda === 'USD' ? 6.96 : 1);
  const interes = overrides.Interes ?? 0;
  const capital = overrides.Capital ?? overrides.ImportePago - interes;
  return {
    CuotaID: '',
    TipoPago: 'PROGRAMADO',
    FechaProgramada: '2025-11-01',
    FechaReal: '2025-11-01',
    DiasInteres: 30,
    TipoCambio: tc,
    ImporteBs: overrides.ImportePago * tc,
    InteresBs: interes * tc,
    CapitalBs: capital * tc,
    SaldoAnterior: 0,
    Interes: interes,
    Capital: capital,
    SaldoRestante: 0,
    MetodoPago: 'Transferencia',
    NumeroRecibo: 'REC-101',
    Detalle: 'Cuota',
    Observacion: '',
    CreadoEn: '2025-11-01T10:00:00Z',
    ActualizadoEn: '2025-11-01T10:00:00Z',
    ...overrides,
  };
}

function makeCuota(overrides: Partial<PlanPagoCuota> & Pick<PlanPagoCuota, 'ID' | 'DeudaID' | 'NumeroCuota' | 'FechaProgramada'>): PlanPagoCuota {
  return {
    DiasAcumulados: overrides.NumeroCuota * 30,
    DiasPeriodo: 30,
    SaldoAnterior: 18138,
    PagoPrevisto: 750,
    InteresPrevisto: 450,
    CapitalPrevisto: 300,
    SaldoPrevisto: 17838,
    Estado: 'PAGADA',
    PagoID: '',
    ActualizadoEn: '2025-11-01T10:00:00Z',
    ...overrides,
  };
}

// ============================================================================
// 1. Extracto desde Clientes: caso Gerhard Pries (solo plan USD) y multicuentas
// ============================================================================

test('resolveClientExtractOptions: cliente con un único plan de pago (Gerhard Pries) abre Extracto de préstamo con totales exactos', () => {
  const deudaGerhard = makeDeuda({
    ID: 'DEUDA-GP-1',
    AcreedorID: 'ACR-GP',
    Modalidad: 'PLAN',
    FechaInicial: '2025-10-01',
    Detalle: 'Préstamo tienda',
    Moneda: 'USD',
    CapitalInicial: 18138,
    TasaAnual: 10,
    CuotaMensual: 750,
  });

  const pagosGerhard: PagoDeuda[] = [
    makePago({
      ID: 'PAGO-GP-1',
      DeudaID: 'DEUDA-GP-1',
      AcreedorID: 'ACR-GP',
      CuotaID: 'CUOTA-GP-1',
      FechaProgramada: '2025-11-01',
      FechaReal: '2025-11-01',
      ImportePago: 750,
      Moneda: 'USD',
      SaldoAnterior: 18138,
      Interes: 450.0,
      Capital: 300.0,
      SaldoRestante: 17838,
      NumeroRecibo: 'REC-101',
      Detalle: 'Cuota 1',
    }),
    makePago({
      ID: 'PAGO-GP-2',
      DeudaID: 'DEUDA-GP-1',
      AcreedorID: 'ACR-GP',
      CuotaID: 'CUOTA-GP-2',
      FechaProgramada: '2025-12-01',
      FechaReal: '2025-12-01',
      ImportePago: 750,
      Moneda: 'USD',
      SaldoAnterior: 17838,
      Interes: 444.92,
      Capital: 305.08,
      SaldoRestante: 17532.92,
      NumeroRecibo: 'REC-102',
      Detalle: 'Cuota 2',
    }),
  ];

  const cuotasGerhard: PlanPagoCuota[] = [
    makeCuota({
      ID: 'CUOTA-GP-1',
      DeudaID: 'DEUDA-GP-1',
      NumeroCuota: 1,
      FechaProgramada: '2025-11-01',
      SaldoAnterior: 18138,
      PagoPrevisto: 750,
      InteresPrevisto: 450,
      CapitalPrevisto: 300,
      SaldoPrevisto: 17838,
      PagoID: 'PAGO-GP-1',
    }),
    makeCuota({
      ID: 'CUOTA-GP-2',
      DeudaID: 'DEUDA-GP-1',
      NumeroCuota: 2,
      FechaProgramada: '2025-12-01',
      SaldoAnterior: 17838,
      PagoPrevisto: 750,
      InteresPrevisto: 444.92,
      CapitalPrevisto: 305.08,
      SaldoPrevisto: 17532.92,
      PagoID: 'PAGO-GP-2',
    }),
  ];

  const saldoByDeudaId = new Map<string, number>([['DEUDA-GP-1', 17532.92]]);

  const resolved = resolveClientExtractOptions({
    acreedorId: 'ACR-GP',
    deudas: [deudaGerhard],
    pagos: pagosGerhard,
    saldoByDeudaId,
  });

  assert.equal(resolved.action, 'single-plan');
  assert.equal(resolved.options.length, 1);
  assert.equal(resolved.singleOption?.kind, 'PLAN');
  assert.equal(resolved.singleOption?.moneda, 'USD');
  assert.equal(resolved.singleOption?.deuda?.ID, 'DEUDA-GP-1');
  assert.equal(resolved.singleOption?.saldo, 17532.92);

  // Al abrir el extracto de préstamo correspondiente, los totales coinciden exactamente
  const extracto = buildDeudaExtracto({
    deuda: resolved.singleOption!.deuda!,
    pagos: pagosGerhard,
    cuotas: cuotasGerhard,
    mode: 'reales',
    todayISO: '2026-01-15',
  });

  assert.equal(extracto.totalCredito, 18138);
  assert.equal(extracto.totalPagadoReal, 1500);
  assert.equal(extracto.totalInteresReal, 894.92);
  assert.equal(extracto.totalCapitalReal, 605.08);
  assert.equal(extracto.saldoActual, 17532.92);
});

test('resolveClientExtractOptions: cliente con una sola cuenta normal abre directo en esa moneda', () => {
  const deudaBs = makeDeuda({
    ID: 'D-BS-1',
    AcreedorID: 'ACR-1',
    Modalidad: 'NORMAL',
    FechaInicial: '2026-01-10',
    Detalle: 'Mercadería',
    Moneda: 'BS',
    CapitalInicial: 2500,
    MetodoRecepcion: 'Efectivo',
  });

  const resolved = resolveClientExtractOptions({
    acreedorId: 'ACR-1',
    deudas: [deudaBs],
    pagos: [],
    saldoByDeudaId: new Map([['D-BS-1', 2500]]),
  });

  assert.equal(resolved.action, 'single-normal');
  assert.equal(resolved.singleOption?.kind, 'NORMAL');
  assert.equal(resolved.singleOption?.moneda, 'BS');
  assert.equal(resolved.singleOption?.saldo, 2500);
});

test('resolveClientExtractOptions: cliente con cuentas normales (Bs y USD) y plan(es) ofrece selector separado sin mezclar', () => {
  const deudas: Deuda[] = [
    makeDeuda({
      ID: 'D-N-BS',
      AcreedorID: 'ACR-M',
      Modalidad: 'NORMAL',
      FechaInicial: '2026-01-05',
      Detalle: 'Capital operativo',
      Moneda: 'BS',
      CapitalInicial: 3000,
      MetodoRecepcion: 'Efectivo',
    }),
    makeDeuda({
      ID: 'D-N-USD',
      AcreedorID: 'ACR-M',
      Modalidad: 'NORMAL',
      FechaInicial: '2026-01-08',
      Detalle: 'Adelanto dólares',
      Moneda: 'USD',
      CapitalInicial: 500,
      MetodoRecepcion: 'Efectivo',
    }),
    makeDeuda({
      ID: 'D-PLAN-1',
      AcreedorID: 'ACR-M',
      Modalidad: 'PLAN',
      FechaInicial: '2025-11-01',
      Detalle: 'Equipo de frío',
      Moneda: 'USD',
      CapitalInicial: 5000,
      TasaAnual: 8,
      CuotaMensual: 500,
    }),
  ];

  const resolved = resolveClientExtractOptions({
    acreedorId: 'ACR-M',
    deudas,
    pagos: [],
    saldoByDeudaId: new Map([
      ['D-N-BS', 3000],
      ['D-N-USD', 500],
      ['D-PLAN-1', 4200],
    ]),
  });

  assert.equal(resolved.action, 'selector');
  assert.equal(resolved.options.length, 3);
  assert.deepEqual(
    resolved.options.map((o) => `${o.kind}:${o.moneda}:${o.saldo}`),
    ['NORMAL:BS:3000', 'NORMAL:USD:500', 'PLAN:USD:4200']
  );
});

// ============================================================================
// 2. Recibo de pago de sueldo: Trabajador y Método de pago apilados a la izquierda
// ============================================================================

test('Recibo de pago de sueldo apila Trabajador y Método de pago verticalmente a la izquierda', () => {
  const line: PlanillaDetalle = {
    ID: 'PD-1',
    PlanillaID: 'PL-1',
    TrabajadorID: 'TR-1',
    NombreTrabajador: 'Arminda',
    TipoSueldo: 'HORA',
    Periodo: 'PRIMERA',
    FechaDesde: '2026-11-01',
    FechaHasta: '2026-11-15',
    Cantidad: 80,
    Precio: 20,
    TotalBs: 1600,
    FechaPago: '2026-11-15',
    MetodoPago: 'Transferencia',
    Estado: 'PAGADO',
    NumeroRecibo: '0042',
    Observacion: '01-15 Noviembre',
    CreadoEn: '2026-11-15T09:00:00Z',
    ActualizadoEn: '2026-11-15T10:00:00Z',
  };

  const doc = buildSalaryReceiptDoc({ line });

  const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc }));
  assert.match(html, /data-salary-receipt-meta="true"/);
  assert.match(html, /flex flex-col items-start space-y-1/);
  assert.doesNotMatch(html, /data-salary-receipt-meta="true"[^>]*sm:grid-cols-2/);
  assert.match(html, /Trabajador:.*Arminda/);
  assert.match(html, /Método de pago:.*Transferencia/);
  // Concepto y Observación siguen separados en Sueldos
  assert.match(html, /Sueldo/i);
  assert.match(html, /01-15 Noviembre/);
});

// ============================================================================
// 3. Ventas y utilidades: tarjeta del mes actual sin registro en una sola línea
// ============================================================================

test('VentasUtilidadesModule muestra MES AÑO — Sin registro en una sola línea cuando no existe registro', () => {
  const src = readSource('src/components/admin/VentasUtilidadesModule.tsx');
  assert.match(src, /data-ventas-current-month-empty="true"/);
  assert.match(src, /— Sin registro/);
  assert.doesNotMatch(src, /Sin registro para \{getMonthName/);
});

// ============================================================================
// 4, 7, 8, 9. Cuentas por pagar: jerarquía home, encabezados, filas plan y notas técnicas
// ============================================================================

test('CuentasPorPagarModule: nueva jerarquía de pantalla inicial, encabezados diferenciados y fila plan simplificada', () => {
  const src = readSource('src/components/admin/CuentasPorPagarModule.tsx');

  // 4. Pantalla inicial: botón rojo principal Registrar pago + 2 botones secundarios Nueva deuda / Nuevo cliente
  assert.match(src, /data-cxp-home="true"/);
  assert.match(src, /Realizar pagos a clientes\./);
  assert.match(src, /data-cxp-secondary-actions="true"/);
  assert.match(src, /Nueva deuda/);
  assert.match(src, /Nuevo cliente/);

  // 7. Encabezados diferenciados: azul suave #EAF1FC / #1D4ED8 para PLANES DE PAGO y ámbar suave #FDF0E2 / #B45309 para PRÉSTAMOS NORMALES
  assert.match(src, /data-loans-section-header="planes"/);
  assert.match(src, /bg-\[#EAF1FC\]/);
  assert.match(src, /text-\[#1D4ED8\]/);
  assert.match(src, /data-loans-section-header="normales"/);
  assert.match(src, /bg-\[#FDF0E2\]/);
  assert.match(src, /text-\[#B45309\]/);

  // 8. Fila de Planes de pago sin Cuota mensual ni Tasa anual en el subtítulo
  const planesListStart = src.indexOf('const renderPlanesList = () =>');
  const planesListEnd = src.indexOf('PRÉSTAMOS NORMALES', planesListStart);
  const planesSectionCode = src.slice(planesListStart, planesListEnd);
  assert.doesNotMatch(planesSectionCode, /CuotaMensual/);
  assert.doesNotMatch(planesSectionCode, /TasaAnual/);
  assert.match(planesSectionCode, /Saldo:/);

  // 9. Formularios de deuda/pago sin input Observación, pero preservando Observacion original al editar
  assert.match(src, /const observacion = editingDeuda\.Observacion \|\| '';/);
  assert.match(src, /Observacion: p\.Observacion \|\| '',/);
  assert.doesNotMatch(src, /value=\{deudaForm\.Observacion\}/);
  assert.doesNotMatch(src, /value=\{pagoForm\.Observacion\}/);
  assert.doesNotMatch(src, /value=\{editDeudaForm\.Observacion\}/);
  assert.doesNotMatch(src, /value=\{editPagoForm\.Observacion\}/);
});

test('isTechnicalImportNote y cleanTechnicalImportNote ocultan anotaciones técnicas sin ocultar notas contables reales', () => {
  const technicalCases = [
    'Importación histórica',
    'Importación histórica — anticipo',
    'Importación histórica — fecha asignada por confirmación',
    'Cuenta auxiliar de bonos colectivos',
    'Distribución automática de saldo',
    'Excedente aplicado automáticamente',
    'Anticipo automático a favor',
    'Liquidación de centavos',
  ];

  for (const note of technicalCases) {
    assert.equal(isTechnicalImportNote(note), true, `Debe detectar nota técnica: ${note}`);
    assert.equal(cleanTechnicalImportNote(note), '', `Debe ocultar nota técnica: ${note}`);
    assert.equal(cleanTechnicalNormalDetail(note), '', `Debe ocultar detalle técnico: ${note}`);
    assert.equal(cleanTechnicalNormalObservacion(note), '', `Debe ocultar obs técnica: ${note}`);
  }

  const genuineNotes = [
    'Préstamo para ampliación de depósito',
    'Pago recibido en efectivo en tienda',
    '01-15 Noviembre',
    'AGUINALDO',
  ];

  for (const note of genuineNotes) {
    assert.equal(isTechnicalImportNote(note), false, `No debe ocultar nota real: ${note}`);
    assert.equal(cleanTechnicalImportNote(note), note);
  }
});

// ============================================================================
// 5 y 6. Símbolos de color en Liquid Glass neutro y filtros inline + lupa en Registros
// ============================================================================

test('GENERAL_MODULES_META define los 5 colores exactos de símbolo manteniendo contenedor liquid-glass-icon neutro', () => {
  const expectedByFormId: Record<string, string> = {
    inventario: 'text-[#2563EB]',
    caja_banco: 'text-[#059669]',
    vencidos: 'text-[#DC2626]',
    compra: 'text-[#D97706]',
    bonificaciones: 'text-[#9333EA]',
  };

  assert.equal(GENERAL_MODULES_META.length, 5);
  for (const mod of GENERAL_MODULES_META) {
    assert.equal(mod.iconContainerClass, 'liquid-glass-icon');
    assert.equal(mod.iconColorClass, expectedByFormId[mod.formId]);
  }
});

test('RegisterForms y ReportsView aplican iconColorClass, filtros inline visibles y buscador plegable con lupa', () => {
  const registerSrc = readSource('src/components/RegisterForms.tsx');
  assert.match(registerSrc, /mod\.iconColorClass/);
  assert.match(registerSrc, /selectedMeta\.iconColorClass/);

  const reportsSrc = readSource('src/components/ReportsView.tsx');
  assert.match(reportsSrc, /data-registros-search-toggle="true"/);
  assert.match(reportsSrc, /data-registros-search-bar="true"/);
  assert.match(reportsSrc, /data-registros-inline-filters="true"/);
  assert.match(reportsSrc, /tab\.iconColorClass/);
  assert.doesNotMatch(reportsSrc, /showFiltersModal/);
});
