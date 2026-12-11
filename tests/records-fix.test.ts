import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getDaysInMonth,
  isValidCalendarYMD,
  parseCalendarDate,
  toCalendarDMY,
  toCalendarISO,
  toCalendarKey,
} from '../src/utils/calendarDate';
import { formatDateES, normalizeToISODate } from '../src/utils/adminFormat';
import {
  authorizeRecord,
  deleteRecord,
  deleteRecordWithAuth,
  getModuleExpectedColumnCount,
  parseSheetRow,
  roundMoney2,
  updateRecord,
  updateRecordWithAuth,
} from '../src/api';
import {
  buildKnownGeneralVersions,
  generalSnapshotsToRegistroItems,
  readAllGeneralModulesFromIDB,
  removeSnapshotRowInRecords,
  updateSnapshotRowInRecords,
  writeGeneralModulesToIDB,
} from '../src/sync/generalCache';
import {
  clearGeneralMemory,
  getGeneralMemoryData,
  hydrateGeneralMemoryFromIDB,
  reconcileDeletedGeneralRecordLocally,
  reconcileEditedGeneralRecordLocally,
  resetGeneralCache,
  syncGeneralData,
} from '../src/sync/syncService';

// ============================================================================
// SIMULADOR AISLADO DE GOOGLE APPS SCRIPT (Código.gs + AdminSync.gs)
// Nunca realiza peticiones reales a producción.
// ============================================================================

type SheetCell = string | number;

interface SimSheet {
  encabezados: string[];
  // Cada índice i corresponde a la fila real (i + 2) en Google Sheets
  rows: (SheetCell[] | null)[];
  version: number;
}

class MockAppsScriptBackend {
  sheets: Record<string, SimSheet> = {
    'Retiro de inventario': {
      encabezados: ['FECHA', 'CANTIDAD', 'PRODUCTO', 'DETALLE', 'PRECIO', 'TOTAL'],
      rows: [
        ['09/12/2026', 2, 'Detergente', 'Material de Limpieza', 15, 30],
        null, // Fila 3 vacía (simula hueco / categoría auxiliar)
        ['31/12/2026', 1, 'Escoba', 'Material de Limpieza', 25, 25], // Fila real 4
      ],
      version: 1,
    },
    'Gastos de Caja y Banco': {
      encabezados: ['FECHA', 'PRODUCTO', 'DETALLE', 'PRECIO'],
      rows: [
        ['05/12/2026', 'Luz', 'CRE', 150], // Fila real 2
        null, // Fila 3 vacía
        null, // Fila 4 vacía
        ['09/12/2026', 'Flete', 'Fletes', 80, 'CatAux1', 'CatAux2'], // Fila real 5 con columnas auxiliares
      ],
      version: 1,
    },
    Vencidos: {
      encabezados: ['FECHA', 'CANTIDAD', 'PRODUCTO', 'PRECIO COMPRA', 'PRECIO VENTA', 'PÉRDIDA'],
      rows: [
        ['09/12/2026', 3, 'Yogurt', 10, 10, 0], // Fila real 2 con pérdida válida = 0
        ['15/12/2026', 2, 'Leche', 8, 2, 12], // Fila real 3
      ],
      version: 1,
    },
    'Compra bienes y Construccion': {
      encabezados: ['FECHA', 'PRODUCTO', 'DETALLE', 'PRECIO'],
      rows: [['29/02/2024', 'Cemento', 'Construccion', 520]], // Fila real 2 (año bisiesto)
      version: 1,
    },
    Bonificaciones: {
      encabezados: ['FECHA', 'DETALLE', 'MONTO'],
      rows: [['01/12/2026', 'Bono Meta', 200]], // Fila real 2
      version: 1,
    },
  };

  moduleMap: Record<string, string> = {
    retiro_inventario: 'Retiro de inventario',
    gastos_caja_banco: 'Gastos de Caja y Banco',
    vencidos: 'Vencidos',
    compra_bienes_construccion: 'Compra bienes y Construccion',
    bonificaciones: 'Bonificaciones',
  };

  authKeys = new Map<
    string,
    { operacion: 'updateRecord' | 'deleteRecord'; hoja: string; row: number; used: boolean }
  >();

  calls: { method: string; action: string; payload: any }[] = [];
  forceNextUpdateError: string | null = null;
  userPassword = 'user123';
  adminToken = 'tok-admin';
  userToken = 'tok-user';

  private serializeSnapshot(hoja: string) {
    const s = this.sheets[hoja];
    const filas: SheetCell[][] = [];
    const numerosFila: number[] = [];
    s.rows.forEach((rowCells, idx) => {
      if (!rowCells) return;
      const colCount = getModuleExpectedColumnCount(hoja);
      filas.push(rowCells.slice(0, colCount));
      numerosFila.push(idx + 2);
    });
    return {
      encabezados: s.encabezados,
      filas,
      numerosFila,
    };
  }

  handleFetch(url: string, init?: RequestInit): Response {
    const method = init?.method || 'GET';
    if (method === 'GET') {
      const parsedUrl = new URL(url);
      const action = parsedUrl.searchParams.get('action') || '';
      this.calls.push({ method, action, payload: Object.fromEntries(parsedUrl.searchParams) });
      if (action === 'options') {
        return new Response(
          JSON.stringify({
            success: true,
            inventario: ['Material de Limpieza', 'Uso propio'],
            caja: ['Fletes', 'CRE', 'Otros'],
            compra: ['Compra de Bienes', 'Construccion'],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ success: false, error: `Acción GET inesperada: ${action}` }), {
        status: 200,
      });
    }

    const body = JSON.parse(String(init?.body || '{}'));
    const action = String(body.action || '');
    this.calls.push({ method, action, payload: body });

    if (action === 'sync') {
      const modulos: string[] = body.data?.Modulos || [];
      const versionesReq: Record<string, number> = body.data?.Versiones || {};
      const Versiones: Record<string, number> = {};
      const Modulos: Record<string, any> = {};

      for (const mod of modulos) {
        const hoja = this.moduleMap[mod];
        if (!hoja) continue;
        const sheet = this.sheets[hoja];
        Versiones[mod] = sheet.version;
        if (versionesReq[mod] !== sheet.version) {
          Modulos[mod] = this.serializeSnapshot(hoja);
        }
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: { Versiones, Modulos, Fecha: '2026-12-10T10:00:00.000Z' },
        }),
        { status: 200 }
      );
    }

    if (action === 'records.authorize') {
      const { token, password, operacion, hoja, row, valoresOriginales } = body;
      if (token !== this.userToken && token !== this.adminToken) {
        return new Response(JSON.stringify({ success: false, error: 'Sesión expirada' }), { status: 200 });
      }
      if (password !== this.userPassword) {
        return new Response(
          JSON.stringify({ success: false, error: 'Contraseña incorrecta.' }),
          { status: 200 }
        );
      }
      const sheet = this.sheets[hoja];
      const idx = Number(row) - 2;
      const existing = sheet?.rows[idx];
      if (!existing) {
        return new Response(
          JSON.stringify({ success: false, error: 'La fila no existe o cambió.' }),
          { status: 200 }
        );
      }
      const expectedCols = getModuleExpectedColumnCount(hoja);
      const currentSliced = existing.slice(0, expectedCols);
      if (JSON.stringify(currentSliced) !== JSON.stringify(valoresOriginales)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'valoresOriginales no coincide con el registro actual.',
          }),
          { status: 200 }
        );
      }
      const key = `AK-${this.authKeys.size + 1}`;
      this.authKeys.set(key, { operacion, hoja, row: Number(row), used: false });
      return new Response(
        JSON.stringify({ success: true, authorizationKey: key, expiresIn: 120 }),
        { status: 200 }
      );
    }

    if (action === 'updateRecord') {
      if (this.forceNextUpdateError) {
        const msg = this.forceNextUpdateError;
        this.forceNextUpdateError = null;
        return new Response(JSON.stringify({ success: false, error: msg }), { status: 200 });
      }
      const { token, authorizationKey, hoja, row, valores, valoresOriginales } = body;
      const isAdmin = token === this.adminToken;
      if (!isAdmin) {
        const entry = this.authKeys.get(authorizationKey);
        if (!entry || entry.used || entry.operacion !== 'updateRecord' || entry.hoja !== hoja || entry.row !== Number(row)) {
          return new Response(
            JSON.stringify({ success: false, error: 'authorizationKey inválida o ya utilizada.' }),
            { status: 200 }
          );
        }
        entry.used = true;
      } else {
        if (!Array.isArray(valoresOriginales)) {
          return new Response(
            JSON.stringify({ success: false, error: 'Administrador debe enviar valoresOriginales.' }),
            { status: 200 }
          );
        }
      }
      const sheet = this.sheets[hoja];
      const idx = Number(row) - 2;
      if (!sheet || !sheet.rows[idx]) {
        return new Response(JSON.stringify({ success: false, error: 'Fila no existe.' }), { status: 200 });
      }
      if (isAdmin) {
        const expectedCols = getModuleExpectedColumnCount(hoja);
        const currentSliced = sheet.rows[idx]!.slice(0, expectedCols);
        if (JSON.stringify(currentSliced) !== JSON.stringify(valoresOriginales)) {
          return new Response(
            JSON.stringify({ success: false, error: 'valoresOriginales no coincide.' }),
            { status: 200 }
          );
        }
      }
      sheet.rows[idx] = [...valores];
      sheet.version += 1;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }

    if (action === 'deleteRecord') {
      const { token, authorizationKey, hoja, row, valoresOriginales } = body;
      const isAdmin = token === this.adminToken;
      if (!isAdmin) {
        const entry = this.authKeys.get(authorizationKey);
        if (!entry || entry.used || entry.operacion !== 'deleteRecord' || entry.hoja !== hoja || entry.row !== Number(row)) {
          return new Response(
            JSON.stringify({ success: false, error: 'authorizationKey inválida o ya utilizada.' }),
            { status: 200 }
          );
        }
        entry.used = true;
      } else if (!Array.isArray(valoresOriginales)) {
        return new Response(
          JSON.stringify({ success: false, error: 'Administrador debe enviar valoresOriginales.' }),
          { status: 200 }
        );
      }
      const sheet = this.sheets[hoja];
      const idx = Number(row) - 2;
      if (!sheet || !sheet.rows[idx]) {
        return new Response(JSON.stringify({ success: false, error: 'Fila no existe.' }), { status: 200 });
      }
      // Simular deleteRow real de Google Sheets: elimina la fila y desplaza las siguientes hacia arriba!
      sheet.rows.splice(idx, 1);
      sheet.version += 1;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }

    return new Response(JSON.stringify({ success: false, error: `Acción desconocida: ${action}` }), {
      status: 200,
    });
  }
}

// ============================================================================
// MOCK LIGERO DE IndexedDB PARA VERIFICAR INVALIDACIÓN DE CACHÉ V1 -> V2
// ============================================================================

function installMockIndexedDB(initialOldVersion = 1, legacyModulesData: any[] = []) {
  let dbVersion = initialOldVersion;
  const stores: Record<string, Map<string, any>> = {
    general_modules: new Map<string, any>(),
    general_meta: new Map<string, any>(),
  };
  for (const modEntry of legacyModulesData) {
    stores.general_modules.set(modEntry.module, modEntry);
  }
  if (legacyModulesData.length > 0) {
    stores.general_meta.set('lastSyncedAt', { key: 'lastSyncedAt', value: '2026-12-01T00:00:00Z' });
  }

  const fakeIndexedDB = {
    open(_name: string, requestedVersion?: number) {
      const req: any = {
        result: null,
        transaction: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        const oldVersion = dbVersion;
        const targetVersion = requestedVersion ?? oldVersion;
        const makeStoreApi = (storeName: string) => ({
          getAll() {
            const r: any = { result: Array.from(stores[storeName].values()), onsuccess: null };
            queueMicrotask(() => r.onsuccess?.());
            return r;
          },
          get(key: string) {
            const r: any = { result: stores[storeName].get(key), onsuccess: null };
            queueMicrotask(() => r.onsuccess?.());
            return r;
          },
          put(val: any) {
            const key = storeName === 'general_modules' ? val.module : val.key;
            stores[storeName].set(key, val);
          },
          delete(key: string) {
            stores[storeName].delete(key);
          },
          clear() {
            stores[storeName].clear();
          },
        });

        const db: any = {
          objectStoreNames: {
            contains: (name: string) => name in stores,
          },
          createObjectStore(name: string) {
            stores[name] = stores[name] || new Map();
            return makeStoreApi(name);
          },
          transaction(storeNames: string[]) {
            const tx: any = {
              objectStore: (name: string) => makeStoreApi(name),
              oncomplete: null,
              onerror: null,
            };
            void storeNames;
            queueMicrotask(() => tx.oncomplete?.());
            return tx;
          },
          close() {},
        };

        req.result = db;
        if (targetVersion > oldVersion) {
          dbVersion = targetVersion;
          req.transaction = {
            objectStore: (name: string) => makeStoreApi(name),
          };
          req.onupgradeneeded?.({ oldVersion, newVersion: targetVersion });
          req.transaction = null;
        }
        req.onsuccess?.();
      });
      return req;
    },
  };

  (globalThis as any).window = { indexedDB: fakeIndexedDB };
  return { stores, getVersion: () => dbVersion };
}

// ============================================================================
// PRUEBAS AUTOMATIZADAS (CUBREN LOS 16 PUNTOS DE VERIFICACIÓN)
// ============================================================================

test('Fechas calendario DD/MM/YYYY nunca se desplazan ni usan Date(text) / toISOString', () => {
  // Check 3 & 14: 09/12/2026, 31/12/2026, 29/02/2024, y rechazo de inválidas
  assert.deepEqual(parseCalendarDate('09/12/2026'), { year: 2026, month: 12, day: 9 });
  assert.equal(toCalendarISO('09/12/2026'), '2026-12-09');
  assert.equal(toCalendarDMY('2026-12-09'), '09/12/2026');
  assert.equal(formatDateES('09/12/2026'), '09/12/2026');
  assert.equal(normalizeToISODate('09/12/2026'), '2026-12-09');

  // Fin de mes y fin de año
  assert.equal(toCalendarISO('31/12/2026'), '2026-12-31');
  assert.equal(toCalendarDMY('2026-12-31'), '31/12/2026');
  assert.equal(toCalendarISO('31/01/2026'), '2026-01-31');
  assert.equal(toCalendarISO('30/04/2026'), '2026-04-30');
  assert.equal(toCalendarISO('29/02/2024'), '2024-02-29'); // bisiesto válido
  assert.equal(getDaysInMonth(2024, 2), 29);
  assert.equal(getDaysInMonth(2025, 2), 28);

  // Fechas inválidas jamás devuelven hoy
  assert.equal(isValidCalendarYMD(2025, 2, 29), false);
  assert.equal(parseCalendarDate('29/02/2025'), null);
  assert.equal(parseCalendarDate('31/02/2026'), null);
  assert.equal(normalizeToISODate('31/02/2026'), '');
  assert.equal(formatDateES('31/02/2026'), '—');

  // Ordenamiento numérico calendario (YYYYMMDD)
  assert.ok(toCalendarKey('31/12/2026') > toCalendarKey('09/12/2026'));
  assert.ok(toCalendarKey('09/12/2026') > toCalendarKey('01/12/2026'));
});

test('Parseo de los 5 módulos: columnas exactas, exclusión de auxiliares y conservación de importe 0', () => {
  // Check 12: 5 módulos y columnas auxiliares
  const inv = parseSheetRow('Retiro de inventario', 'Inventario', 4, [
    '09/12/2026',
    2,
    'Detergente',
    'Material de Limpieza',
    15.5,
    31,
    'COL_AUXILIAR_IGNORADA',
  ]);
  assert.ok(inv);
  assert.deepEqual(inv.rawValores, ['09/12/2026', 2, 'Detergente', 'Material de Limpieza', 15.5, 31]);
  assert.equal(inv.monto, 31);

  const caja = parseSheetRow('Gastos de Caja y Banco', 'Efectivo y Banco', 5, [
    '09/12/2026',
    'Flete',
    'Fletes',
    80,
    'Aux1',
    'Aux2',
  ]);
  assert.ok(caja);
  assert.deepEqual(caja.rawValores, ['09/12/2026', 'Flete', 'Fletes', 80]);

  // Movimiento válido con importe 0 (ej. Vencidos donde PrecioCompra === PrecioVenta -> Pérdida = 0)
  const vencZero = parseSheetRow('Vencidos', 'Vencidos', 2, [
    '09/12/2026',
    3,
    'Yogurt',
    10,
    10,
    0,
  ]);
  assert.ok(vencZero);
  assert.equal(vencZero.monto, 0);
  assert.deepEqual(vencZero.rawValores, ['09/12/2026', 3, 'Yogurt', 10, 10, 0]);

  const compra = parseSheetRow('Compra bienes y Construccion', 'Compra bienes y Construccion', 2, [
    '29/02/2024',
    'Cemento',
    'Construccion',
    520,
  ]);
  assert.ok(compra);
  assert.deepEqual(compra.rawValores, ['29/02/2024', 'Cemento', 'Construccion', 520]);

  const bonif = parseSheetRow('Bonificaciones', 'Bonificaciones', 2, ['01/12/2026', 'Bono', 200]);
  assert.ok(bonif);
  assert.deepEqual(bonif.rawValores, ['01/12/2026', 'Bono', 200]);

  // Encabezados, vacías y filas solo de categorías auxiliares deben excluirse
  assert.equal(parseSheetRow('Gastos de Caja y Banco', 'Efectivo y Banco', 1, ['FECHA', 'PRODUCTO', 'DETALLE', 'PRECIO']), null);
  assert.equal(parseSheetRow('Gastos de Caja y Banco', 'Efectivo y Banco', 3, ['', '', '', '', 'SoloCategoriaAux']), null);
  assert.equal(parseSheetRow('Gastos de Caja y Banco', 'Efectivo y Banco', 4, ['09/12/2026', '', '', '']), null);
});

test('Caché antigua v1 sin numerosFila se invalida limpiamente al hidratar y usar syncGeneralData', async () => {
  // Check 11: simular caché heredada v1 sin numerosFila
  const legacyCache = [
    {
      module: 'gastos_caja_banco',
      version: 99,
      snapshot: {
        encabezados: ['FECHA', 'PRODUCTO', 'DETALLE', 'PRECIO'],
        filas: [['2026-12-08T23:00:00Z', 'Flete viejo', 'Fletes', 80]],
        // Sin numerosFila
      },
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const { stores } = installMockIndexedDB(1, legacyCache);
  clearGeneralMemory();

  const backend = new MockAppsScriptBackend();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    backend.handleFetch(String(input), init)) as typeof fetch;

  try {
    const hydrated = await hydrateGeneralMemoryFromIDB();
    // La caché vieja sin numerosFila debe descartarse
    assert.equal(hydrated.data.records.length, 0);
    assert.equal(stores.general_modules.size, 0);

    const syncRes = await syncGeneralData(backend.userToken);
    assert.equal(syncRes.success, true);

    const flete = syncRes.data.records.find((r) => r.producto === 'Flete');
    assert.ok(flete);
    // Fila real en backend es 5 (porque filas 3 y 4 están vacías!), NO idx+2 (=3)
    assert.equal(flete.row, 5);
    assert.equal(flete.fecha, '09/12/2026');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Edición doble Bs 80 -> Bs 100 -> Bs 120 por usuario estándar: 1 solo registro, fecha intacta, contraseña en cada guardado, sin add*', async () => {
  // Checks 1, 2, 3, 4, 5, 6, 7, 10, 13
  installMockIndexedDB(2, []);
  clearGeneralMemory();
  const backend = new MockAppsScriptBackend();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    backend.handleFetch(String(input), init)) as typeof fetch;

  try {
    await resetGeneralCache();
    await syncGeneralData(backend.userToken);

    const initialCaja = getGeneralMemoryData().records.filter(
      (r) => r.hoja === 'Gastos de Caja y Banco'
    );
    assert.equal(initialCaja.length, 2);

    // Simular lista filtrada/ordenada donde Flete queda en posición visual 0 (aunque su fila real sea 5)
    const filteredSorted = [...initialCaja].sort((a, b) => toCalendarKey(b.fecha) - toCalendarKey(a.fecha));
    const target = filteredSorted[0];
    assert.equal(target.producto, 'Flete');
    assert.equal(target.row, 5);
    assert.equal(target.monto, 80);
    assert.equal(target.fecha, '09/12/2026');

    const valoresOriginales1 = target.rawValores!;
    assert.deepEqual(valoresOriginales1, ['09/12/2026', 'Flete', 'Fletes', 80]);

    // Check 6: Contraseña incorrecta bloquea updateRecord
    const wrongAuth = await authorizeRecord({
      token: backend.userToken,
      password: 'wrong',
      operacion: 'updateRecord',
      hoja: target.hoja,
      row: target.row,
      valoresOriginales: valoresOriginales1,
    });
    assert.equal(wrongAuth.success, false);
    assert.equal(backend.calls.filter((c) => c.action === 'updateRecord').length, 0);

    // Check 1 (Primera edición): Bs 80 -> Bs 100 (fecha 09/12/2026 intacta)
    const auth1 = await authorizeRecord({
      token: backend.userToken,
      password: backend.userPassword,
      operacion: 'updateRecord',
      hoja: target.hoja,
      row: target.row,
      valoresOriginales: valoresOriginales1,
    });
    assert.equal(auth1.success, true);
    assert.ok(auth1.authorizationKey);
    const authCall1 = backend.calls.findLast((c) => c.action === 'records.authorize');
    assert.equal(authCall1?.action, 'records.authorize');

    const valores1 = [toCalendarDMY(toCalendarISO(target.fecha)), 'Flete', 'Fletes', 100];
    const upd1 = await updateRecordWithAuth({
      token: backend.userToken,
      authorizationKey: auth1.authorizationKey!,
      hoja: target.hoja,
      row: target.row,
      valores: valores1,
    });
    assert.equal(upd1.success, true);

    await reconcileEditedGeneralRecordLocally(target.hoja, target.row, valores1);
    await syncGeneralData(backend.userToken, ['gastos_caja_banco'], {
      forceModules: ['gastos_caja_banco'],
    });

    const after1 = getGeneralMemoryData().records.filter((r) => r.hoja === 'Gastos de Caja y Banco');
    assert.equal(after1.length, 2); // Sin duplicados
    const fleteAfter1 = after1.find((r) => r.row === 5)!;
    assert.equal(fleteAfter1.monto, 100);
    assert.equal(fleteAfter1.fecha, '09/12/2026');

    // Check 5: Reutilizar auth1.authorizationKey en 2da edición debe fallar en backend (un solo uso)
    const reuseAttempt = await updateRecordWithAuth({
      token: backend.userToken,
      authorizationKey: auth1.authorizationKey!,
      hoja: target.hoja,
      row: target.row,
      valores: ['09/12/2026', 'Flete', 'Fletes', 120],
    });
    assert.equal(reuseAttempt.success, false);

    // Check 1 (Segunda edición): Bs 100 -> Bs 120 con nueva autorización obligatoria
    const auth2 = await authorizeRecord({
      token: backend.userToken,
      password: backend.userPassword,
      operacion: 'updateRecord',
      hoja: fleteAfter1.hoja,
      row: fleteAfter1.row,
      valoresOriginales: fleteAfter1.rawValores!,
    });
    assert.equal(auth2.success, true);
    assert.notEqual(auth2.authorizationKey, auth1.authorizationKey);

    const valores2 = ['09/12/2026', 'Flete', 'Fletes', 120];
    const upd2 = await updateRecordWithAuth({
      token: backend.userToken,
      authorizationKey: auth2.authorizationKey!,
      hoja: fleteAfter1.hoja,
      row: fleteAfter1.row,
      valores: valores2,
    });
    assert.equal(upd2.success, true);

    await reconcileEditedGeneralRecordLocally(fleteAfter1.hoja, fleteAfter1.row, valores2);
    await syncGeneralData(backend.userToken, ['gastos_caja_banco'], {
      forceModules: ['gastos_caja_banco'],
    });

    const after2 = getGeneralMemoryData().records.filter((r) => r.hoja === 'Gastos de Caja y Banco');
    assert.equal(after2.length, 2); // Todavía exactamente 2 registros, jamás 3 o 4
    const fleteAfter2 = after2.find((r) => r.row === 5)!;
    assert.equal(fleteAfter2.monto, 120);
    assert.equal(fleteAfter2.fecha, '09/12/2026');

    // Reporte / total refleja Bs 150 + Bs 120 = Bs 270
    const totalCaja = after2.reduce((acc, r) => acc + r.monto, 0);
    assert.equal(roundMoney2(totalCaja), 270);

    // Check 13: Error en updateRecord jamás llama add*
    backend.forceNextUpdateError = 'Error simulado de red/servidor';
    const auth3 = await authorizeRecord({
      token: backend.userToken,
      password: backend.userPassword,
      operacion: 'updateRecord',
      hoja: fleteAfter2.hoja,
      row: fleteAfter2.row,
      valoresOriginales: fleteAfter2.rawValores!,
    });
    const failedUpd = await updateRecordWithAuth({
      token: backend.userToken,
      authorizationKey: auth3.authorizationKey!,
      hoja: fleteAfter2.hoja,
      row: fleteAfter2.row,
      valores: ['09/12/2026', 'Flete', 'Fletes', 999],
    });
    assert.equal(failedUpd.success, false);
    const addCalls = backend.calls.filter((c) => c.action.startsWith('add'));
    assert.equal(addCalls.length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Administrador edita/elimina directo via POST con valoresOriginales; usuario estándar elimina y numerosFila se actualiza tras corrimiento de filas', async () => {
  // Checks 8, 9, 10
  installMockIndexedDB(2, []);
  clearGeneralMemory();
  const backend = new MockAppsScriptBackend();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    backend.handleFetch(String(input), init)) as typeof fetch;

  try {
    await resetGeneralCache();
    await syncGeneralData(backend.adminToken);

    // Check 8: Admin edita directo Retiro de inventario fila real 4 (31/12/2026 Escoba) sin records.authorize
    const escoba = getGeneralMemoryData().records.find(
      (r) => r.hoja === 'Retiro de inventario' && r.producto === 'Escoba'
    )!;
    assert.equal(escoba.row, 4);
    assert.equal(escoba.fecha, '31/12/2026');

    const adminUpd = await updateRecord(
      backend.adminToken,
      escoba.hoja,
      escoba.row,
      ['31/12/2026', 2, 'Escoba', 'Material de Limpieza', 25, 50],
      escoba.rawValores
    );
    assert.equal(adminUpd.success, true);
    const lastUpdCall = backend.calls.findLast((c) => c.action === 'updateRecord')!;
    assert.equal(lastUpdCall.method, 'POST');
    assert.equal(lastUpdCall.payload.authorizationKey, undefined);
    assert.deepEqual(lastUpdCall.payload.valoresOriginales, ['31/12/2026', 1, 'Escoba', 'Material de Limpieza', 25, 25]);
    assert.equal(backend.calls.filter((c) => c.action === 'records.authorize').length, 0);

    // Check 9: Eliminar primera fila de Vencidos (fila 2) desplaza la fila 3 -> fila 2 en Sheets
    const yogurt = getGeneralMemoryData().records.find(
      (r) => r.hoja === 'Vencidos' && r.row === 2
    )!;
    assert.equal(yogurt.monto, 0); // Valid 0-loss row exists!

    const delAuth = await authorizeRecord({
      token: backend.userToken,
      password: backend.userPassword,
      operacion: 'deleteRecord',
      hoja: yogurt.hoja,
      row: yogurt.row,
      valoresOriginales: yogurt.rawValores!,
    });
    assert.equal(delAuth.success, true);

    const delRes = await deleteRecordWithAuth({
      token: backend.userToken,
      authorizationKey: delAuth.authorizationKey!,
      hoja: yogurt.hoja,
      row: yogurt.row,
    });
    assert.equal(delRes.success, true);

    await reconcileDeletedGeneralRecordLocally(yogurt.hoja, yogurt.row);
    await syncGeneralData(backend.userToken, ['vencidos'], { forceModules: ['vencidos'] });

    const vencidosAfter = getGeneralMemoryData().records.filter((r) => r.hoja === 'Vencidos');
    assert.equal(vencidosAfter.length, 1);
    assert.equal(vencidosAfter[0].producto, 'Leche');
    assert.equal(vencidosAfter[0].row, 2); // Actualizado de 3 -> 2 tras resincronización!

    // Check 8b: Admin elimina Leche directamente usando fila actualizada 2 y valoresOriginales
    const adminDel = await deleteRecord(
      backend.adminToken,
      vencidosAfter[0].hoja,
      vencidosAfter[0].row,
      vencidosAfter[0].rawValores
    );
    assert.equal(adminDel.success, true);
    const lastDelCall = backend.calls.findLast((c) => c.action === 'deleteRecord')!;
    assert.equal(lastDelCall.method, 'POST');
    assert.deepEqual(lastDelCall.payload.valoresOriginales, ['15/12/2026', 2, 'Leche', 8, 2, 12]);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Helper unitario de caché: updateSnapshotRowInRecords y removeSnapshotRowInRecords nunca duplican', async () => {
  installMockIndexedDB(2, []);
  const records = {
    bonificaciones: {
      module: 'bonificaciones' as const,
      version: 1,
      snapshot: {
        encabezados: ['FECHA', 'DETALLE', 'MONTO'],
        filas: [
          ['01/12/2026', 'Bono 1', 100],
          ['02/12/2026', 'Bono 2', 200],
        ],
        numerosFila: [2, 5],
      },
      updatedAt: '2026-12-10T00:00:00Z',
    },
  };

  assert.deepEqual(buildKnownGeneralVersions(records), { bonificaciones: 1 });
  const updated = updateSnapshotRowInRecords(records, 'Bonificaciones', 5, ['02/12/2026', 'Bono 2 Editado', 250]);
  const itemsAfterUpdate = generalSnapshotsToRegistroItems(updated);
  assert.equal(itemsAfterUpdate.length, 2);
  assert.equal(itemsAfterUpdate[1].row, 5);
  assert.equal(itemsAfterUpdate[1].monto, 250);

  const removed = removeSnapshotRowInRecords(updated, 'Bonificaciones', 2);
  const itemsAfterRemove = generalSnapshotsToRegistroItems(removed);
  assert.equal(itemsAfterRemove.length, 1);
  assert.equal(itemsAfterRemove[0].row, 5);

  await writeGeneralModulesToIDB(removed, '2026-12-10T01:00:00Z');
  const readBack = await readAllGeneralModulesFromIDB();
  assert.ok(readBack.records.bonificaciones);
  assert.deepEqual(readBack.records.bonificaciones.snapshot.numerosFila, [5]);
});
