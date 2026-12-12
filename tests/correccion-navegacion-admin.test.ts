import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BACK_PRIORITY,
  resolveTopBackHandler,
  type BackLayerEntry,
} from '../src/hooks/useBackNavigation';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_FIN_TONE,
  ADMIN_STICKY_TH_CLASS,
  AdminActionTileGrid,
} from '../src/components/admin/AdminUiPrimitives';
import { CuentasPorPagarModule } from '../src/components/admin/CuentasPorPagarModule';
import { SueldosModule } from '../src/components/admin/SueldosModule';
import { VentasUtilidadesModule } from '../src/components/admin/VentasUtilidadesModule';
import { CierreMensualModule, HistorialPostCierreModule } from '../src/components/admin/CierreMensualModule';
import type { Acreedor, AdminMemoryData, Deuda } from '../src/types';

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeDeuda(overrides: Partial<Deuda> & { ID: string; AcreedorID: string }): Deuda {
  return {
    Modalidad: 'NORMAL',
    FechaInicial: '2026-01-10',
    Detalle: 'Préstamo comercial',
    Moneda: 'BS',
    CapitalInicial: 2500,
    TasaAnual: 0,
    CuotaMensual: 0,
    IntervaloDias: 0,
    Estado: 'ACTIVA',
    Observacion: '',
    CreadoEn: '',
    ActualizadoEn: '',
    TipoCambioInicial: 1,
    CapitalInicialBs: 2500,
    MetodoRecepcion: 'Efectivo',
    NumeroRecibo: '',
    ...overrides,
  };
}

function makeFixture(): AdminMemoryData {
  const acreedores: Acreedor[] = [
    {
      ID: 'ACR-1',
      Nombre: 'JACOB KLASSEN',
      Telefono: '70011223',
      Observacion: '',
      Activo: true,
      CreadoEn: '',
      ActualizadoEn: '',
    },
    {
      ID: 'ACR-2',
      Nombre: 'MARÍA LÓPEZ',
      Telefono: '71122334',
      Observacion: '',
      Activo: false,
      CreadoEn: '',
      ActualizadoEn: '',
    },
  ];
  const deudas: Deuda[] = [
    makeDeuda({
      ID: 'DEU-1',
      AcreedorID: 'ACR-1',
      Modalidad: 'NORMAL',
      Detalle: 'Mercadería 1',
      CapitalInicial: 3000,
      CapitalInicialBs: 3000,
    }),
    makeDeuda({
      ID: 'DEU-2',
      AcreedorID: 'ACR-1',
      Modalidad: 'NORMAL',
      Detalle: 'Mercadería 2',
      Moneda: 'USD',
      CapitalInicial: 1000,
      TipoCambioInicial: 12,
      CapitalInicialBs: 12000,
    }),
  ];

  return {
    acreedores,
    deudas,
    planes_pago: [],
    pagos_deudas: [],
    trabajadores: [],
    planillas: [],
    planillas_detalle: [],
    ventas_mensuales: [],
    versiones: {},
    snapshots: {},
    lastSyncedAt: '2026-05-01T00:00:00Z',
  };
}

describe('1 & 2. Jerarquía fija de 4 niveles, espaciado uniforme y tablas border-separate', () => {
  it('AdminView separa barra superior (nivel 1), franja de encabezado de pantalla (nivel 2) y contenedor scroll con pt-0 + pt-[14px]', () => {
    const src = readSource('src/components/AdminView.tsx');
    assert.match(src, /id="admin-desktop-topbar"/);
    assert.match(src, /id="admin-mobile-topbar"/);
    assert.match(src, /ref=\{setDesktopSlotEl\}/);
    assert.match(src, /ref=\{setMobileSlotEl\}/);
    assert.match(src, /id="admin-content-scroll"\s+className="flex-1 min-h-0 min-w-0 overflow-y-auto admin-scroll px-4 xl:px-5 pt-0"/);
    assert.match(src, /id="admin-content-scroll-mobile"\s+className="flex-1 min-h-0 min-w-0 overflow-y-auto admin-scroll px-3\.5 sm:px-5 pt-0"/);
    assert.match(src, /pt-\[14px\] pb-8 space-y-3/);
  });

  it('Todas las tablas administrativas y de reportes usan border-separate border-spacing-0 y ADMIN_STICKY_TH_CLASS en top-0', () => {
    assert.match(ADMIN_STICKY_TH_CLASS, /\bsticky top-0 z-20 bg-slate-100 border-b border-slate-300\b/);
    const files = [
      'src/components/admin/CuentasPorPagarModule.tsx',
      'src/components/admin/SueldosModule.tsx',
      'src/components/admin/VentasUtilidadesModule.tsx',
      'src/components/admin/ReportesAdminModule.tsx',
      'src/components/admin/CierreMensualModule.tsx',
      'src/components/ReportsView.tsx',
    ];
    for (const file of files) {
      const src = readSource(file);
      assert.doesNotMatch(src, /border-collapse/, `${file} no debe usar border-collapse en tablas sticky`);
      assert.match(src, /border-separate border-spacing-0/, `${file} debe usar border-separate border-spacing-0`);
    }
  });
});

describe('3, 4, 5 & 6. Botones compactos ~36px, listas compactas, detalle unificado y botón rojo X', () => {
  it('AdminActionTileGrid usa fila horizontal compacta fit-content h-9 con contorno verde (#15803D) y rojo (#B91C1C)', () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminActionTileGrid, {
        items: [
          {
            id: 'nc',
            label: 'Nuevo cliente',
            tone: 'emerald-outline',
            icon: React.createElement('span', null, '+'),
            onClick: () => {},
          },
          {
            id: 'nd',
            label: 'Nueva deuda',
            tone: 'crimson-outline',
            icon: React.createElement('span', null, '+'),
            onClick: () => {},
          },
          {
            id: 'rp',
            label: 'Registrar pago',
            primary: true,
            icon: React.createElement('span', null, '$'),
            onClick: () => {},
          },
        ],
      })
    );

    assert.match(html, /w-auto h-9 px-3/);
    assert.match(html, /border-\[#BBD8C6\].*text-\[#15803D\]/);
    assert.match(html, /border-\[#E5BFC2\].*text-\[#B91C1C\]/);
    assert.match(html, /border-\[#D20201\] bg-\[#D20201\]/);
  });

  it('AdminView reemplaza el candado superior por botón blanco cuadrado con icono X rojo (#DC2626)', () => {
    const src = readSource('src/components/AdminView.tsx');
    assert.match(src, /title="Salir de Administración"/);
    assert.match(src, /aria-label="Salir de Administración"/);
    assert.match(src, /<X className="h-4 w-4 text-\[#DC2626\]"/);
    assert.doesNotMatch(src, /<Lock className="h-3\.5 w-3\.5" \/>/);
  });

  it('Listado de Clientes y detalle multi-deuda de Préstamos Normales usan filas compactas y tarjeta única', () => {
    const data = makeFixture();
    const clientsHtml = renderToStaticMarkup(
      React.createElement(CuentasPorPagarModule, {
        token: 'tok',
        adminKey: 'key',
        adminData: data,
        syncing: false,
        syncError: null,
        initialSection: 'acreedores',
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );
    assert.match(clientsHtml, /JACOB KLASSEN/);
    assert.match(clientsHtml, /2 deudas activas/);
    assert.match(clientsHtml, /py-2 flex items-center justify-between gap-2/);

    const detailHtml = renderToStaticMarkup(
      React.createElement(CuentasPorPagarModule, {
        token: 'tok',
        adminKey: 'key',
        adminData: data,
        syncing: false,
        syncError: null,
        initialSection: 'planes',
        initialAcreedorId: 'ACR-1',
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );
    assert.match(detailHtml, /data-loan-summary-card="normal-client"/);
    assert.match(detailHtml, /DEUDAS \(2\)/);
    assert.match(detailHtml, /Mercadería 1/);
    assert.match(detailHtml, /Mercadería 2/);
  });
});

describe('7, 8, 9 & 10. Navegación Back centralizada, prioridad LIFO, modal de salida y reset sidebar', () => {
  it('resolveTopBackHandler respeta orden POPOVER > MODAL > SUBDETAIL > DETAIL > SUBMODULE > ADMIN_MOBILE_SECTION > TAB_ADMIN > TAB_REPORTES', () => {
    const entries: BackLayerEntry[] = [
      { id: 1, priority: BACK_PRIORITY.TAB_REPORTES, order: 1, handler: () => 'tab_reportes' as unknown as void },
      { id: 2, priority: BACK_PRIORITY.TAB_ADMIN, order: 2, handler: () => 'tab_admin' as unknown as void },
      { id: 3, priority: BACK_PRIORITY.ADMIN_MOBILE_SECTION, order: 3, handler: () => 'mobile_sec' as unknown as void },
      { id: 4, priority: BACK_PRIORITY.SUBMODULE, order: 4, handler: () => 'submodule' as unknown as void },
      { id: 5, priority: BACK_PRIORITY.DETAIL, order: 5, handler: () => 'detail' as unknown as void },
      { id: 6, priority: BACK_PRIORITY.SUBDETAIL, order: 6, handler: () => 'subdetail' as unknown as void },
      { id: 7, priority: BACK_PRIORITY.MODAL, order: 7, handler: () => 'modal_1' as unknown as void },
      { id: 8, priority: BACK_PRIORITY.MODAL, order: 8, handler: () => 'modal_2' as unknown as void },
      { id: 9, priority: BACK_PRIORITY.POPOVER, order: 9, handler: () => 'popover' as unknown as void },
    ];

    assert.equal(resolveTopBackHandler(entries)?.id, 9);
    assert.equal(resolveTopBackHandler(entries.slice(0, 8))?.id, 8); // LIFO en mismo nivel MODAL
    assert.equal(resolveTopBackHandler(entries.slice(0, 6))?.id, 6); // SUBDETAIL
    assert.equal(resolveTopBackHandler(entries.slice(0, 5))?.id, 5); // DETAIL
    assert.equal(resolveTopBackHandler(entries.slice(0, 4))?.id, 4); // SUBMODULE
    assert.equal(resolveTopBackHandler(entries.slice(0, 3))?.id, 3); // ADMIN_MOBILE_SECTION
    assert.equal(resolveTopBackHandler(entries.slice(0, 2))?.id, 2); // TAB_ADMIN
    assert.equal(resolveTopBackHandler(entries.slice(0, 1))?.id, 1); // TAB_REPORTES
    assert.equal(resolveTopBackHandler([]), null); // ROOT_EXIT -> abre modal salida
  });

  it('BackNavigationProvider configura History sentinel y modal Salir de Tienda Ibnias sin activar al cerrar sesión', () => {
    const backSrc = readSource('src/hooks/useBackNavigation.tsx');
    assert.match(backSrc, /__ibniasGuard/);
    assert.match(backSrc, /Salir de Tienda Ibnias/);
    assert.match(backSrc, /¿Estás seguro de que quieres salir de la aplicación\?/);
    assert.match(backSrc, /data-exit-confirm-modal="true"/);

    const appSrc = readSource('src/App.tsx');
    assert.match(appSrc, /<BackNavigationProvider enabled=\{Boolean\(token && role\)\}>/);
    assert.match(appSrc, /BACK_PRIORITY\.TAB_ADMIN/);
    assert.match(appSrc, /lockAdminSession\(\{ wipeMemory: true \}\)/);
    assert.match(appSrc, /BACK_PRIORITY\.TAB_REPORTES/);
  });

  it('AdminView incrementa moduleResetSignal con 1 clic en sidebar y no dispara sincronización adicional', () => {
    const src = readSource('src/components/AdminView.tsx');
    const handlerMatch = src.match(/const handleSelectSection = \(id: AdminSectionId\) => \{[\s\S]*?\};/);
    assert.ok(handlerMatch, 'handleSelectSection debe existir en AdminView');
    const body = handlerMatch[0];
    assert.match(body, /setDesktopSection\(id\)/);
    assert.match(body, /setModuleResetSignal\(\(n\) => n \+ 1\)/);
    assert.match(body, /scrollAdminToTop\(\)/);
    assert.doesNotMatch(body, /onSyncAdmin|onSyncGeneral|onSyncModules/);
  });
});

describe('11–16. Paleta semántica, valores iniciales de Registrar pago / Nueva deuda y sin botones duplicados', () => {
  it('ADMIN_FIN_TONE y ADMIN_BTN_PRIMARY usan rojo institucional #D20201, #15803D, #1E40AF, #64748B y #B45309', () => {
    assert.equal(ADMIN_FIN_TONE.pendingText, 'text-[#D20201]');
    assert.equal(ADMIN_FIN_TONE.salesText, 'text-[#15803D]');
    assert.equal(ADMIN_FIN_TONE.infoText, 'text-[#1E40AF]');
    assert.equal(ADMIN_FIN_TONE.zeroText, 'text-[#64748B]');
    assert.equal(ADMIN_FIN_TONE.warningText, 'text-[#B45309]');
    assert.match(ADMIN_BTN_PRIMARY, /bg-\[#D20201\]/);
  });

  it('Registrar pago y Nueva deuda inician vacíos desde la vista general y deshabilitan guardado hasta completar', () => {
    const src = readSource('src/components/admin/CuentasPorPagarModule.tsx');
    // openNewDeuda inicia AcreedorID en preselectedAcreedorId || ''
    assert.match(
      src,
      /const openNewDeuda = \(preselectedAcreedorId\?: string\) => \{\s*setDeudaForm\(\{\s*AcreedorID: preselectedAcreedorId \|\| '',/
    );
    // openPaymentModal inicia AcreedorID vacío cuando no hay préstamo/acreedor preseleccionado
    assert.match(
      src,
      /const chosenAcreedorId = hasExplicitClientOrLoan\s*\?\s*options\?\.acreedorId \|\| options\?\.deuda\?\.AcreedorID \|\| ''\s*:\s*'';/
    );
    assert.match(src, /setPagoForm\(\{\s*AcreedorID: chosenAcreedorId,/);
    assert.match(src, /placeholder="Seleccionar cliente\.\.\."/);
    assert.match(src, /disabled=\{\s*deudaSaving \|\|\s*!deudaForm\.AcreedorID/);
    assert.match(src, /disabled=\{\s*pagoSaving \|\|\s*!pagoForm\.AcreedorID/);
    // Eliminado 'Todos' del selector de deuda en Registrar pago
    const payModalStart = src.indexOf('MODAL: REGISTRAR PAGO');
    const payModalTail = src.slice(payModalStart);
    assert.doesNotMatch(payModalTail.slice(0, 6000), /label:\s*'Todos'/);
  });

  it('VentasUtilidadesModule, SueldosModule y CierreMensual/Historial no muestran botones duplicados', () => {
    const data = makeFixture();
    const ventasHtml = renderToStaticMarkup(
      React.createElement(VentasUtilidadesModule, {
        token: 'tok',
        adminKey: 'key',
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
    assert.doesNotMatch(ventasHtml, /Registrar ahora/);

    const sueldosHtml = renderToStaticMarkup(
      React.createElement(SueldosModule, {
        token: 'tok',
        adminKey: 'key',
        adminData: data,
        syncing: false,
        syncError: null,
        initialSection: 'planilla',
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );
    // Planilla inexistente -> solo 1 botón "Generar planilla"
    const genMatches = sueldosHtml.match(/Generar planilla/g) || [];
    assert.equal(genMatches.length, 1, 'Solo debe renderizarse 1 botón Generar planilla cuando no existe planilla');
    const sueldosSrc = readSource('src/components/admin/SueldosModule.tsx');
    const emptyCardStart = sueldosSrc.indexOf('Sin planilla generada');
    const emptyCardEnd = sueldosSrc.indexOf('Resumen compacto integrado en la cabecera');
    const emptyPlanillaBlock = sueldosSrc.slice(emptyCardStart, emptyCardEnd);
    const emptyBtnMatches = emptyPlanillaBlock.match(/onClick=\{handleGeneratePayroll\}/g) || [];
    assert.equal(emptyBtnMatches.length, 1, 'Solo debe existir un botón Generar planilla en Planillas mensuales');

    const cierreHtml = renderToStaticMarkup(
      React.createElement(CierreMensualModule, {
        cierres: [],
        onRefresh: async () => {},
        onSetMonthEstado: async () => ({ success: true }),
      })
    );
    const cierreRefreshMatches = cierreHtml.match(/title="Actualizar cierres"/g) || [];
    assert.equal(cierreRefreshMatches.length, 1, 'CierreMensual solo debe tener Actualizar en el encabezado');

    const histHtml = renderToStaticMarkup(
      React.createElement(HistorialPostCierreModule, {
        items: [],
        onRefresh: async () => {},
        onMarkContabilizado: async () => {},
      })
    );
    const histRefreshMatches = histHtml.match(/title="Actualizar ajustes al cierre"/g) || [];
    assert.equal(histRefreshMatches.length, 1, 'HistorialPostCierre solo debe tener Actualizar en el encabezado');
  });
});

describe('17. Endurecimiento contra autocompletado en campos de contraseña', () => {
  it('Todos los formularios administrativos y de verificación usan useAntiAutofillPassword sin romper interacción', () => {
    const hookSrc = readSource('src/hooks/useAntiAutofillPassword.ts');
    assert.match(hookSrc, /autoComplete:\s*'new-password'/);
    assert.match(hookSrc, /'data-lpignore':\s*'true'/);
    assert.match(hookSrc, /'data-1p-ignore':\s*'true'/);
    assert.match(hookSrc, /'data-bwignore':\s*'true'/);

    const passwordFiles = [
      'src/components/AdminView.tsx',
      'src/components/admin/ClosedMonthAuthModal.tsx',
      'src/components/IdentityConfirmModal.tsx',
      'src/components/AdminElevationModal.tsx',
    ];
    for (const file of passwordFiles) {
      const src = readSource(file);
      assert.match(src, /useAntiAutofillPassword/, `${file} debe aplicar useAntiAutofillPassword`);
    }
  });
});
