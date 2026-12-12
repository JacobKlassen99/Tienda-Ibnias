import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  addCashExpense,
  adminCierresContabilizar,
  adminCierresEstado,
  adminCierresHistorial,
  adminCierresListar,
  adminDeudasEditar,
  adminDeudasEditarPagoAcumulado,
  adminDeudasEliminar,
  adminDeudasEliminarPagoAcumulado,
  adminDeudasPagarAcumulado,
  adminUnlock,
  adminVentasGuardar,
  isAdminAuthError,
  isClosedMonthError,
  registerClosedMonthInterceptor,
  updateRecord,
} from '../src/api';
import {
  clearAdminMemory,
  getAdminMemoryData,
  syncAdminData,
} from '../src/sync/syncService';
import {
  enrichAndGroupRegistroGeneral,
  groupPagosByGrupoId,
} from '../src/utils/cuentasPorPagarHelpers';
import {
  extractPeriodFromClosedMonthError,
  normalizeCierresResponse,
  normalizeHistorialCierresResponse,
  parseAuditJson,
  summarizeAuditPayload,
} from '../src/utils/cierreMensual';
import type { CierreMensual, HistorialPostCierreItem } from '../src/types';

// ============================================================================
// PRUEBAS AUTOMATIZADAS SIMULADAS (mock de fetch local, sin tocar producción)
// ============================================================================

test('1. admin.deudas.editar (con AcreedorID) y admin.deudas.eliminar envían contrato exacto', async () => {
  const captured: Array<{ body: Record<string, any> }> = [];
  (globalThis as any).fetch = async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    captured.push({ body });
    return new Response(JSON.stringify({ success: true, data: { ok: true } }), { status: 200 });
  };

  const editRes = await adminDeudasEditar('tok-1', 'adm-1', {
    DeudaID: 'DEU-10',
    AcreedorID: 'ACR-NEW',
    FechaInicial: '2026-08-01',
    CapitalInicial: 5000,
    Moneda: 'BS',
    TipoCambioInicial: 1,
    Detalle: 'Préstamo reasignado',
    Observacion: 'Cliente corregido',
  });
  assert.equal(editRes.success, true);

  const delRes = await adminDeudasEliminar('tok-1', 'adm-1', { DeudaID: 'DEU-10' });
  assert.equal(delRes.success, true);

  assert.equal(captured.length, 2);
  assert.equal(captured[0].body.action, 'admin.deudas.editar');
  assert.equal(captured[0].body.token, 'tok-1');
  assert.equal(captured[0].body.adminKey, 'adm-1');
  assert.equal(captured[0].body.data.AcreedorID, 'ACR-NEW');
  assert.equal(captured[0].body.data.DeudaID, 'DEU-10');

  assert.equal(captured[1].body.action, 'admin.deudas.eliminar');
  assert.deepEqual(captured[1].body.data, { DeudaID: 'DEU-10' });
});

test('2. Pagos acumulados: GrupoPagoID se conserva en sync y agrupa aunque TipoPago sea NORMAL', async () => {
  clearAdminMemory();

  (globalThis as any).fetch = async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    if (body.action === 'admin.sync') {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            Versiones: {
              pagos_deudas: 2,
              deudas: 2,
              acreedores: 2,
              planes_pago: 1,
              trabajadores: 1,
              planillas: 1,
              planillas_detalle: 1,
              ventas_mensuales: 1,
            },
            Modulos: {
              pagos_deudas: {
                encabezados: [
                  'ID',
                  'DeudaID',
                  'AcreedorID',
                  'CuotaID',
                  'TipoPago',
                  'GrupoPagoID',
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
                filas: [
                  [
                    'PAG-101',
                    'DEU-1',
                    'ACR-1',
                    '',
                    'NORMAL',
                    'GRP-2026-01',
                    '15/09/2026',
                    '',
                    0,
                    'REC-50',
                    'Abono general',
                    'BS',
                    1,
                    1000,
                    1000,
                    0,
                    1000,
                    0,
                    1000,
                    0,
                    1000,
                    'Banco',
                    'Distribución 1',
                    '2026-09-15T10:00:00Z',
                    '2026-09-15T10:00:00Z',
                  ],
                  [
                    'PAG-102',
                    'DEU-2',
                    'ACR-1',
                    '',
                    'NORMAL',
                    'GRP-2026-01',
                    '15/09/2026',
                    '',
                    0,
                    'REC-50',
                    'Abono general',
                    'BS',
                    1,
                    1500,
                    500,
                    0,
                    500,
                    1000,
                    500,
                    0,
                    500,
                    'Banco',
                    'Distribución 1',
                    '2026-09-15T10:00:00Z',
                    '2026-09-15T10:00:00Z',
                  ],
                  [
                    'PAG-103',
                    'DEU-3',
                    'ACR-1',
                    '',
                    'NORMAL',
                    '',
                    '16/09/2026',
                    '',
                    0,
                    'REC-51',
                    'Pago simple',
                    'BS',
                    1,
                    800,
                    300,
                    0,
                    300,
                    500,
                    300,
                    0,
                    300,
                    'Efectivo',
                    '',
                    '2026-09-16T10:00:00Z',
                    '2026-09-16T10:00:00Z',
                  ],
                ],
              },
            },
          },
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
  };

  await syncAdminData('tok-1', 'adm-1', ['pagos_deudas']);
  const mem = getAdminMemoryData();
  assert.equal(mem.pagos_deudas.length, 3);
  assert.equal(mem.pagos_deudas[0].TipoPago, 'NORMAL');
  assert.equal(mem.pagos_deudas[0].GrupoPagoID, 'GRP-2026-01');
  assert.equal(mem.pagos_deudas[1].GrupoPagoID, 'GRP-2026-01');
  assert.equal(mem.pagos_deudas[2].GrupoPagoID, undefined);

  // Agrupación global: 2 operaciones (1 acumulado de Bs 1500 + 1 pago normal de Bs 300)
  const grouped = groupPagosByGrupoId(mem.pagos_deudas);
  assert.equal(grouped.length, 2);

  const accumGroup = grouped.find((g) => g.grupoPagoId === 'GRP-2026-01');
  assert.ok(accumGroup);
  assert.equal(accumGroup.isAccumulated, true);
  assert.equal(accumGroup.pagos.length, 2);
  assert.equal(accumGroup.totalImporte, 1500);

  // Incluso si filtramos un solo préstamo con GrupoPagoID y TipoPago='NORMAL', se reconoce como acumulado
  const singleLoanSlice = groupPagosByGrupoId([mem.pagos_deudas[0]]);
  assert.equal(singleLoanSlice.length, 1);
  assert.equal(singleLoanSlice[0].isAccumulated, true);
  assert.equal(singleLoanSlice[0].grupoPagoId, 'GRP-2026-01');

  const normalGroup = grouped.find((g) => !g.grupoPagoId);
  assert.ok(normalGroup);
  assert.equal(normalGroup.isAccumulated, false);
  assert.equal(normalGroup.totalImporte, 300);

  // Registro general también colapsa filas por GrupoPagoID en un solo movimiento
  const regResult = enrichAndGroupRegistroGeneral({
    rawRows: [
      {
        Fecha: '15/09/2026',
        Nombre: 'Cliente A',
        Detalle: 'Pago préstamo 1',
        DeudaID: 'DEU-1',
        PagoID: 'PAG-101',
        GrupoPagoID: 'GRP-2026-01',
        Moneda: 'BS',
        TC: 1,
        Prestamo: 0,
        Devolucion: 1000,
        Metodo: 'Banco',
      },
      {
        Fecha: '15/09/2026',
        Nombre: 'Cliente A',
        Detalle: 'Pago préstamo 2',
        DeudaID: 'DEU-2',
        PagoID: 'PAG-102',
        GrupoPagoID: 'GRP-2026-01',
        Moneda: 'BS',
        TC: 1,
        Prestamo: 0,
        Devolucion: 500,
        Metodo: 'Banco',
      },
    ],
    acreedores: [],
    deudas: [],
    pagos: mem.pagos_deudas,
  });
  assert.equal(regResult.rows.length, 1);
  assert.equal(regResult.rows[0].devolucionOriginal, 1500);
  assert.equal(regResult.totals.devolucionesBs, 1500);
});

test('3. Acciones de pagos acumulados (pagar, editar, eliminar) envían el payload exacto por GrupoPagoID', async () => {
  const captured: Array<Record<string, any>> = [];
  (globalThis as any).fetch = async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    captured.push(body);
    return new Response(JSON.stringify({ success: true, data: { ok: true } }), { status: 200 });
  };

  await adminDeudasPagarAcumulado('tok-1', 'adm-1', {
    AcreedorID: 'ACR-1',
    Moneda: 'BS',
    FechaReal: '2026-09-15',
    ImportePago: 1500,
    TipoCambio: 1,
    MetodoPago: 'Banco',
    Detalle: 'Abono',
    Observacion: '',
  });

  await adminDeudasEditarPagoAcumulado('tok-1', 'adm-1', {
    GrupoPagoID: 'GRP-2026-01',
    FechaReal: '2026-09-18',
    ImportePago: 1800,
    MetodoPago: 'Efectivo',
    TipoCambio: 1,
    Detalle: 'Abono corregido',
    Observacion: 'Ajuste',
  });

  await adminDeudasEliminarPagoAcumulado('tok-1', 'adm-1', {
    GrupoPagoID: 'GRP-2026-01',
  });

  assert.equal(captured[0].action, 'admin.deudas.pagarAcumulado');
  assert.equal(captured[1].action, 'admin.deudas.editarPagoAcumulado');
  assert.deepEqual(captured[1].data, {
    GrupoPagoID: 'GRP-2026-01',
    FechaReal: '2026-09-18',
    ImportePago: 1800,
    MetodoPago: 'Efectivo',
    TipoCambio: 1,
    Detalle: 'Abono corregido',
    Observacion: 'Ajuste',
  });
  assert.equal(captured[2].action, 'admin.deudas.eliminarPagoAcumulado');
  assert.deepEqual(captured[2].data, { GrupoPagoID: 'GRP-2026-01' });
});

test('4. Cierre mensual centralizado: 4 acciones independientes, passwordCierre top-level, sin incluir en admin.sync', async () => {
  clearAdminMemory();
  const captured: Array<Record<string, any>> = [];
  (globalThis as any).fetch = async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    captured.push(body);

    if (body.action === 'admin.sync') {
      return new Response(
        JSON.stringify({ success: true, data: { Versiones: {}, Modulos: {} } }),
        { status: 200 }
      );
    }

    if (body.action === 'admin.cierres.listar') {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            cierres: [
              { ID: '2026-08', Estado: 'CERRADO', ActualizadoEn: '2026-09-01T12:00:00Z' },
              { ID: '2026-09', Estado: 'ABIERTO', ActualizadoEn: '2026-09-02T12:00:00Z' },
            ],
          },
        }),
        { status: 200 }
      );
    }

    if (body.action === 'admin.cierres.historial') {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            historial: [
              {
                ID: 'HIS-001',
                Fecha: '2026-09-05T14:30:00Z',
                Periodo: '2026-08',
                Modulo: 'Ventas_Mensuales',
                Operacion: 'EDITAR',
                Anterior: JSON.stringify({ TotalVentas: 50000, Utilidades: 8000 }),
                Nuevo: JSON.stringify({ TotalVentas: 52000, Utilidades: 8500 }),
                Contabilizado: false,
                ActualizadoEn: '2026-09-05T14:30:00Z',
              },
            ],
          },
        }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({ success: true, data: { ok: true } }), { status: 200 });
  };

  // Verificar que admin.sync por defecto NO solicita cierres_mensuales ni historial_cierres
  await syncAdminData('tok-1', 'adm-1');
  const syncModulesRequested: string[] = captured[0].data?.Modulos || [];
  assert.equal(syncModulesRequested.includes('cierres_mensuales'), false);
  assert.equal(syncModulesRequested.includes('historial_cierres'), false);

  const listRes = await adminCierresListar('tok-1', 'adm-1');
  assert.equal(listRes.success, true);
  const cierres = normalizeCierresResponse(listRes.data);
  assert.equal(cierres.length, 2);
  assert.equal(cierres[0].ID, '2026-09'); // más reciente primero
  assert.equal(cierres[1].ID, '2026-08');
  assert.equal(cierres[1].Anio, 2026);
  assert.equal(cierres[1].Mes, 8);
  assert.equal(cierres[1].Estado, 'CERRADO');

  const histRes = await adminCierresHistorial('tok-1', 'adm-1');
  assert.equal(histRes.success, true);
  const historial = normalizeHistorialCierresResponse(histRes.data);
  assert.equal(historial.length, 1);
  assert.equal(historial[0].ID, 'HIS-001');
  assert.equal(historial[0].Periodo, '2026-08');
  assert.equal(historial[0].Contabilizado, false);
  const parsedNuevo = parseAuditJson(historial[0].Nuevo);
  assert.equal(parsedNuevo?.TotalVentas, 52000);
  assert.match(summarizeAuditPayload(historial[0].Nuevo), /TotalVentas: 52000/);

  await adminCierresEstado('tok-1', 'adm-1', 'sec-pass', { Anio: 2026, Mes: 8, Estado: 'CERRADO' });
  await adminCierresContabilizar('tok-1', 'adm-1', { ID: 'HIS-001' });

  assert.equal(captured[1].action, 'admin.cierres.listar');
  assert.deepEqual(captured[1].data, {});
  assert.equal(captured[2].action, 'admin.cierres.historial');
  assert.deepEqual(captured[2].data, {});

  assert.equal(captured[3].action, 'admin.cierres.estado');
  assert.equal(captured[3].passwordCierre, 'sec-pass');
  assert.deepEqual(captured[3].data, { Anio: 2026, Mes: 8, Estado: 'CERRADO' });
  assert.equal('passwordCierre' in captured[3].data, false);

  assert.equal(captured[4].action, 'admin.cierres.contabilizar');
  assert.deepEqual(captured[4].data, { ID: 'HIS-001' });
});

test('5. Autorización excepcional MES_CERRADO: reenvía exactamente la misma petición con passwordCierre top-level, sin guardarla ni expulsar de Admin', async () => {
  assert.equal(isClosedMonthError('MES_CERRADO: El periodo 2026-08 está cerrado.'), true);
  assert.equal(isAdminAuthError('MES_CERRADO: Autorización requerida para mes cerrado.'), false);
  assert.equal(isAdminAuthError('passwordCierre inválido'), false);
  assert.deepEqual(extractPeriodFromClosedMonthError('MES_CERRADO (2026-08)'), {
    anio: 2026,
    mes: 8,
    periodo: '2026-08',
  });

  const postCalls: Array<Record<string, any>> = [];
  const getUrls: string[] = [];
  const succeededActions: string[] = [];

  (globalThis as any).fetch = async (url: string, init?: RequestInit) => {
    if (!init || !init.method || init.method === 'GET') {
      getUrls.push(url);
      const parsed = new URL(url);
      if (parsed.searchParams.get('passwordCierre') !== 'admin-secret') {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'MES_CERRADO: El mes 2026-08 está cerrado.',
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ success: true, data: { ok: true } }), { status: 200 });
    }

    const body = JSON.parse(String(init.body || '{}'));
    postCalls.push(body);

    if (body.passwordCierre !== 'admin-secret') {
      return new Response(
        JSON.stringify({
          success: false,
          error:
            body.passwordCierre
              ? 'MES_CERRADO: Contraseña de cierre incorrecta.'
              : 'MES_CERRADO: El periodo 2026-08 está cerrado.',
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ success: true, data: { saved: true } }), { status: 200 });
  };

  let promptCount = 0;
  const unregister = registerClosedMonthInterceptor(
    async (_challenge, retryWithPassword) => {
      promptCount += 1;
      // Primero probamos contraseña incorrecta en el mismo modal, luego la correcta
      if (promptCount === 1) {
        const wrong = await retryWithPassword('clave-mala');
        assert.equal(wrong.ok, false);
        assert.match(wrong.error || '', /incorrecta|MES_CERRADO/i);
      }
      const good = await retryWithPassword('admin-secret');
      assert.equal(good.ok, true);
      return true;
    },
    (action) => {
      succeededActions.push(action);
    }
  );

  try {
    // 5a) Admin POST (admin.ventas.guardar)
    const adminRes = await adminVentasGuardar('tok-1', 'adm-1', {
      Anio: 2026,
      Mes: 8,
      VentasEfectivo: 1000,
      VentasBanco: 500,
      VentasCuenta: 200,
      Utilidades: 300,
      Compras: 400,
      Observacion: 'Ajuste cierre',
    });
    assert.equal(adminRes.success, true);
    assert.equal(postCalls.length, 3); // original sin password + intento fallido + intento correcto
    assert.equal(postCalls[0].passwordCierre, undefined);
    assert.equal(postCalls[1].passwordCierre, 'clave-mala');
    assert.equal(postCalls[2].passwordCierre, 'admin-secret');
    // Todos los parámetros originales se preservan íntegros
    assert.deepEqual(postCalls[2].data, postCalls[0].data);
    assert.equal(postCalls[2].token, 'tok-1');
    assert.equal(postCalls[2].adminKey, 'adm-1');

    // 5b) Top-level POST (updateRecord)
    const updRes = await updateRecord(
      'tok-1',
      'Efectivo y Banco',
      14,
      ['15/08/2026', 'Flete', 'Efectivo', 120],
      ['15/08/2026', 'Flete', 'Efectivo', 100]
    );
    assert.equal(updRes.success, true);
    const updOriginal = postCalls[3];
    const updRetried = postCalls[4];
    // Nunca reutiliza passwordCierre automáticamente en peticiones posteriores
    assert.equal(updOriginal.passwordCierre, undefined);
    assert.equal(updRetried.passwordCierre, 'admin-secret');
    assert.equal(updRetried.action, 'updateRecord');
    assert.equal(updRetried.hoja, 'Efectivo y Banco');
    assert.equal(updRetried.row, 14);
    assert.deepEqual(updRetried.valores, ['15/08/2026', 'Flete', 'Efectivo', 120]);

    // 5c) GET (addCashExpense) también preserva parámetros y añade passwordCierre
    const getRes = await addCashExpense('tok-1', {
      fecha: '2026-08-15',
      producto: 'Agua',
      detalle: 'Efectivo',
      precio: 45,
    });
    assert.equal(getRes.success, true);
    assert.equal(getUrls.length, 2);
    assert.equal(new URL(getUrls[0]).searchParams.get('passwordCierre'), null);
    assert.equal(new URL(getUrls[1]).searchParams.get('passwordCierre'), 'admin-secret');
    assert.equal(new URL(getUrls[1]).searchParams.get('producto'), 'Agua');

    assert.deepEqual(succeededActions, ['admin.ventas.guardar', 'updateRecord', 'addCashExpense']);
  } finally {
    unregister();
  }
});

test('6. admin.unlock interpreta expiresIn: null como sesión administrativa sin vencimiento independiente', async () => {
  (globalThis as any).fetch = async () =>
    new Response(
      JSON.stringify({
        success: true,
        data: {
          adminKey: 'adm-persist-key',
          expiresIn: null,
        },
      }),
      { status: 200 }
    );

  const res = await adminUnlock('tok-1', 'pass-admin');
  assert.equal(res.success, true);
  assert.equal(res.data?.adminKey, 'adm-persist-key');
  assert.equal(res.data?.expiresIn, null);
});

test('7. App.tsx no guarda cierres ni historial en localStorage (solo limpia claves heredadas)', () => {
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.equal(appSource.includes('localStorage.setItem(LEGACY_CIERRES_STORAGE_KEY'), false);
  assert.equal(appSource.includes('localStorage.setItem(LEGACY_POST_CIERRE_STORAGE_KEY'), false);
  assert.equal(appSource.includes('ibnias_cierres_mensuales_v1'), true);
  assert.equal(appSource.includes('localStorage.removeItem(LEGACY_CIERRES_STORAGE_KEY)'), true);
  assert.equal(appSource.includes('localStorage.removeItem(LEGACY_POST_CIERRE_STORAGE_KEY)'), true);
  assert.equal(appSource.includes('adminCierresListar'), true);
  assert.equal(appSource.includes('adminCierresHistorial'), true);
});

test('8. Renderizado de CierreMensualModule e HistorialPostCierreModule con datos centralizados de Google Sheets', async () => {
  const { CierreMensualModule, HistorialPostCierreModule } = await import(
    '../src/components/admin/CierreMensualModule'
  );

  const cierres: CierreMensual[] = [
    { ID: '2026-08', Anio: 2026, Mes: 8, Estado: 'CERRADO', ActualizadoEn: '2026-09-01T12:00:00Z' },
  ];
  const historial: HistorialPostCierreItem[] = [
    {
      ID: 'HIS-1',
      Fecha: '2026-09-05T14:30:00Z',
      Periodo: '2026-08',
      Anio: 2026,
      Mes: 8,
      Modulo: 'Ventas_Mensuales',
      Operacion: 'EDITAR',
      Anterior: '{"TotalVentas":50000}',
      Nuevo: '{"TotalVentas":52000}',
      Contabilizado: false,
      ActualizadoEn: '2026-09-05T14:30:00Z',
    },
  ];

  const cierreHtml = renderToStaticMarkup(
    React.createElement(CierreMensualModule, {
      cierres,
      onSetMonthEstado: async () => ({ success: true }),
    })
  );
  assert.ok(cierreHtml.includes('Control de cierre mensual'));
  assert.ok(cierreHtml.includes('Agosto'));
  assert.equal(cierreHtml.includes('localStorage'), false);

  const histHtml = renderToStaticMarkup(
    React.createElement(HistorialPostCierreModule, {
      items: historial,
      onMarkContabilizado: async () => {},
    })
  );
  assert.ok(histHtml.includes('Ventas y utilidades'));
  assert.ok(!histHtml.includes('Ventas_Mensuales'));
  assert.ok(histHtml.includes('Confirmar contabilización'));
  assert.ok(histHtml.includes('Pendiente'));
});
