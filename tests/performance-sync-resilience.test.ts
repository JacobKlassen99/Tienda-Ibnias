import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  READ_TIMEOUT_MS,
  WRITE_TIMEOUT_MS,
  addInventory,
  adminDeudasCrear,
  adminDeudasPagarAcumulado,
  adminReportesGeneral,
  getSheetRecords,
  isAmbiguousWriteResponse,
  isReadPostAction,
  updateRecord,
} from '../src/api';
import {
  clearAdminMemory,
  clearGeneralMemory,
  getAdminMemoryData,
  getAdminModulesNeedingSync,
  getUnloadedAdminModules,
  isAdminModuleLoaded,
  syncAdminData,
  syncGeneralData,
  verifyAdminWriteOutcome,
  verifyGeneralWriteOutcome,
} from '../src/sync/syncService';
import {
  buildDeudasReportKey,
  buildGeneralReportKey,
  buildSueldosReportKey,
  buildVentasCompararKey,
  buildVentasResumenKey,
  clearAdminReportsCache,
  fetchCachedReporteDeudas,
  fetchCachedReporteGeneral,
  fetchCachedReporteSueldos,
  fetchCachedVentasComparar,
  fetchCachedVentasResumen,
  getCachedReporteDeudas,
  getCachedReporteGeneral,
  getCachedReporteSueldos,
  getCachedVentasComparar,
  getCachedVentasResumen,
  invalidateAdminReportsCacheForModules,
  isCachedReportDirty,
} from '../src/sync/adminReportsCache';

const originalFetch = globalThis.fetch;
const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setMockOnline(online: boolean): void {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(originalNavigatorDescriptor?.value || {}),
      onLine: online,
    },
  });
}

function restoreNavigator(): void {
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor);
  }
}

describe('Optimización de rendimiento, sincronización selectiva y seguridad de red', () => {
  beforeEach(() => {
    clearAdminMemory();
    clearGeneralMemory();
    clearAdminReportsCache();
    setMockOnline(true);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearAdminMemory();
    clearGeneralMemory();
    clearAdminReportsCache();
    restoreNavigator();
  });

  it('1. Sincronización administrativa selectiva conserva módulos y versiones conocidos sin sobrescribir', async () => {
    const sentPayloads: any[] = [];

    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      sentPayloads.push(body);
      const requested: string[] = body.data?.Modulos || [];
      const Modulos: Record<string, any> = {};
      const Versiones: Record<string, number> = {};

      if (requested.includes('trabajadores')) {
        Versiones.trabajadores = 10;
        Modulos.trabajadores = {
          encabezados: ['ID', 'Nombre', 'Activo', 'RecibeSueldo', 'TipoSueldo', 'ImporteMensual'],
          filas: [['T1', 'Ana Pérez', true, true, 'FIJO', 3200]],
        };
      }
      if (requested.includes('deudas')) {
        Versiones.deudas = 4;
        Modulos.deudas = {
          encabezados: ['ID', 'AcreedorID', 'Modalidad', 'FechaInicial', 'Detalle', 'Moneda', 'CapitalInicial'],
          filas: [['D1', 'A1', 'NORMAL', '2026-10-01', 'Préstamo caja', 'BS', 1500]],
        };
      }
      if (requested.includes('pagos_deudas')) {
        Versiones.pagos_deudas = 7;
        Modulos.pagos_deudas = {
          encabezados: ['ID', 'DeudaID', 'AcreedorID', 'TipoPago', 'FechaReal', 'ImportePago'],
          filas: [],
        };
      }

      return jsonResponse({
        success: true,
        data: { Versiones, Modulos, Fecha: '2026-12-10T12:00:00Z' },
      });
    }) as typeof fetch;

    // Cargar primero solo Sueldos ('trabajadores')
    const r1 = await syncAdminData('tok', 'adm', ['trabajadores']);
    assert.equal(r1.success, true);
    assert.equal(isAdminModuleLoaded('trabajadores'), true);
    assert.equal(isAdminModuleLoaded('deudas'), false);
    assert.deepEqual(getUnloadedAdminModules(['trabajadores', 'deudas', 'pagos_deudas']), [
      'deudas',
      'pagos_deudas',
    ]);

    // Luego cargar selectivamente ['deudas', 'pagos_deudas']
    const r2 = await syncAdminData('tok', 'adm', ['deudas', 'pagos_deudas']);
    assert.equal(r2.success, true);
    assert.equal(sentPayloads[1].data.Modulos.length, 2);
    assert.deepEqual(sentPayloads[1].data.Modulos, ['deudas', 'pagos_deudas']);

    const mem = getAdminMemoryData();
    assert.equal(mem.trabajadores.length, 1, 'Debe conservar trabajadores cargados previamente');
    assert.equal(mem.trabajadores[0].Nombre, 'Ana Pérez');
    assert.equal(mem.versiones.trabajadores, 10, 'Debe conservar versión conocida de trabajadores');
    assert.equal(mem.deudas.length, 1);
    assert.equal(mem.versiones.deudas, 4);
    assert.equal(mem.versiones.pagos_deudas, 7);
    assert.deepEqual(
      getAdminModulesNeedingSync(['trabajadores', 'deudas', 'pagos_deudas'], 60_000),
      [],
      'Módulos recién sincronizados no deben solicitar recarga dentro del TTL'
    );
  });

  it('2. Deduplicación por módulo y ejecución paralela de módulos disjuntos (Admin y General)', async () => {
    const adminRequests: string[][] = [];
    const generalRequests: string[][] = [];

    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      await new Promise((r) => setTimeout(r, 25));

      if (body.action === 'admin.sync') {
        const mods = body.data?.Modulos || [];
        adminRequests.push(mods);
        const Modulos: Record<string, any> = {};
        const Versiones: Record<string, number> = {};
        for (const m of mods) {
          Versiones[m] = 1;
          Modulos[m] =
            m === 'deudas'
              ? {
                  encabezados: ['ID', 'AcreedorID', 'Modalidad', 'FechaInicial', 'Detalle', 'Moneda', 'CapitalInicial'],
                  filas: [['D-99', 'A1', 'NORMAL', '2026-10-05', 'Compra', 'BS', 900]],
                }
              : {
                  encabezados: ['ID', 'Nombre', 'Activo', 'RecibeSueldo', 'TipoSueldo', 'ImporteMensual'],
                  filas: [['T-99', 'Luis', true, true, 'FIJO', 2800]],
                };
        }
        return jsonResponse({ success: true, data: { Versiones, Modulos } });
      }

      if (body.action === 'sync') {
        const mods = body.data?.Modulos || [];
        generalRequests.push(mods);
        const Modulos: Record<string, any> = {};
        const Versiones: Record<string, number> = {};
        for (const m of mods) {
          Versiones[m] = 2;
          Modulos[m] =
            m === 'retiro_inventario'
              ? {
                  encabezados: ['FECHA', 'CANTIDAD', 'PRODUCTO', 'DETALLE', 'PRECIO', 'TOTAL'],
                  filas: [['10/12/2026', 1, 'Jabón', 'Material de Limpieza', 15, 15]],
                  numerosFila: [2],
                }
              : {
                  encabezados: ['FECHA', 'DETALLE', 'MONTO'],
                  filas: [['10/12/2026', 'Bono Navidad', 150]],
                  numerosFila: [2],
                };
        }
        return jsonResponse({ success: true, data: { Versiones, Modulos } });
      }

      return jsonResponse({ success: false });
    }) as typeof fetch;

    // 2 solicitudes iguales a ['deudas'] + 1 disjunta a ['trabajadores'] en paralelo
    const [a1, a2, a3] = await Promise.all([
      syncAdminData('tok', 'adm', ['deudas']),
      syncAdminData('tok', 'adm', ['deudas']),
      syncAdminData('tok', 'adm', ['trabajadores']),
    ]);

    assert.equal(a1.success && a2.success && a3.success, true);
    assert.equal(
      adminRequests.length,
      2,
      'Debe coalescer las dos solicitudes idénticas de deudas y correr trabajadores en paralelo'
    );
    assert.equal(getAdminMemoryData().deudas.length, 1);
    assert.equal(getAdminMemoryData().trabajadores.length, 1);

    // Mismo comportamiento en syncGeneralData
    const [g1, g2, g3] = await Promise.all([
      syncGeneralData('tok', ['retiro_inventario'], { fetchOptions: false }),
      syncGeneralData('tok', ['retiro_inventario'], { fetchOptions: false }),
      syncGeneralData('tok', ['bonificaciones'], { fetchOptions: false }),
    ]);

    assert.equal(g1.success && g2.success && g3.success, true);
    assert.equal(generalRequests.length, 2);
  });

  it('3. Invalidación selectiva SWR marca solo reportes afectados como dirty y conserva datos visibles', async () => {
    let ventasTotal = 5000;
    let ventasResumenFetches = 0;

    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      const action = String(body.action || '');
      if (action === 'admin.reportes.general') {
        return jsonResponse({
          success: true,
          data: {
            periodo: { tipo: 'MENSUAL', desde: '2026-10-01', hasta: '2026-10-31' },
            ventas: {
              MesesRegistrados: 1,
              registros: [],
              totales: { VentasEfectivo: 0, VentasBanco: 0, VentasCuenta: 0, TotalVentas: ventasTotal, Utilidades: 1000, Compras: 2000 },
            },
            sueldos: { totalBs: 0, pagadoBs: 0, lineas: [] },
            deudas: { totales: { PrestamosBs: 0, PagosBs: 0, InteresesBs: 0, CapitalBs: 0 }, registroGeneral: [], saldosAlCierre: [] },
            totales: { VentasBs: ventasTotal, UtilidadesBs: 1000, ComprasBs: 2000, SueldosPagadosBs: 0, PagosAcreedoresBs: 0, InteresesBs: 0, CapitalBs: 0, TotalDesembolsosBs: 0 },
          },
        });
      }
      if (action === 'admin.reportes.deudas') {
        return jsonResponse({
          success: true,
          data: {
            periodo: { tipo: 'MENSUAL', desde: '2026-10-01', hasta: '2026-10-31' },
            totales: { PrestamosBs: 2000, PagosBs: 500, InteresesBs: 0, CapitalBs: 500 },
            registroGeneral: [],
            saldosAlCierre: [],
          },
        });
      }
      if (action === 'admin.reportes.sueldos') {
        return jsonResponse({
          success: true,
          data: { periodo: { tipo: 'MENSUAL', desde: '2026-10-01', hasta: '2026-10-31' }, criterio: 'PAGADO', totalBs: 3000, pagadoBs: 3000, lineas: [] },
        });
      }
      if (action === 'admin.ventas.resumen') {
        ventasResumenFetches += 1;
        return jsonResponse({
          success: true,
          data: {
            periodo: { tipo: 'ANUAL', anio: 2026 },
            registros: [],
            totales: { VentasEfectivo: 0, VentasBanco: 0, VentasCuenta: 0, TotalVentas: ventasTotal, Utilidades: 1000, Compras: 2000 },
          },
        });
      }
      if (action === 'admin.ventas.comparar') {
        return jsonResponse({
          success: true,
          data: {
            Anio: 2026,
            AnioAnterior: 2025,
            Meses: [],
            Actual: { VentasEfectivo: 0, VentasBanco: 0, VentasCuenta: 0, TotalVentas: ventasTotal, Utilidades: 1000, Compras: 2000, MargenUtilidades: 20 },
            Anterior: { VentasEfectivo: 0, VentasBanco: 0, VentasCuenta: 0, TotalVentas: 4000, Utilidades: 800, Compras: 1500, MargenUtilidades: 20 },
          },
        });
      }
      return jsonResponse({ success: false });
    }) as typeof fetch;

    await Promise.all([
      fetchCachedReporteGeneral('tok', 'adm', { Anio: 2026, Mes: 10 }),
      fetchCachedReporteDeudas('tok', 'adm', { Anio: 2026, Mes: 10 }),
      fetchCachedReporteSueldos('tok', 'adm', { Anio: 2026, Mes: 10, Criterio: 'PAGADO' }),
      fetchCachedVentasResumen('tok', 'adm', { Anio: 2026 }),
      fetchCachedVentasComparar('tok', 'adm', { Anio: 2026, AnioAnterior: 2025 }),
    ]);

    assert.equal(ventasResumenFetches, 1);

    // Invalidar únicamente ventas_mensuales
    invalidateAdminReportsCacheForModules(['ventas_mensuales']);

    assert.equal(isCachedReportDirty(buildGeneralReportKey({ Anio: 2026, Mes: 10 })), true);
    assert.equal(isCachedReportDirty(buildVentasResumenKey({ Anio: 2026 })), true);
    assert.equal(isCachedReportDirty(buildVentasCompararKey({ Anio: 2026, AnioAnterior: 2025 })), true);
    assert.equal(
      isCachedReportDirty(buildDeudasReportKey({ Anio: 2026, Mes: 10 })),
      false,
      'Reporte de deudas no debe marcarse dirty al editar ventas'
    );
    assert.equal(
      isCachedReportDirty(buildSueldosReportKey({ Anio: 2026, Mes: 10, Criterio: 'PAGADO' })),
      false,
      'Reporte de sueldos no debe marcarse dirty al editar ventas'
    );

    // Datos previos siguen disponibles de forma sincrónica (SWR sin parpadeo a cero)
    assert.equal(getCachedVentasResumen({ Anio: 2026 })?.totales.TotalVentas, 5000);
    assert.equal(getCachedReporteGeneral({ Anio: 2026, Mes: 10 })?.totales.VentasBs, 5000);
    assert.equal(getCachedReporteDeudas({ Anio: 2026, Mes: 10 })?.totales.PrestamosBs, 2000);
    assert.equal(getCachedReporteSueldos({ Anio: 2026, Mes: 10, Criterio: 'PAGADO' })?.totalBs, 3000);
    assert.equal(getCachedVentasComparar({ Anio: 2026, AnioAnterior: 2025 })?.Actual.TotalVentas, 5000);

    // Al reabrir la pantalla afectada se revalida en segundo plano y limpia el dirty
    ventasTotal = 7500;
    const refreshed = await fetchCachedVentasResumen('tok', 'adm', { Anio: 2026 });
    assert.equal(refreshed.success, true);
    assert.equal(refreshed.fromCache, false);
    assert.equal(ventasResumenFetches, 2);
    assert.equal(getCachedVentasResumen({ Anio: 2026 })?.totales.TotalVentas, 7500);
    assert.equal(isCachedReportDirty(buildVentasResumenKey({ Anio: 2026 })), false);
  });

  it('4. Lecturas aplican timeouts diferenciados y reintento acotado (nunca cuando está sin conexión)', async () => {
    assert.equal(READ_TIMEOUT_MS, 18_000);
    assert.equal(WRITE_TIMEOUT_MS, 35_000);
    assert.equal(isReadPostAction('admin.sync'), true);
    assert.equal(isReadPostAction('admin.reportes.general'), true);
    assert.equal(isReadPostAction('admin.deudas.crear'), false);

    let readAttempts = 0;
    globalThis.fetch = (async () => {
      readAttempts += 1;
      if (readAttempts === 1) {
        return jsonResponse({ error: 'Temporal' }, 503);
      }
      return jsonResponse({
        success: true,
        data: {
          periodo: { tipo: 'MENSUAL', desde: '2026-10-01', hasta: '2026-10-31' },
          ventas: { MesesRegistrados: 0, registros: [], totales: { VentasEfectivo: 0, VentasBanco: 0, VentasCuenta: 0, TotalVentas: 0, Utilidades: 0, Compras: 0 } },
          sueldos: { totalBs: 0, pagadoBs: 0, lineas: [] },
          deudas: { totales: { PrestamosBs: 0, PagosBs: 0, InteresesBs: 0, CapitalBs: 0 }, registroGeneral: [], saldosAlCierre: [] },
          totales: { VentasBs: 0, UtilidadesBs: 0, ComprasBs: 0, SueldosPagadosBs: 0, PagosAcreedoresBs: 0, InteresesBs: 0, CapitalBs: 0, TotalDesembolsosBs: 0 },
        },
      });
    }) as typeof fetch;

    const okAfterRetry = await adminReportesGeneral('tok', 'adm', { Anio: 2026, Mes: 10 });
    assert.equal(okAfterRetry.success, true);
    assert.equal(readAttempts, 2, 'Lectura con HTTP 503 debe reintentar y recuperarse');

    // También GET read (`records`) reintenta si falla por red una vez
    let getAttempts = 0;
    globalThis.fetch = (async () => {
      getAttempts += 1;
      if (getAttempts === 1) {
        throw new Error('Fallo de red transitorio');
      }
      return jsonResponse({ success: true, hoja: 'Bonificaciones', registros: [] });
    }) as typeof fetch;

    const getRes = await getSheetRecords('Bonificaciones', 'tok');
    assert.equal(getRes.success, true);
    assert.equal(getAttempts, 2);

    // Offline: nunca realiza fetch ni reintentos
    setMockOnline(false);
    let offlineCalls = 0;
    globalThis.fetch = (async () => {
      offlineCalls += 1;
      return jsonResponse({ success: true });
    }) as typeof fetch;

    const offlineRead = await adminReportesGeneral('tok', 'adm', { Anio: 2026, Mes: 10 });
    assert.equal(offlineRead.success, false);
    assert.equal(offlineCalls, 0);
  });

  it('5. Escrituras nunca reintentan automáticamente tras caída/timeout y verifican en servidor para evitar duplicados', async () => {
    let addCalls = 0;
    let createDeudaCalls = 0;
    let payAcumCalls = 0;
    let editRecordCalls = 0;

    let serverHasGeneralInsert = false;
    let serverHasDeudaInsert = false;
    let serverHasPayInsert = false;

    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      const urlStr = String(url);
      const method = init?.method || 'GET';

      if (method === 'GET') {
        const parsed = new URL(urlStr);
        const action = parsed.searchParams.get('action');
        if (action === 'addInventory') {
          addCalls += 1;
          serverHasGeneralInsert = true; // El servidor SÍ lo procesó antes de perder respuesta
          throw new Error('Conexión interrumpida antes de recibir respuesta');
        }
        return jsonResponse({ success: true });
      }

      const body = JSON.parse(String(init?.body || '{}'));
      const action = String(body.action || '');

      if (action === 'updateRecord') {
        editRecordCalls += 1;
        return jsonResponse({ error: 'Gateway timeout' }, 504);
      }

      if (action === 'admin.deudas.crear') {
        createDeudaCalls += 1;
        serverHasDeudaInsert = true;
        throw new Error('Network dropped');
      }

      if (action === 'admin.deudas.pagarAcumulado') {
        payAcumCalls += 1;
        serverHasPayInsert = false; // El servidor NO alcanzó a guardarlo
        throw new Error('Network dropped');
      }

      if (action === 'sync') {
        return jsonResponse({
          success: true,
          data: {
            Versiones: { retiro_inventario: serverHasGeneralInsert ? 2 : 1 },
            Modulos: {
              retiro_inventario: {
                encabezados: ['FECHA', 'CANTIDAD', 'PRODUCTO', 'DETALLE', 'PRECIO', 'TOTAL'],
                filas: serverHasGeneralInsert
                  ? [['11/12/2026', 2, 'Cloro', 'Material de Limpieza', 20, 40]]
                  : [],
                numerosFila: serverHasGeneralInsert ? [2] : [],
              },
            },
          },
        });
      }

      if (action === 'admin.sync') {
        return jsonResponse({
          success: true,
          data: {
            Versiones: { deudas: 2, pagos_deudas: 2 },
            Modulos: {
              deudas: {
                encabezados: ['ID', 'AcreedorID', 'Modalidad', 'FechaInicial', 'Detalle', 'Moneda', 'CapitalInicial'],
                filas: serverHasDeudaInsert
                  ? [['D-NEW-1', 'A1', 'NORMAL', '2026-12-11', 'Capital tienda', 'BS', 4500]]
                  : [],
              },
              pagos_deudas: {
                encabezados: ['ID', 'DeudaID', 'AcreedorID', 'TipoPago', 'FechaReal', 'ImportePago', 'MetodoPago'],
                filas: serverHasPayInsert
                  ? [['P-1', 'D1', 'A1', 'NORMAL', '2026-12-11', 500, 'Efectivo']]
                  : [],
              },
            },
          },
        });
      }

      return jsonResponse({ success: false });
    }) as typeof fetch;

    // A) Alta general con respuesta caída -> CERO reintentos automáticos + verificación confirma 'persisted'
    const addRes = await addInventory('tok', {
      fecha: '2026-12-11',
      producto: 'Cloro',
      detalle: 'Material de Limpieza',
      cantidad: 2,
      precio: 20,
    });
    assert.equal(addRes.success, false);
    assert.equal(isAmbiguousWriteResponse(addRes), true);
    assert.equal(addCalls, 1, 'addInventory NO debe reintentarse automáticamente');

    const generalVerify = await verifyGeneralWriteOutcome({
      token: 'tok',
      hoja: 'Retiro de inventario',
      mode: 'create',
      expectedFechaISO: '2026-12-11',
      expectedProducto: 'Cloro',
      expectedDetalle: 'Material de Limpieza',
      expectedMonto: 40,
    });
    assert.equal(generalVerify.status, 'persisted', 'Debe detectar que el registro sí se guardó en Sheets');

    // B) Edición general con HTTP 504 -> CERO reintentos automáticos y marcado ambiguo
    const editRes = await updateRecord('tok', 'Retiro de inventario', 2, ['11/12/2026', 3, 'Cloro', 'Material de Limpieza', 20, 60]);
    assert.equal(editRes.success, false);
    assert.equal(isAmbiguousWriteResponse(editRes), true);
    assert.equal(editRecordCalls, 1, 'updateRecord NO debe reintentarse automáticamente');

    // C) Creación de deuda con caída -> 1 solo envío, verificación encuentra 'persisted'
    const deudaRes = await adminDeudasCrear('tok', 'adm', {
      AcreedorID: 'A1',
      Modalidad: 'NORMAL',
      FechaInicial: '2026-12-11',
      Detalle: 'Capital tienda',
      Moneda: 'BS',
      CapitalInicial: 4500,
      TipoCambioInicial: 1,
    });
    assert.equal(deudaRes.success, false);
    assert.equal(isAmbiguousWriteResponse(deudaRes), true);
    assert.equal(createDeudaCalls, 1, 'admin.deudas.crear NO debe reintentarse automáticamente');

    const deudaVerify = await verifyAdminWriteOutcome({
      token: 'tok',
      adminKey: 'adm',
      modules: ['deudas'],
      check: (data) => data.deudas.some((d) => d.Detalle === 'Capital tienda' && d.CapitalInicial === 4500),
    });
    assert.equal(deudaVerify.status, 'persisted');

    // D) Pago acumulado con caída -> 1 solo envío, verificación detecta 'not_persisted' para habilitar reintento seguro
    const payRes = await adminDeudasPagarAcumulado('tok', 'adm', {
      AcreedorID: 'A1',
      Moneda: 'BS',
      FechaReal: '2026-12-11',
      ImportePago: 500,
      MetodoPago: 'Efectivo',
      TipoCambio: 1,
      Detalle: 'Abono',
    });
    assert.equal(payRes.success, false);
    assert.equal(isAmbiguousWriteResponse(payRes), true);
    assert.equal(payAcumCalls, 1);

    const payVerify = await verifyAdminWriteOutcome({
      token: 'tok',
      adminKey: 'adm',
      modules: ['pagos_deudas'],
      check: (data) => data.pagos_deudas.some((p) => p.AcreedorID === 'A1' && p.ImportePago === 500),
    });
    assert.equal(payVerify.status, 'not_persisted');
  });
});
