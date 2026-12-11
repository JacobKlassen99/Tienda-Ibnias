import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Navbar } from '../src/components/Navbar';
import { CuentasPorPagarModule } from '../src/components/admin/CuentasPorPagarModule';
import { PrintDocumentModal, type PrintableDocument } from '../src/components/admin/PrintDocumentModal';
import { calcularSaldosAlCierre } from '../src/utils/adminFormat';
import {
  buildDeudaExtracto,
  buildNormalClientLedger,
  cleanTechnicalNormalDetail,
  cleanTechnicalNormalObservacion,
  computeClientAccountSummaries,
  enrichAndGroupRegistroGeneral,
  getNormalPaymentReceiptSnapshot,
  groupActiveNormalLoansByClient,
  groupPagosByGrupoId,
  resolveCleanPaymentDetail,
} from '../src/utils/cuentasPorPagarHelpers';
import type { Acreedor, AdminMemoryData, Deuda, PagoDeuda, PlanPagoCuota } from '../src/types';

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeAcreedor(id: string, nombre: string): Acreedor {
  return {
    ID: id,
    Nombre: nombre,
    Telefono: '',
    Observacion: '',
    Activo: true,
    CreadoEn: '',
    ActualizadoEn: '',
  };
}

function makeDeuda(overrides: Partial<Deuda> & { ID: string; AcreedorID: string }): Deuda {
  return {
    Modalidad: 'NORMAL',
    FechaInicial: '2026-01-10',
    Detalle: 'Préstamo mercadería',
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

function makePago(overrides: Partial<PagoDeuda> & { ID: string; AcreedorID: string }): PagoDeuda {
  const imp = overrides.ImportePago ?? 100;
  const tc = overrides.TipoCambio ?? 1;
  return {
    DeudaID: '',
    CuotaID: '',
    TipoPago: 'NORMAL',
    GrupoPagoID: '',
    FechaReal: '2026-02-01',
    FechaProgramada: '',
    DiasInteres: 0,
    NumeroRecibo: 'CP-0001',
    Detalle: '',
    Moneda: 'BS',
    TipoCambio: tc,
    SaldoAnterior: 0,
    ImportePago: imp,
    Interes: 0,
    Capital: imp,
    SaldoRestante: 0,
    ImporteBs: Math.round(imp * tc * 100) / 100,
    InteresBs: 0,
    CapitalBs: Math.round(imp * tc * 100) / 100,
    MetodoPago: 'Efectivo',
    Observacion: '',
    CreadoEn: '',
    ActualizadoEn: '',
    ...overrides,
  };
}

function makeAdminData(
  acreedores: Acreedor[],
  deudas: Deuda[],
  pagos: PagoDeuda[],
  planes: PlanPagoCuota[] = []
): AdminMemoryData {
  return {
    acreedores,
    deudas,
    planes_pago: planes,
    pagos_deudas: pagos,
    trabajadores: [],
    planillas: [],
    planillas_detalle: [],
    ventas_mensuales: [],
    versiones: {},
    snapshots: {},
    lastSyncedAt: '2026-06-01T12:00:00Z',
  };
}

describe('Escenarios 1–6: Saldo acumulado normal, negativos (anticipos), compensación y separación Bs/USD', () => {
  it('1, 2 & 3. Préstamos normales acumulan saldo; pagos parciales, completos y en exceso generan saldo negativo a favor', () => {
    const acreedores = [makeAcreedor('A-WH', 'Wilfred Hiebert')];
    const deudas = [
      makeDeuda({ ID: 'D1', AcreedorID: 'A-WH', FechaInicial: '2026-01-05', Detalle: 'Compra 1', CapitalInicial: 2000 }),
      makeDeuda({ ID: 'D2', AcreedorID: 'A-WH', FechaInicial: '2026-01-12', Detalle: 'Compra 2', CapitalInicial: 2500 }),
      makeDeuda({ ID: 'D3', AcreedorID: 'A-WH', FechaInicial: '2026-01-20', Detalle: 'Compra 3', CapitalInicial: 3000 }),
      makeDeuda({ ID: 'D4', AcreedorID: 'A-WH', FechaInicial: '2026-01-25', Detalle: 'Saldo tienda', CapitalInicial: 2323.5 }),
    ];

    // Total deudas: 9,823.50
    const pagoParcial = makePago({
      ID: 'P1',
      DeudaID: 'D1',
      AcreedorID: 'A-WH',
      FechaReal: '2026-02-01',
      ImportePago: 3823.5,
      NumeroRecibo: 'CP-0101',
    });
    let summary = computeClientAccountSummaries({ acreedores, deudas, pagos: [pagoParcial] }).get('A-WH')!;
    assert.equal(summary.normalBs, 6000);

    // Pago completo exacto -> 0.00
    const pagoExacto = makePago({
      ID: 'P2',
      DeudaID: 'D4',
      AcreedorID: 'A-WH',
      FechaReal: '2026-02-10',
      ImportePago: 6000,
      NumeroRecibo: 'CP-0102',
    });
    summary = computeClientAccountSummaries({
      acreedores,
      deudas,
      pagos: [pagoParcial, pagoExacto],
    }).get('A-WH')!;
    assert.equal(summary.normalBs, 0);

    // Pago superior al saldo (anticipo de 1,500) -> -1,500.00
    const pagoExceso = makePago({
      ID: 'P3',
      DeudaID: 'D4',
      AcreedorID: 'A-WH',
      FechaReal: '2026-02-15',
      ImportePago: 7500,
      NumeroRecibo: 'CP-0103',
    });
    summary = computeClientAccountSummaries({
      acreedores,
      deudas,
      pagos: [pagoParcial, pagoExceso],
    }).get('A-WH')!;
    assert.equal(summary.normalBs, -1500);
  });

  it('4 & 5. Nueva deuda compensa automáticamente anticipo negativo y se permiten pagos con saldo 0 o negativo', () => {
    const acreedores = [makeAcreedor('A-MAR', 'Marcos')];
    // Caso Marcos: deuda 14,000 + pago 15,000 -> -1,000 a favor; pago adicional con saldo negativo (-1,000 - 500 = -1,500); luego deuda nueva de 2,000 -> 500 pendiente
    const deudas = [
      makeDeuda({ ID: 'D-M1', AcreedorID: 'A-MAR', FechaInicial: '2026-01-10', Detalle: 'Capital inicial', CapitalInicial: 14000 }),
    ];
    const pagos = [
      makePago({ ID: 'P-M1', DeudaID: 'D-M1', AcreedorID: 'A-MAR', FechaReal: '2026-01-20', ImportePago: 15000, NumeroRecibo: 'CP-0201' }),
      makePago({ ID: 'P-M2', DeudaID: '', AcreedorID: 'A-MAR', FechaReal: '2026-01-25', ImportePago: 500, NumeroRecibo: 'CP-0202', Detalle: 'Anticipo adicional' }),
    ];

    const s1 = computeClientAccountSummaries({ acreedores, deudas, pagos }).get('A-MAR')!;
    assert.equal(s1.normalBs, -1500, 'Pago cuando saldo ya es negativo debe seguir bajando saldo a -1,500');

    // Nueva deuda compensa anticipo
    const deudasConNueva = [
      ...deudas,
      makeDeuda({ ID: 'D-M2', AcreedorID: 'A-MAR', FechaInicial: '2026-02-05', Detalle: 'Reposición mercadería', CapitalInicial: 2000 }),
    ];
    const ledger = buildNormalClientLedger({
      acreedorId: 'A-MAR',
      moneda: 'BS',
      deudas: deudasConNueva,
      pagos,
    });
    assert.equal(ledger.rows.length, 4);
    assert.equal(ledger.rows[1].saldo, -1000);
    assert.equal(ledger.rows[2].saldo, -1500);
    assert.equal(ledger.rows[3].saldo, 500, 'La deuda de 2,000 debe compensar los -1,500 previos quedando 500');
    assert.equal(ledger.saldoFinal, 500);

    // Pago cuando saldo actual es 0.00 (cliente nuevo sin deudas previas)
    const acreedorCero = makeAcreedor('A-ZERO', 'Cliente Saldo Cero');
    const pagoEnCero = makePago({ ID: 'P-Z1', AcreedorID: 'A-ZERO', FechaReal: '2026-02-01', ImportePago: 400, NumeroRecibo: 'CP-0301' });
    const summaryCero = computeClientAccountSummaries({
      acreedores: [acreedorCero],
      deudas: [],
      pagos: [pagoEnCero],
    }).get('A-ZERO')!;
    assert.equal(summaryCero.normalBs, -400);
    const groupsConAnticipo = groupActiveNormalLoansByClient({
      acreedores: [acreedorCero],
      deudas: [],
      pagos: [pagoEnCero],
    });
    assert.equal(groupsConAnticipo.length, 1, 'Cliente con saldo negativo a favor debe seguir visible en lista de normales');
    assert.equal(groupsConAnticipo[0].saldoBs, -400);
  });

  it('6. Mantiene Bs y USD completamente separados sin mezclar tasas ni compensar entre monedas', () => {
    const acreedores = [makeAcreedor('A-MIX', 'Cliente Bimoneda')];
    const deudas = [
      makeDeuda({ ID: 'D-BS', AcreedorID: 'A-MIX', Moneda: 'BS', CapitalInicial: 5000, FechaInicial: '2026-01-10' }),
      makeDeuda({ ID: 'D-USD', AcreedorID: 'A-MIX', Moneda: 'USD', CapitalInicial: 1000, TipoCambioInicial: 7, CapitalInicialBs: 7000, FechaInicial: '2026-01-11' }),
    ];
    const pagos = [
      makePago({ ID: 'P-USD', DeudaID: 'D-USD', AcreedorID: 'A-MIX', Moneda: 'USD', TipoCambio: 7, ImportePago: 1300, FechaReal: '2026-02-01', NumeroRecibo: 'CP-0401' }),
    ];

    const summary = computeClientAccountSummaries({ acreedores, deudas, pagos }).get('A-MIX')!;
    assert.equal(summary.normalBs, 5000, 'El anticipo en USD no debe alterar el saldo pendiente en Bs');
    assert.equal(summary.normalUsd, -300, 'USD queda con saldo negativo a favor -300');
  });
});

describe('Escenarios 7–11: Edición/eliminación cronológica, GrupoPagoID histórico, cierre y aislamiento PLAN', () => {
  it('7, 8 & 9. Edición de importe/fecha y eliminación recalculan el extracto cronológico completo conservando NumeroRecibo', () => {
    const acreedores = [makeAcreedor('A-GP', 'Gerhard Pries')];
    const deudas = [
      makeDeuda({ ID: 'D-G1', AcreedorID: 'A-GP', FechaInicial: '2026-01-05', Detalle: 'Flete enero', CapitalInicial: 3000 }),
      makeDeuda({ ID: 'D-G2', AcreedorID: 'A-GP', FechaInicial: '2026-01-20', Detalle: 'Mercadería', CapitalInicial: 2000 }),
    ];
    // GrupoPagoID distribuido históricamente en 2 filas con texto técnico del backend antiguo
    const pagos = [
      makePago({
        ID: 'PG-1A',
        DeudaID: 'D-G1',
        AcreedorID: 'A-GP',
        GrupoPagoID: 'GP-HIST-01',
        FechaReal: '2026-02-01',
        NumeroRecibo: 'CP-0088',
        Detalle: 'Pago acumulado (2 préstamos)',
        ImportePago: 3000,
        SaldoAnterior: 3000,
        SaldoRestante: 0,
        Observacion: 'Importación histórica distribuida automáticamente',
      }),
      makePago({
        ID: 'PG-1B',
        DeudaID: 'D-G2',
        AcreedorID: 'A-GP',
        GrupoPagoID: 'GP-HIST-01',
        FechaReal: '2026-02-01',
        NumeroRecibo: 'CP-0088',
        Detalle: 'Pago acumulado (2 préstamos)',
        ImportePago: 1500,
        SaldoAnterior: 2000,
        SaldoRestante: 500,
        Observacion: 'Importación histórica distribuida automáticamente',
      }),
    ];

    // 10. Colapso por GrupoPagoID y limpieza de textos técnicos
    const grouped = groupPagosByGrupoId(pagos);
    assert.equal(grouped.length, 1);
    assert.equal(grouped[0].totalImporte, 4500);
    assert.equal(cleanTechnicalNormalDetail(grouped[0].primaryPago.Detalle), '');
    assert.equal(cleanTechnicalNormalObservacion(grouped[0].primaryPago.Observacion), '');

    const ledger1 = buildNormalClientLedger({ acreedorId: 'A-GP', moneda: 'BS', deudas, pagos });
    assert.equal(ledger1.rows.length, 3, 'El pago GrupoPagoID debe ocupar 1 sola fila en extracto');
    assert.equal(ledger1.rows[2].devolucion, 4500);
    assert.equal(ledger1.rows[2].detalle, 'Pago', 'No debe mostrar "Pago acumulado (2 préstamos)"');
    assert.equal(ledger1.saldoFinal, 500);

    // Recibo cronológico del grupo: Saldo anterior 5000, Importe pagado 4500, Saldo restante 500, Recibo CP-0088
    const snap1 = getNormalPaymentReceiptSnapshot({
      acreedorId: 'A-GP',
      moneda: 'BS',
      deudas,
      pagos,
      grupoPagoId: 'GP-HIST-01',
    })!;
    assert.equal(snap1.saldoAnterior, 5000);
    assert.equal(snap1.importePagado, 4500);
    assert.equal(snap1.saldoRestante, 500);
    assert.equal(snap1.numeroRecibo, 'CP-0088');
    assert.equal(snap1.detalleUsuario, '');

    // Escenario 7: Editar fecha e importe (y poner fecha anterior a D-G2!) recalculando orden cronológico
    const pagosEditados = [
      { ...pagos[0], FechaReal: '2026-01-10', ImportePago: 2500, ImporteBs: 2500, Capital: 2500, CapitalBs: 2500, Detalle: 'Abono parcial acordado' },
      { ...pagos[1], FechaReal: '2026-01-10', ImportePago: 1500, ImporteBs: 1500, Capital: 1500, CapitalBs: 1500, Detalle: 'Abono parcial acordado' },
    ];
    const ledgerEdit = buildNormalClientLedger({ acreedorId: 'A-GP', moneda: 'BS', deudas, pagos: pagosEditados });
    assert.equal(ledgerEdit.rows[0].fecha, '2026-01-05');
    assert.equal(ledgerEdit.rows[1].fecha, '2026-01-10', 'Pago retroactivo se ordena antes de préstamo del 20/01');
    assert.equal(ledgerEdit.rows[1].saldo, -1000, '3000 - 4000 = -1000 a favor en 10/01');
    assert.equal(ledgerEdit.rows[2].fecha, '2026-01-20');
    assert.equal(ledgerEdit.rows[2].saldo, 1000, '-1000 + 2000 = 1000 final');

    // Escenario 8: Eliminar operación completa
    const ledgerEliminado = buildNormalClientLedger({ acreedorId: 'A-GP', moneda: 'BS', deudas, pagos: [] });
    assert.equal(ledgerEliminado.saldoFinal, 5000);
  });

  it('11. PLAN de pagos permanece 100% aislado e intacto en cálculos, extracto PLAN y cliente mixto (Jacob Klassen)', () => {
    const acreedores = [makeAcreedor('A-JK', 'Jacob Klassen')];
    const deudas = [
      makeDeuda({
        ID: 'D-JK-PLAN',
        AcreedorID: 'A-JK',
        Modalidad: 'PLAN',
        FechaInicial: '2026-01-01',
        Detalle: 'Préstamo Vehículo PLAN',
        Moneda: 'USD',
        CapitalInicial: 10000,
        TipoCambioInicial: 7,
        CapitalInicialBs: 70000,
        TasaAnual: 12,
        CuotaMensual: 1000,
      }),
      makeDeuda({
        ID: 'D-JK-NORM',
        AcreedorID: 'A-JK',
        Modalidad: 'NORMAL',
        FechaInicial: '2026-02-01',
        Detalle: 'Cuenta corriente Bs',
        Moneda: 'BS',
        CapitalInicial: 5000,
      }),
    ];
    const cuotas: PlanPagoCuota[] = [
      {
        ID: 'CU-1',
        DeudaID: 'D-JK-PLAN',
        NumeroCuota: 1,
        FechaProgramada: '2026-02-01',
        DiasAcumulados: 31,
        DiasPeriodo: 31,
        SaldoAnterior: 10000,
        PagoPrevisto: 1000,
        InteresPrevisto: 100,
        CapitalPrevisto: 900,
        SaldoPrevisto: 9100,
        Estado: 'PAGADA',
        PagoID: 'P-PLAN-1',
        ActualizadoEn: '',
      },
    ];
    const pagos: PagoDeuda[] = [
      makePago({
        ID: 'P-PLAN-1',
        DeudaID: 'D-JK-PLAN',
        AcreedorID: 'A-JK',
        CuotaID: 'CU-1',
        TipoPago: 'PROGRAMADO',
        FechaReal: '2026-02-01',
        FechaProgramada: '2026-02-01',
        Moneda: 'USD',
        TipoCambio: 7,
        SaldoAnterior: 10000,
        ImportePago: 1000,
        Interes: 100,
        Capital: 900,
        SaldoRestante: 9100,
        Detalle: 'Pago cuota #1',
      }),
      makePago({
        ID: 'P-NORM-1',
        DeudaID: 'D-JK-NORM',
        AcreedorID: 'A-JK',
        TipoPago: 'NORMAL',
        FechaReal: '2026-02-15',
        Moneda: 'BS',
        ImportePago: 6500,
        Detalle: 'Pago total más anticipo',
      }),
    ];

    const summary = computeClientAccountSummaries({ acreedores, deudas, pagos }).get('A-JK')!;
    assert.equal(summary.normalBs, -1500, 'Saldo normal Bs refleja anticipo -1500');
    assert.equal(summary.planUsd, 9100, 'Saldo PLAN USD refleja exactamente capital descontado (9100)');
    assert.equal(summary.activePlanCount, 1);

    const planExtracto = buildDeudaExtracto({ deuda: deudas[0], pagos, cuotas, mode: 'reales', todayISO: '2026-03-01' });
    assert.equal(planExtracto.saldoActual, 9100);
    assert.equal(planExtracto.totalInteresReal, 100);
    assert.equal(planExtracto.totalCapitalReal, 900);

    // Registro general con GrupoPagoID no sobrescribe Detalle con "Pago acumulado"
    const groupedReg = enrichAndGroupRegistroGeneral({
      rawRows: [
        {
          Fecha: '2026-02-01',
          Nombre: 'Gerhard Pries',
          Detalle: 'Pago acumulado (3 préstamos)',
          Metodo: 'Efectivo',
          Moneda: 'BS',
          Prestamo: 0,
          Devolucion: 1000,
          TC: 1,
          GrupoPagoID: 'GP-X',
        },
        {
          Fecha: '2026-02-01',
          Nombre: 'Gerhard Pries',
          Detalle: 'Pago acumulado (3 préstamos)',
          Metodo: 'Efectivo',
          Moneda: 'BS',
          Prestamo: 0,
          Devolucion: 2000,
          TC: 1,
          GrupoPagoID: 'GP-X',
        },
      ],
      acreedores,
      deudas,
      pagos: [
        makePago({ ID: 'RX-1', AcreedorID: 'A-JK', GrupoPagoID: 'GP-X', ImportePago: 1000, FechaReal: '2026-02-01', Detalle: 'Pago acumulado (3 préstamos)' }),
        makePago({ ID: 'RX-2', AcreedorID: 'A-JK', GrupoPagoID: 'GP-X', ImportePago: 2000, FechaReal: '2026-02-01', Detalle: 'Pago acumulado (3 préstamos)' }),
      ],
    });
    assert.equal(groupedReg.rows.length, 1);
    assert.equal(groupedReg.rows[0].devolucionOriginal, 3000);
    assert.equal(groupedReg.rows[0].detalle, 'Pago');

    // calcularSaldosAlCierre conserva PLAN por préstamo y acumula NORMAL por cliente/moneda permitiendo negativos
    const cierres = calcularSaldosAlCierre(deudas, pagos, '2026-02-28');
    assert.equal(cierres.saldoUsd, 9100);
    assert.equal(cierres.saldoBs, -1500);
  });
});

describe('Escenarios 12–18: Extracto por periodos, Recibo normal, Print sticky, UI Cliente/Pago, Detalle obligatorio y Navbar', () => {
  it('13. Extracto normal filtra por periodo manteniendo Saldo anterior acumulado y saldo final exacto', () => {
    const deudas = [
      makeDeuda({ ID: 'D1', AcreedorID: 'A1', FechaInicial: '2026-01-10', Detalle: 'Enero', CapitalInicial: 5000 }),
      makeDeuda({ ID: 'D2', AcreedorID: 'A1', FechaInicial: '2026-02-10', Detalle: 'Febrero', CapitalInicial: 3000 }),
    ];
    const pagos = [
      makePago({ ID: 'P1', AcreedorID: 'A1', FechaReal: '2026-01-20', ImportePago: 6000, Detalle: 'Pago enero' }),
      makePago({ ID: 'P2', AcreedorID: 'A1', FechaReal: '2026-02-18', ImportePago: 1200, Detalle: 'Abono febrero' }),
    ];

    const full = buildNormalClientLedger({ acreedorId: 'A1', moneda: 'BS', deudas, pagos });
    const feb = buildNormalClientLedger({
      acreedorId: 'A1',
      moneda: 'BS',
      deudas,
      pagos,
      desde: '2026-02-01',
      hasta: '2026-02-28',
    });

    assert.equal(feb.hasPriorMovements, true);
    assert.equal(feb.saldoAnterior, -1000, 'Saldo al cierre de enero era -1000 a favor');
    assert.equal(feb.rows.length, 2);
    assert.equal(feb.totalPrestamos, 3000);
    assert.equal(feb.totalDevoluciones, 1200);
    assert.equal(feb.saldoFinal, full.saldoFinal, 'El saldo final debe coincidir exactamente (800)');
    assert.equal(feb.saldoFinal, 800);
  });

  it('14 & 15. PrintDocumentModal renderiza recibo normal-loan limpio y vista previa con sticky top-0 opaco y layout zoom', () => {
    const docNormal: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: 'CP-0199',
      date: '15/03/2026',
      receipt: {
        moduleSubtitle: 'Cuentas por pagar',
        receiptLayout: 'normal-loan',
        metaLines: [
          { label: 'Cliente', value: 'Wilfred Hiebert' },
          { label: 'Concepto', value: 'Abono marzo' },
          { label: 'Método de pago', value: 'QR / Transferencia' },
        ],
        detailRows: [],
        normalBalanceColumns: {
          fecha: '15/03/2026',
          saldoAnterior: 'Bs 9.823,50',
          importePagado: 'Bs 10.000,00',
          saldoRestante: 'Bs -176,50',
        },
        totalLabel: 'TOTAL PAGADO',
        totalValue: 'Bs 10.000,00',
        exchangeLines: [
          { label: 'TC', value: '6,96' },
          { label: 'Equiv. Bs', value: 'Bs 10.000,00' },
        ],
      },
      notes: 'Saldo a favor aplicado',
      showSignature: true,
      signatureLeftLabel: 'Pagado por — Tienda Ibnias',
      signatureRightLabel: 'Recibido conforme — Wilfred Hiebert',
    };

    const html = renderToStaticMarkup(
      React.createElement(PrintDocumentModal, { document: docNormal, onClose: () => {} })
    );
    assert.match(html, /RECIBO DE PAGO/);
    assert.match(html, /CP-0199/);
    assert.match(html, /Wilfred Hiebert/);
    assert.match(html, /Abono marzo/);
    assert.match(html, /Saldo anterior/);
    assert.match(html, /Importe pagado/);
    assert.match(html, /Saldo restante/);
    assert.match(html, /TOTAL PAGADO/);
    assert.match(html, /mt-\[25mm\]/);

    // Sin concepto cuando no existe detalle real ingresado
    const docSinConcepto: PrintableDocument = {
      ...docNormal,
      receipt: {
        ...docNormal.receipt!,
        metaLines: [
          { label: 'Cliente', value: 'Gerhard Pries' },
          { label: 'Método de pago', value: 'Efectivo' },
        ],
      },
    };
    const htmlSinConcepto = renderToStaticMarkup(
      React.createElement(PrintDocumentModal, { document: docSinConcepto, onClose: () => {} })
    );
    assert.doesNotMatch(htmlSinConcepto, /Concepto:/);

    const printSrc = readSource('src/components/admin/PrintDocumentModal.tsx');
    assert.match(printSrc, /sticky top-0 z-20 bg-white/);
    assert.match(printSrc, /border-separate border-spacing-0/);
    assert.match(printSrc, /zoom:\s*effectiveScale/);
    assert.doesNotMatch(printSrc, /transform:\s*`scale/);
  });

  it('16. Ficha de cliente renderiza DEUDAS (n) (#F9EEF0 / #881337), PAGOS (n) (#EDF6F0 / #15803D) sin texto técnico y botón Pagar siempre habilitado', () => {
    const acreedores = [makeAcreedor('A1', 'Marcos')];
    const deudas = [
      makeDeuda({ ID: 'D1', AcreedorID: 'A1', FechaInicial: '2026-01-10', Detalle: 'Préstamo capital', CapitalInicial: 14000 }),
    ];
    const pagos = [
      makePago({
        ID: 'P1',
        DeudaID: 'D1',
        AcreedorID: 'A1',
        GrupoPagoID: 'GP-1',
        FechaReal: '2026-02-01',
        Detalle: 'Pago acumulado (2 préstamos)',
        ImportePago: 15000,
        NumeroRecibo: 'CP-0500',
      }),
    ];
    const adminData = makeAdminData(acreedores, deudas, pagos);

    const html = renderToStaticMarkup(
      React.createElement(CuentasPorPagarModule, {
        token: 'tok',
        adminKey: 'adm',
        adminData,
        syncing: false,
        syncError: null,
        initialSection: 'planes',
        initialAcreedorId: 'A1',
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );

    assert.match(html, /data-client-section="deudas"/);
    assert.match(html, /bg-\[#FFF2F2\]/);
    assert.match(html, /DEUDAS \(1\)/);
    assert.match(html, /data-client-section="pagos"/);
    assert.match(html, /bg-\[#EDF6F0\]/);
    assert.match(html, /PAGOS \(1\)/);
    assert.match(html, /Saldo a favor \(Bs\)/);
    assert.doesNotMatch(html, /Pago acumulado \(\d+/, 'Nunca mostrar texto técnico Pago acumulado en ficha de cliente');
    assert.doesNotMatch(html, /<button[^>]*disabled[^>]*>[^<]*Pagar/, 'Botón Pagar no debe deshabilitarse con saldo <= 0');
  });

  it('17 & 18. RegisterForms exige Detalle sin valor por defecto y Navbar muestra Gestión administrativa', () => {
    const navHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        currentTab: 'admin',
        onSelectTab: () => {},
        role: 'admin',
        adminUnlocked: true,
        onLogout: () => {},
      })
    );
    assert.match(navHtml, /Gestión administrativa/);
    assert.doesNotMatch(navHtml, /Gestión en Google Sheets/);

    const regSrc = readSource('src/components/RegisterForms.tsx');
    assert.doesNotMatch(regSrc, /setInvDetalle\(prev => prev \|\| options/);
    assert.doesNotMatch(regSrc, /setCajaDetalle\(prev => prev \|\| options/);
    assert.doesNotMatch(regSrc, /setCompraDetalle\(prev => prev \|\| options/);
    assert.match(regSrc, /setInvDetalle\(''\)/);
    assert.match(regSrc, /setCajaDetalle\(''\)/);
    assert.match(regSrc, /setCompraDetalle\(''\)/);
    assert.match(regSrc, /placeholder="Seleccionar detalle\.\.\."/);
  });
});
