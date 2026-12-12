import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { adminDeudasEditar } from '../src/api';
import {
  clearAdminMemory,
  getAdminMemoryData,
  syncAdminData,
} from '../src/sync/syncService';
import {
  calcularSaldoDeuda,
  calcularSaldosAlCierre,
  formatCurrency,
  formatDateES,
  formatNumber,
  parseInputNumber,
} from '../src/utils/adminFormat';
import { toCalendarDMY, toCalendarISO } from '../src/utils/calendarDate';
import type {
  Acreedor,
  AdminMemoryData,
  Deuda,
  EditarDeudaPayload,
  PagoDeuda,
  PlanPagoCuota,
  SyncSnapshot,
} from '../src/types';

// ============================================================================
// SIMULADOR AISLADO DE BACKEND PARA admin.deudas.editar + syncAdmin
// Nunca llama a la URL de producción ni modifica datos reales.
// ============================================================================

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function addDaysCalendarISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function buildSchedule(deuda: Deuda): PlanPagoCuota[] {
  if (deuda.Modalidad !== 'PLAN') return [];
  const intervalDays = Math.round(365 / 12); // 30 días (motor financiero GAS)
  const monthlyRate = (Number(deuda.TasaAnual) || 0) / 100 / 12;
  const cuotaBase = round2(Number(deuda.CuotaMensual) || 0);
  const startISO = toCalendarISO(deuda.FechaInicial);

  const cuotas: PlanPagoCuota[] = [];
  let saldo = round2(Number(deuda.CapitalInicial) || 0);
  let n = 1;

  while (saldo > 0.005 && n <= 600) {
    const interes = round2(saldo * monthlyRate);
    let pago = cuotaBase;
    let capital = round2(pago - interes);
    if (capital <= 0) {
      throw new Error('La cuota mensual no cubre los intereses del período.');
    }
    if (capital >= saldo) {
      capital = saldo;
      pago = round2(capital + interes);
    }
    const saldoNuevo = round2(Math.max(0, saldo - capital));
    const diasAcum = n * intervalDays;
    const fechaProgISO = addDaysCalendarISO(startISO, diasAcum);

    cuotas.push({
      ID: `CTA-${deuda.ID}-${String(n).padStart(3, '0')}`,
      DeudaID: deuda.ID,
      NumeroCuota: n,
      FechaProgramada: toCalendarDMY(fechaProgISO),
      DiasAcumulados: diasAcum,
      DiasPeriodo: intervalDays,
      SaldoAnterior: saldo,
      PagoPrevisto: pago,
      InteresPrevisto: interes,
      CapitalPrevisto: capital,
      SaldoPrevisto: saldoNuevo,
      Estado: 'PENDIENTE',
      PagoID: '',
      ActualizadoEn: '2026-12-10T10:00:00Z',
    });

    saldo = saldoNuevo;
    n += 1;
  }

  return cuotas;
}

class MockAdminDeudasBackend {
  acreedores: Acreedor[] = [];
  deudas: Deuda[] = [];
  planes_pago: PlanPagoCuota[] = [];
  pagos_deudas: PagoDeuda[] = [];
  versions: Record<string, number> = {
    acreedores: 1,
    deudas: 1,
    planes_pago: 1,
    pagos_deudas: 1,
    trabajadores: 1,
    planillas: 1,
    planillas_detalle: 1,
    ventas_mensuales: 1,
  };
  calls: Array<{ action: string; payload: any }> = [];

  seed(data: {
    acreedores: Acreedor[];
    deudas: Deuda[];
    pagos_deudas?: PagoDeuda[];
  }) {
    this.acreedores = data.acreedores;
    this.deudas = data.deudas;
    this.pagos_deudas = data.pagos_deudas || [];
    this.planes_pago = this.deudas.flatMap((d) => (d.Modalidad === 'PLAN' ? buildSchedule(d) : []));
  }

  private toDeudasSnapshot(): SyncSnapshot {
    return {
      encabezados: [
        'ID',
        'AcreedorID',
        'Modalidad',
        'FechaInicial',
        'Detalle',
        'Moneda',
        'CapitalInicial',
        'TasaAnual',
        'CuotaMensual',
        'IntervaloDias',
        'Estado',
        'Observacion',
        'CreadoEn',
        'ActualizadoEn',
        'TipoCambioInicial',
        'CapitalInicialBs',
        'MetodoRecepcion',
        'NumeroRecibo',
      ],
      filas: this.deudas.map((d) => [
        d.ID,
        d.AcreedorID,
        d.Modalidad,
        d.FechaInicial,
        d.Detalle,
        d.Moneda,
        d.CapitalInicial,
        d.TasaAnual,
        d.CuotaMensual,
        d.IntervaloDias,
        d.Estado,
        d.Observacion,
        d.CreadoEn,
        d.ActualizadoEn,
        d.TipoCambioInicial,
        d.CapitalInicialBs,
        d.MetodoRecepcion,
        d.NumeroRecibo,
      ]),
    };
  }

  private toPlanesSnapshot(): SyncSnapshot {
    return {
      encabezados: [
        'ID',
        'DeudaID',
        'NumeroCuota',
        'FechaProgramada',
        'DiasAcumulados',
        'DiasPeriodo',
        'SaldoAnterior',
        'PagoPrevisto',
        'InteresPrevisto',
        'CapitalPrevisto',
        'SaldoPrevisto',
        'Estado',
        'PagoID',
        'ActualizadoEn',
      ],
      filas: this.planes_pago.map((c) => [
        c.ID,
        c.DeudaID,
        c.NumeroCuota,
        c.FechaProgramada,
        c.DiasAcumulados,
        c.DiasPeriodo,
        c.SaldoAnterior,
        c.PagoPrevisto,
        c.InteresPrevisto,
        c.CapitalPrevisto,
        c.SaldoPrevisto,
        c.Estado,
        c.PagoID,
        c.ActualizadoEn,
      ]),
    };
  }

  private toPagosSnapshot(): SyncSnapshot {
    return {
      encabezados: [
        'ID',
        'DeudaID',
        'AcreedorID',
        'CuotaID',
        'TipoPago',
        'FechaReal',
        'FechaProgramada',
        'DiasInteres',
        'NumeroRecibo',
        'Detalle',
        'Moneda',
        'TipoCambio',
        'SaldoAnterior',
        'ImportePago',
        'Interes',
        'Capital',
        'SaldoRestante',
        'ImporteBs',
        'InteresBs',
        'CapitalBs',
        'MetodoPago',
        'Observacion',
        'CreadoEn',
        'ActualizadoEn',
      ],
      filas: this.pagos_deudas.map((p) => [
        p.ID,
        p.DeudaID,
        p.AcreedorID,
        p.CuotaID,
        p.TipoPago,
        p.FechaReal,
        p.FechaProgramada,
        p.DiasInteres,
        p.NumeroRecibo,
        p.Detalle,
        p.Moneda,
        p.TipoCambio,
        p.SaldoAnterior,
        p.ImportePago,
        p.Interes,
        p.Capital,
        p.SaldoRestante,
        p.ImporteBs,
        p.InteresBs,
        p.CapitalBs,
        p.MetodoPago,
        p.Observacion,
        p.CreadoEn,
        p.ActualizadoEn,
      ]),
    };
  }

  private toAcreedoresSnapshot(): SyncSnapshot {
    return {
      encabezados: ['ID', 'Nombre', 'Telefono', 'Observacion', 'Activo', 'CreadoEn', 'ActualizadoEn'],
      filas: this.acreedores.map((a) => [
        a.ID,
        a.Nombre,
        a.Telefono,
        a.Observacion,
        a.Activo,
        a.CreadoEn,
        a.ActualizadoEn,
      ]),
    };
  }

  handleFetch(_url: string, init?: RequestInit): Response {
    const body = JSON.parse(String(init?.body || '{}'));
    const action = String(body.action || '');
    this.calls.push({ action, payload: body });

    if (body.token !== 'tok-admin' || body.adminKey !== 'adm-key') {
      return new Response(JSON.stringify({ success: false, error: 'ADMIN_AUTH_INVALID' }), { status: 200 });
    }

    if (action === 'admin.sync') {
      const modulos: string[] = body.data?.Modulos || [];
      const versionReq: Record<string, number> = body.data?.Versiones || {};
      const outModulos: Record<string, SyncSnapshot> = {};

      const builders: Record<string, () => SyncSnapshot> = {
        acreedores: () => this.toAcreedoresSnapshot(),
        deudas: () => this.toDeudasSnapshot(),
        planes_pago: () => this.toPlanesSnapshot(),
        pagos_deudas: () => this.toPagosSnapshot(),
        trabajadores: () => ({ encabezados: ['ID'], filas: [] }),
        planillas: () => ({ encabezados: ['ID'], filas: [] }),
        planillas_detalle: () => ({ encabezados: ['ID'], filas: [] }),
        ventas_mensuales: () => ({ encabezados: ['ID'], filas: [] }),
      };

      for (const mod of modulos) {
        if (Number(versionReq[mod]) !== this.versions[mod] && builders[mod]) {
          outModulos[mod] = builders[mod]();
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          data: {
            Versiones: { ...this.versions },
            Modulos: outModulos,
            Fecha: '2026-12-10T10:00:00Z',
          },
        }),
        { status: 200 }
      );
    }

    if (action === 'admin.deudas.editar') {
      const d = body.data as EditarDeudaPayload;
      const idx = this.deudas.findIndex((item) => item.ID === d.DeudaID);
      if (idx === -1) {
        return new Response(JSON.stringify({ success: false, error: 'Préstamo no encontrado.' }), { status: 200 });
      }
      const existing = this.deudas[idx];
      const hasPayments = this.pagos_deudas.some((p) => p.DeudaID === existing.ID);

      if (hasPayments) {
        const attemptedFinancial =
          d.FechaInicial !== undefined ||
          d.CapitalInicial !== undefined ||
          d.Moneda !== undefined ||
          d.TipoCambioInicial !== undefined ||
          d.TasaAnual !== undefined ||
          d.CuotaMensual !== undefined;
        if (attemptedFinancial) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Este préstamo tiene pagos registrados. Solo se permite modificar el detalle y la observación',
            }),
            { status: 200 }
          );
        }
        const updated: Deuda = {
          ...existing,
          Detalle: String(d.Detalle || '').trim(),
          Observacion: String(d.Observacion ?? ''),
          ActualizadoEn: '2026-12-10T10:05:00Z',
        };
        this.deudas[idx] = updated;
        this.versions.deudas += 1;
        return new Response(JSON.stringify({ success: true, data: { deuda: updated } }), { status: 200 });
      }

      const moneda = (d.Moneda || existing.Moneda) as 'BS' | 'USD';
      const capital = round2(Number(d.CapitalInicial ?? existing.CapitalInicial));
      const tc = moneda === 'BS' ? 1 : round2(Number(d.TipoCambioInicial ?? existing.TipoCambioInicial));
      const fechaDMY = d.FechaInicial ? toCalendarDMY(d.FechaInicial) : existing.FechaInicial;
      if (!fechaDMY) {
        return new Response(JSON.stringify({ success: false, error: 'Fecha inicial inválida.' }), { status: 200 });
      }

      const updated: Deuda = {
        ...existing,
        FechaInicial: fechaDMY,
        CapitalInicial: capital,
        Moneda: moneda,
        TipoCambioInicial: tc,
        CapitalInicialBs: round2(capital * tc),
        TasaAnual: existing.Modalidad === 'PLAN' ? round2(Number(d.TasaAnual ?? existing.TasaAnual)) : 0,
        CuotaMensual: existing.Modalidad === 'PLAN' ? round2(Number(d.CuotaMensual ?? existing.CuotaMensual)) : 0,
        Detalle: String(d.Detalle || '').trim(),
        Observacion: String(d.Observacion ?? ''),
        ActualizadoEn: '2026-12-10T10:05:00Z',
      };
      this.deudas[idx] = updated;
      this.versions.deudas += 1;

      let cantidadCuotas = 0;
      if (updated.Modalidad === 'PLAN') {
        const newSchedule = buildSchedule(updated);
        this.planes_pago = [
          ...this.planes_pago.filter((c) => c.DeudaID !== updated.ID),
          ...newSchedule,
        ];
        cantidadCuotas = newSchedule.length;
        this.versions.planes_pago += 1;
      }

      return new Response(
        JSON.stringify({ success: true, data: { deuda: updated, cantidadCuotas } }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({ success: false, error: `Acción no soportada: ${action}` }), {
      status: 200,
    });
  }
}

function setupBrowserAndFetch(backend: MockAdminDeudasBackend) {
  (globalThis as any).fetch = async (url: string, init?: RequestInit) => backend.handleFetch(url, init);
}

// ============================================================================
// TESTS
// ============================================================================

test('1. Caso de prueba Gerhard Pries (simulado): 01/08/2026 $18,138.00 -> 01/07/2026 $18,137.71 y regeneración exacta de 94 cuotas', async () => {
  clearAdminMemory();
  const backend = new MockAdminDeudasBackend();
  backend.seed({
    acreedores: [
      {
        ID: 'ACR-GP',
        Nombre: 'Gerhard Pries',
        Telefono: '70000001',
        Observacion: '',
        Activo: true,
        CreadoEn: '2026-08-01T10:00:00Z',
        ActualizadoEn: '2026-08-01T10:00:00Z',
      },
    ],
    deudas: [
      {
        ID: 'DEU-GP-001',
        AcreedorID: 'ACR-GP',
        Modalidad: 'PLAN',
        FechaInicial: '01/08/2026',
        Detalle: 'Préstamo inversión',
        Moneda: 'USD',
        CapitalInicial: 18138.0,
        TasaAnual: 12.0,
        CuotaMensual: 300.0,
        IntervaloDias: 30,
        Estado: 'ACTIVA',
        Observacion: 'Original',
        CreadoEn: '2026-08-01T10:00:00Z',
        ActualizadoEn: '2026-08-01T10:00:00Z',
        TipoCambioInicial: 6.96,
        CapitalInicialBs: 126240.48,
        MetodoRecepcion: 'Banco',
        NumeroRecibo: 'REC-01',
      },
    ],
  });
  setupBrowserAndFetch(backend);

  // Sincronización inicial
  await syncAdminData('tok-admin', 'adm-key', [
    'acreedores',
    'deudas',
    'planes_pago',
    'pagos_deudas',
  ]);

  // Edición enviada desde el frontend (fechas en YYYY-MM-DD y decimales reales)
  const capitalEditado = parseInputNumber('18,137.71');
  assert.equal(capitalEditado, 18137.71);

  const editRes = await adminDeudasEditar('tok-admin', 'adm-key', {
    DeudaID: 'DEU-GP-001',
    FechaInicial: '2026-07-01',
    CapitalInicial: capitalEditado,
    Moneda: 'USD',
    TipoCambioInicial: 6.96,
    TasaAnual: 12,
    CuotaMensual: 300,
    Detalle: 'Préstamo inversión',
    Observacion: 'Fecha y capital corregidos',
  });

  assert.equal(editRes.success, true);
  assert.equal(editRes.data?.deuda.ID, 'DEU-GP-001');
  assert.equal(editRes.data?.cantidadCuotas, 94);

  // Sincronizar módulos afectados
  await syncAdminData('tok-admin', 'adm-key', ['deudas', 'planes_pago', 'pagos_deudas']);

  const mem = getAdminMemoryData();
  const updatedDeuda = mem.deudas.find((d) => d.ID === 'DEU-GP-001');
  assert.ok(updatedDeuda);
  assert.equal(updatedDeuda.ID, 'DEU-GP-001');
  assert.equal(formatDateES(updatedDeuda.FechaInicial), '01/07/2026');
  assert.equal(updatedDeuda.CapitalInicial, 18137.71);
  assert.equal(updatedDeuda.Observacion, 'Fecha y capital corregidos');

  const cuotas = mem.planes_pago
    .filter((c) => c.DeudaID === 'DEU-GP-001')
    .sort((a, b) => a.NumeroCuota - b.NumeroCuota);

  assert.equal(cuotas.length, 94);
  assert.equal(formatDateES(cuotas[0].FechaProgramada), '31/07/2026');
  assert.equal(cuotas[0].PagoPrevisto, 300.0);
  assert.equal(cuotas[0].InteresPrevisto, 181.38);
  assert.equal(cuotas[0].CapitalPrevisto, 118.62);
  assert.equal(cuotas[0].SaldoPrevisto, 18019.09);
  assert.equal(cuotas[cuotas.length - 1].SaldoPrevisto, 0.0);

  // Saldos y reportes reflejan cambios inmediatamente
  assert.equal(calcularSaldoDeuda(updatedDeuda, mem.pagos_deudas), 18137.71);
  const cierreJulio = calcularSaldosAlCierre(mem.deudas, mem.pagos_deudas, '2026-07-31');
  assert.equal(cierreJulio.saldoUsd, 18137.71);
});

test('2. Edición de préstamo NORMAL sin pagos (conserva ID, actualiza fecha, moneda, TC y reportes)', async () => {
  clearAdminMemory();
  const backend = new MockAdminDeudasBackend();
  backend.seed({
    acreedores: [
      {
        ID: 'ACR-1',
        Nombre: 'Proveedor Central',
        Telefono: '',
        Observacion: '',
        Activo: true,
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ],
    deudas: [
      {
        ID: 'DEU-N-100',
        AcreedorID: 'ACR-1',
        Modalidad: 'NORMAL',
        FechaInicial: '15/05/2026',
        Detalle: 'Crédito mercadería',
        Moneda: 'BS',
        CapitalInicial: 5000,
        TasaAnual: 0,
        CuotaMensual: 0,
        IntervaloDias: 0,
        Estado: 'ACTIVA',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
        TipoCambioInicial: 1,
        CapitalInicialBs: 5000,
        MetodoRecepcion: 'Efectivo',
        NumeroRecibo: '',
      },
    ],
  });
  setupBrowserAndFetch(backend);

  await syncAdminData('tok-admin', 'adm-key', [
    'acreedores',
    'deudas',
    'planes_pago',
    'pagos_deudas',
  ]);

  const res = await adminDeudasEditar('tok-admin', 'adm-key', {
    DeudaID: 'DEU-N-100',
    FechaInicial: '2026-04-10',
    CapitalInicial: 1250.75,
    Moneda: 'USD',
    TipoCambioInicial: 6.96,
    Detalle: 'Crédito mercadería importada',
    Observacion: 'Convertido a USD',
  });

  assert.equal(res.success, true);
  await syncAdminData('tok-admin', 'adm-key', ['deudas', 'planes_pago', 'pagos_deudas']);

  const mem = getAdminMemoryData();
  const deuda = mem.deudas.find((d) => d.ID === 'DEU-N-100');
  assert.ok(deuda);
  assert.equal(deuda.Modalidad, 'NORMAL');
  assert.equal(formatDateES(deuda.FechaInicial), '10/04/2026');
  assert.equal(deuda.Moneda, 'USD');
  assert.equal(deuda.CapitalInicial, 1250.75);
  assert.equal(deuda.TipoCambioInicial, 6.96);
  assert.equal(deuda.CapitalInicialBs, 8705.22);
  assert.equal(deuda.Detalle, 'Crédito mercadería importada');
  assert.equal(deuda.Observacion, 'Convertido a USD');

  const cierreAbril = calcularSaldosAlCierre(mem.deudas, mem.pagos_deudas, '2026-04-30');
  assert.equal(cierreAbril.saldoUsd, 1250.75);
  assert.equal(cierreAbril.saldoBs, 0);
});

test('3. Protección con pagos registrados (>0 pagos): solo actualiza Detalle y Observación y conserva valores financieros', async () => {
  clearAdminMemory();
  const backend = new MockAdminDeudasBackend();
  backend.seed({
    acreedores: [
      {
        ID: 'ACR-2',
        Nombre: 'Banco Sol',
        Telefono: '',
        Observacion: '',
        Activo: true,
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ],
    deudas: [
      {
        ID: 'DEU-P-200',
        AcreedorID: 'ACR-2',
        Modalidad: 'PLAN',
        FechaInicial: '01/06/2026',
        Detalle: 'Préstamo capital',
        Moneda: 'BS',
        CapitalInicial: 10000,
        TasaAnual: 12,
        CuotaMensual: 500,
        IntervaloDias: 30,
        Estado: 'ACTIVA',
        Observacion: 'Obs inicial',
        CreadoEn: '',
        ActualizadoEn: '',
        TipoCambioInicial: 1,
        CapitalInicialBs: 10000,
        MetodoRecepcion: 'Banco',
        NumeroRecibo: '',
      },
    ],
    pagos_deudas: [
      {
        ID: 'PAG-1',
        DeudaID: 'DEU-P-200',
        AcreedorID: 'ACR-2',
        CuotaID: 'CTA-DEU-P-200-001',
        TipoPago: 'PROGRAMADO',
        FechaReal: '01/07/2026',
        FechaProgramada: '01/07/2026',
        DiasInteres: 30,
        NumeroRecibo: 'R-10',
        Detalle: 'Pago cuota #1',
        Moneda: 'BS',
        TipoCambio: 1,
        SaldoAnterior: 10000,
        ImportePago: 500,
        Interes: 100,
        Capital: 400,
        SaldoRestante: 9600,
        ImporteBs: 500,
        InteresBs: 100,
        CapitalBs: 400,
        MetodoPago: 'Banco',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ],
  });
  setupBrowserAndFetch(backend);

  await syncAdminData('tok-admin', 'adm-key', [
    'acreedores',
    'deudas',
    'planes_pago',
    'pagos_deudas',
  ]);

  // 1) Intento indebido con campos financieros debe ser bloqueado por backend
  const blockedRes = await adminDeudasEditar('tok-admin', 'adm-key', {
    DeudaID: 'DEU-P-200',
    CapitalInicial: 12000,
    Detalle: 'No debería cambiar',
  });
  assert.equal(blockedRes.success, false);
  assert.match(blockedRes.error || '', /pagos registrados/i);

  // 2) Envío correcto con solo Detalle y Observacion
  const okRes = await adminDeudasEditar('tok-admin', 'adm-key', {
    DeudaID: 'DEU-P-200',
    Detalle: 'Préstamo capital renovado',
    Observacion: 'Nota actualizada con pagos',
  });
  assert.equal(okRes.success, true);

  await syncAdminData('tok-admin', 'adm-key', ['deudas', 'planes_pago', 'pagos_deudas']);

  const mem = getAdminMemoryData();
  const deuda = mem.deudas.find((d) => d.ID === 'DEU-P-200')!;
  assert.equal(deuda.CapitalInicial, 10000);
  assert.equal(formatDateES(deuda.FechaInicial), '01/06/2026');
  assert.equal(deuda.Detalle, 'Préstamo capital renovado');
  assert.equal(deuda.Observacion, 'Nota actualizada con pagos');
  assert.equal(calcularSaldoDeuda(deuda, mem.pagos_deudas), 9600);
});

test('4. Formatos de números con decimales y fechas DD/MM/YYYY en módulo de Cuentas por Pagar', async () => {
  assert.equal(formatNumber(18137.71, 2), '18,137.71');
  assert.equal(formatCurrency(18137.71, 'USD'), '18,137.71\u00A0$');
  assert.equal(formatDateES('2026-07-01'), '01/07/2026');
  assert.equal(toCalendarISO('01/08/2026'), '2026-08-01');
  assert.equal(parseInputNumber('18,137.71'), 18137.71);
});

test('5. Renderizado de ficha de préstamo (PLAN y NORMAL) incluye botón Editar préstamo y Fecha inicial visible', async () => {
  // Validamos la existencia y estructura del módulo renderizado importando dinámicamente
  const { CuentasPorPagarModule } = await import('../src/components/admin/CuentasPorPagarModule');

  const adminData: AdminMemoryData = {
    acreedores: [
      {
        ID: 'ACR-GP',
        Nombre: 'Gerhard Pries',
        Telefono: '',
        Observacion: '',
        Activo: true,
        CreadoEn: '',
        ActualizadoEn: '',
      },
    ],
    deudas: [
      {
        ID: 'DEU-GP-001',
        AcreedorID: 'ACR-GP',
        Modalidad: 'PLAN',
        FechaInicial: '01/07/2026',
        Detalle: 'Préstamo Gerhard',
        Moneda: 'USD',
        CapitalInicial: 18137.71,
        TasaAnual: 12,
        CuotaMensual: 300,
        IntervaloDias: 30,
        Estado: 'ACTIVA',
        Observacion: '',
        CreadoEn: '',
        ActualizadoEn: '',
        TipoCambioInicial: 6.96,
        CapitalInicialBs: 126238.46,
        MetodoRecepcion: 'Banco',
        NumeroRecibo: '',
      },
    ],
    planes_pago: [],
    pagos_deudas: [],
    trabajadores: [],
    planillas: [],
    planillas_detalle: [],
    ventas_mensuales: [],
    versiones: {},
    snapshots: {},
    lastSyncedAt: '2026-12-10T10:00:00Z',
  };

  const homeHtml = renderToStaticMarkup(
    React.createElement(CuentasPorPagarModule, {
      token: 'tok-admin',
      adminKey: 'adm-key',
      adminData,
      syncing: false,
      syncError: null,
      onSyncModules: async () => {},
      onAdminAuthInvalid: () => {},
      onPrintDocument: () => {},
      onSuccessToast: () => {},
      onErrorToast: () => {},
    })
  );

  // La pantalla inicial unificada muestra las tarjetas de navegación verticales
  assert.ok(homeHtml.includes('Préstamos'));
  assert.ok(homeHtml.includes('Clientes'));
  assert.ok(homeHtml.includes('Registro general'));

  const clientesHtml = renderToStaticMarkup(
    React.createElement(CuentasPorPagarModule, {
      token: 'tok-admin',
      adminKey: 'adm-key',
      adminData,
      syncing: false,
      syncError: null,
      onSyncModules: async () => {},
      onAdminAuthInvalid: () => {},
      onPrintDocument: () => {},
      onSuccessToast: () => {},
      onErrorToast: () => {},
      initialSection: 'acreedores',
    })
  );
  assert.ok(clientesHtml.includes('Gerhard Pries'));

  const detailHtml = renderToStaticMarkup(
    React.createElement(CuentasPorPagarModule, {
      token: 'tok-admin',
      adminKey: 'adm-key',
      adminData,
      syncing: false,
      syncError: null,
      onSyncModules: async () => {},
      onAdminAuthInvalid: () => {},
      onPrintDocument: () => {},
      onSuccessToast: () => {},
      onErrorToast: () => {},
      initialSection: 'acreedores',
      initialDeudaId: 'DEU-GP-001',
    })
  );
  assert.ok(detailHtml.includes('Editar plan de pago'));
  assert.ok(detailHtml.includes('01/07/2026'));
});
