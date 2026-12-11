import {
  BackendOptions,
  GeneralSyncModule,
  RegistroItem,
  RegistroOrigen,
  SyncSnapshot,
  SyncVersionsMap,
} from '../types';
import {
  DEFAULT_OPTIONS,
  GENERAL_SHEET_TO_SYNC_MODULE,
  GENERAL_SYNC_MODULES,
  getModuleExpectedColumnCount,
  parseSheetRow,
} from '../api';

const DB_NAME = 'tienda_ibnias_general_sync_v1';
const DB_VERSION = 2;
const CACHE_SCHEMA_VERSION = 2;
const STORE_MODULES = 'general_modules';
const STORE_META = 'general_meta';

export interface CachedGeneralModuleRecord {
  module: GeneralSyncModule;
  version: number | string | null;
  snapshot: SyncSnapshot;
  updatedAt: string;
}

export const GENERAL_MODULE_TO_SHEET: Record<
  GeneralSyncModule,
  { hoja: string; origen: RegistroOrigen; label: string }
> = {
  retiro_inventario: {
    hoja: 'Retiro de inventario',
    origen: 'Inventario',
    label: 'Retiro de inventario',
  },
  gastos_caja_banco: {
    hoja: 'Gastos de Caja y Banco',
    origen: 'Efectivo y Banco',
    label: 'Efectivo y Banco',
  },
  vencidos: {
    hoja: 'Vencidos',
    origen: 'Vencidos',
    label: 'Vencidos',
  },
  compra_bienes_construccion: {
    hoja: 'Compra bienes y Construccion',
    origen: 'Compra bienes y Construccion',
    label: 'Compra y Construcción',
  },
  bonificaciones: {
    hoja: 'Bonificaciones',
    origen: 'Bonificaciones',
    label: 'Bonificaciones',
  },
};

const ALLOWED_GENERAL_SET = new Set<string>(GENERAL_SYNC_MODULES);

function isIndexedDBAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openGeneralDB(): Promise<IDBDatabase | null> {
  if (!isIndexedDBAvailable()) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = request.result;
        const modStore = !db.objectStoreNames.contains(STORE_MODULES)
          ? db.createObjectStore(STORE_MODULES, { keyPath: 'module' })
          : request.transaction?.objectStore(STORE_MODULES);
        const metaStore = !db.objectStoreNames.contains(STORE_META)
          ? db.createObjectStore(STORE_META, { keyPath: 'key' })
          : request.transaction?.objectStore(STORE_META);

        // Invalidar caché anterior guardada sin numerosFila o con fechas normalizadas antiguas
        if (event.oldVersion < DB_VERSION) {
          modStore?.clear();
          metaStore?.delete('lastSyncedAt');
          metaStore?.put({ key: 'cacheSchemaVersion', value: CACHE_SCHEMA_VERSION });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function isValidGeneralSnapshot(snapshot: unknown): snapshot is SyncSnapshot {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const s = snapshot as Partial<SyncSnapshot>;
  if (!Array.isArray(s.encabezados) || !Array.isArray(s.filas)) return false;
  if (!Array.isArray(s.numerosFila)) return false;
  if (s.numerosFila.length !== s.filas.length) return false;
  return true;
}

function isValidBackendOptions(value: unknown): value is BackendOptions {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<BackendOptions>;
  return (
    Array.isArray(obj.inventario) &&
    Array.isArray(obj.caja) &&
    Array.isArray(obj.compra)
  );
}

export async function readAllGeneralModulesFromIDB(): Promise<{
  records: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>>;
  lastSyncedAt: string | null;
  options: BackendOptions | null;
}> {
  const db = await openGeneralDB();
  if (!db) {
    return { records: {}, lastSyncedAt: null, options: null };
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_MODULES, STORE_META], 'readonly');
      const modStore = tx.objectStore(STORE_MODULES);
      const metaStore = tx.objectStore(STORE_META);

      const records: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>> = {};
      let lastSyncedAt: string | null = null;
      let options: BackendOptions | null = null;
      let schemaVersionValid = true;

      const schemaReq = metaStore.get('cacheSchemaVersion');
      schemaReq.onsuccess = () => {
        if (schemaReq.result?.value !== CACHE_SCHEMA_VERSION) {
          schemaVersionValid = false;
        }
      };

      const allReq = modStore.getAll();
      allReq.onsuccess = () => {
        const list = (allReq.result || []) as CachedGeneralModuleRecord[];
        for (const item of list) {
          if (
            item &&
            ALLOWED_GENERAL_SET.has(item.module) &&
            isValidGeneralSnapshot(item.snapshot)
          ) {
            records[item.module] = item;
          }
        }
      };

      const metaReq = metaStore.get('lastSyncedAt');
      metaReq.onsuccess = () => {
        if (metaReq.result && typeof metaReq.result.value === 'string') {
          lastSyncedAt = metaReq.result.value;
        }
      };

      const optionsReq = metaStore.get('backendOptions');
      optionsReq.onsuccess = () => {
        if (optionsReq.result && isValidBackendOptions(optionsReq.result.value)) {
          options = {
            inventario: optionsReq.result.value.inventario,
            caja: optionsReq.result.value.caja,
            compra:
              optionsReq.result.value.compra.length > 0
                ? optionsReq.result.value.compra
                : DEFAULT_OPTIONS.compra,
          };
        }
      };

      tx.oncomplete = () => {
        db.close();
        if (!schemaVersionValid) {
          resolve({ records: {}, lastSyncedAt: null, options });
          return;
        }
        resolve({ records, lastSyncedAt, options });
      };
      tx.onerror = () => {
        db.close();
        resolve({ records: {}, lastSyncedAt: null, options: null });
      };
    } catch {
      db.close();
      resolve({ records: {}, lastSyncedAt: null, options: null });
    }
  });
}

export async function writeGeneralModulesToIDB(
  records: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>>,
  lastSyncedAt: string
): Promise<boolean> {
  const db = await openGeneralDB();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_MODULES, STORE_META], 'readwrite');
      const modStore = tx.objectStore(STORE_MODULES);
      const metaStore = tx.objectStore(STORE_META);

      for (const mod of GENERAL_SYNC_MODULES) {
        const entry = records[mod];
        if (entry && ALLOWED_GENERAL_SET.has(entry.module)) {
          modStore.put(entry);
        }
      }

      metaStore.put({ key: 'lastSyncedAt', value: lastSyncedAt });
      metaStore.put({ key: 'cacheSchemaVersion', value: CACHE_SCHEMA_VERSION });

      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function writeBackendOptionsToIDB(options: BackendOptions): Promise<boolean> {
  const db = await openGeneralDB();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_META], 'readwrite');
      tx.objectStore(STORE_META).put({ key: 'backendOptions', value: options });
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function clearGeneralCacheIDB(): Promise<void> {
  const db = await openGeneralDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_MODULES, STORE_META], 'readwrite');
      tx.objectStore(STORE_MODULES).clear();
      tx.objectStore(STORE_META).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Extrae las versiones conocidas únicamente para módulos que ya tienen un snapshot local válido con numerosFila.
 */
export function buildKnownGeneralVersions(
  records: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>>
): SyncVersionsMap<GeneralSyncModule> {
  const versions: SyncVersionsMap<GeneralSyncModule> = {};
  for (const mod of GENERAL_SYNC_MODULES) {
    const rec = records[mod];
    if (
      rec &&
      rec.version !== null &&
      rec.version !== undefined &&
      isValidGeneralSnapshot(rec.snapshot)
    ) {
      versions[mod] = rec.version;
    }
  }
  return versions;
}

/**
 * Reemplaza en el snapshot en memoria una fila editada por su número de fila real en Google Sheets,
 * sin duplicarla jamás.
 */
export function updateSnapshotRowInRecords(
  records: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>>,
  hoja: string,
  row: number,
  newValores: (string | number)[]
): Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>> {
  const mod = GENERAL_SHEET_TO_SYNC_MODULE[hoja];
  if (!mod) return records;
  const current = records[mod];
  if (!current || !current.snapshot || !Array.isArray(current.snapshot.filas)) {
    return records;
  }

  const expectedCols = getModuleExpectedColumnCount(hoja);
  const cleanRow = newValores.slice(0, expectedCols);
  const numerosFila = Array.isArray(current.snapshot.numerosFila)
    ? current.snapshot.numerosFila
    : current.snapshot.filas.map((_, idx) => idx + 2);

  const matchIdx = numerosFila.findIndex((n) => Number(n) === row);
  if (matchIdx === -1) return records;

  const nextFilas = current.snapshot.filas.map((existingRow, idx) =>
    idx === matchIdx ? cleanRow : existingRow
  );

  return {
    ...records,
    [mod]: {
      ...current,
      snapshot: {
        ...current.snapshot,
        filas: nextFilas,
        numerosFila: [...numerosFila],
      },
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Elimina localmente de un snapshot la fila borrada (la sincronización forzada posterior
 * ajustará los `numerosFila` reales desplazados tras el deleteRow en Sheets).
 */
export function removeSnapshotRowInRecords(
  records: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>>,
  hoja: string,
  row: number
): Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>> {
  const mod = GENERAL_SHEET_TO_SYNC_MODULE[hoja];
  if (!mod) return records;
  const current = records[mod];
  if (!current || !current.snapshot || !Array.isArray(current.snapshot.filas)) {
    return records;
  }

  const numerosFila = Array.isArray(current.snapshot.numerosFila)
    ? current.snapshot.numerosFila
    : current.snapshot.filas.map((_, idx) => idx + 2);

  const matchIdx = numerosFila.findIndex((n) => Number(n) === row);
  if (matchIdx === -1) return records;

  const nextFilas = current.snapshot.filas.filter((_, idx) => idx !== matchIdx);
  const nextNumerosFila = numerosFila.filter((_, idx) => idx !== matchIdx);

  return {
    ...records,
    [mod]: {
      ...current,
      snapshot: {
        ...current.snapshot,
        filas: nextFilas,
        numerosFila: nextNumerosFila,
      },
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Convierte snapshots generales almacenados en RegistroItem[] usando los números reales
 * de fila `numerosFila` enviados por el backend.
 */
export function generalSnapshotsToRegistroItems(
  records: Partial<Record<GeneralSyncModule, CachedGeneralModuleRecord>>
): RegistroItem[] {
  const items: RegistroItem[] = [];

  for (const mod of GENERAL_SYNC_MODULES) {
    const rec = records[mod];
    if (!rec?.snapshot?.filas) continue;
    const sheetMeta = GENERAL_MODULE_TO_SHEET[mod];
    const hasNumerosFila = Array.isArray(rec.snapshot.numerosFila);

    rec.snapshot.filas.forEach((rawRow, idx) => {
      if (!Array.isArray(rawRow)) return;
      const sheetRow = hasNumerosFila
        ? Number(rec.snapshot.numerosFila![idx])
        : idx + 2;
      if (!Number.isInteger(sheetRow) || sheetRow < 2) return;

      const normalizedValues = rawRow.map((cell) =>
        cell === null || cell === undefined ? '' : typeof cell === 'boolean' ? String(cell) : cell
      ) as (string | number)[];

      const parsed = parseSheetRow(sheetMeta.hoja, sheetMeta.origen, sheetRow, normalizedValues);
      if (parsed) {
        items.push(parsed);
      }
    });
  }

  return items;
}
