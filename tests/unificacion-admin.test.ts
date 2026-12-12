import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ADMIN_MENU_ITEMS } from '../src/components/AdminView';
import { AdminShareMenuButton } from '../src/components/admin/AdminShareMenuButton';
import { ADMIN_STICKY_TH_CLASS } from '../src/components/admin/AdminUiPrimitives';
import { AdminStickyScreenHeader } from '../src/components/admin/MobileSubScreenHeader';
import {
  PrintableSheetBody,
  type PrintableDocument,
} from '../src/components/admin/PrintDocumentModal';
import { CuentasPorPagarModule } from '../src/components/admin/CuentasPorPagarModule';
import type { Acreedor, AdminMemoryData, Deuda, PagoDeuda, PlanPagoCuota } from '../src/types';

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeDeuda(overrides: Partial<Deuda> & { ID: string; AcreedorID: string }): Deuda {
  return {
    Modalidad: 'NORMAL',
    FechaInicial: '2026-01-10',
    Detalle: 'Préstamo comercial',
    Moneda: 'USD',
    CapitalInicial: 10000,
    TasaAnual: 12,
    CuotaMensual: 500,
    IntervaloDias: 30,
    Estado: 'ACTIVA',
    Observacion: '',
    CreadoEn: '',
    ActualizadoEn: '',
    TipoCambioInicial: 12.05,
    CapitalInicialBs: 120500,
    MetodoRecepcion: 'Banco',
    NumeroRecibo: '',
    ...overrides,
  };
}

function makeAdminDataFixture(): AdminMemoryData {
  const acreedores: Acreedor[] = [
    {
      ID: 'ACR-PLAN',
      Nombre: 'BANCO MERCANTIL',
      Telefono: '70011223',
      Observacion: '',
      Activo: true,
      CreadoEn: '',
      ActualizadoEn: '',
    },
    {
      ID: 'ACR-NORM',
      Nombre: 'JUAN PEREZ',
      Telefono: '71122334',
      Observacion: '',
      Activo: true,
      CreadoEn: '',
      ActualizadoEn: '',
    },
  ];

  const deudas: Deuda[] = [
    makeDeuda({
      ID: 'DEU-PLAN-1',
      AcreedorID: 'ACR-PLAN',
      Modalidad: 'PLAN',
      Detalle: 'Crédito hipotecario',
      Moneda: 'USD',
      CapitalInicial: 10000,
      TasaAnual: 12,
      CuotaMensual: 1000,
    }),
    makeDeuda({
      ID: 'DEU-NORM-1',
      AcreedorID: 'ACR-NORM',
      Modalidad: 'NORMAL',
      Detalle: 'Mercadería febrero',
      Moneda: 'BS',
      CapitalInicial: 3500,
      TasaAnual: 0,
      CuotaMensual: 0,
      TipoCambioInicial: 1,
      CapitalInicialBs: 3500,
    }),
  ];

  const planes_pago: PlanPagoCuota[] = [
    {
      ID: 'CUO-1',
      DeudaID: 'DEU-PLAN-1',
      NumeroCuota: 1,
      FechaProgramada: '2026-02-10',
      DiasAcumulados: 31,
      DiasPeriodo: 31,
      SaldoAnterior: 10000,
      PagoPrevisto: 1000,
      InteresPrevisto: 100,
      CapitalPrevisto: 900,
      SaldoPrevisto: 9100,
      Estado: 'PENDIENTE',
      PagoID: '',
      ActualizadoEn: '',
    },
  ];

  const pagos_deudas: PagoDeuda[] = [];

  return {
    acreedores,
    deudas,
    planes_pago,
    pagos_deudas,
    trabajadores: [],
    planillas: [],
    planillas_detalle: [],
    ventas_mensuales: [],
    versiones: {},
    snapshots: {},
    lastSyncedAt: '2026-03-01T00:00:00.000Z',
  };
}

describe('1. Encabezados fijos opacos en pantallas y tablas', () => {
  it('ADMIN_STICKY_TH_CLASS usa fondo opaco, z-20, top-0 dentro del scroll separado y sombra inferior', () => {
    assert.match(ADMIN_STICKY_TH_CLASS, /\bsticky\b/);
    assert.match(ADMIN_STICKY_TH_CLASS, /\btop-0\b/);
    assert.match(ADMIN_STICKY_TH_CLASS, /\bz-20\b/);
    assert.match(ADMIN_STICKY_TH_CLASS, /\bbg-slate-100\b/);
    assert.match(ADMIN_STICKY_TH_CLASS, /border-b border-slate-300/);
    assert.doesNotMatch(ADMIN_STICKY_TH_CLASS, /bg-slate-100\/|backdrop-blur|top-\[112px\]/);
  });

  it('AdminStickyScreenHeader renderiza encabezado fijo opaco h-14 z-30', () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminStickyScreenHeader, {
        title: 'Registro general',
        subtitle: '12 movimientos',
        onBack: () => {},
      })
    );
    assert.match(html, /data-admin-sticky-header="true"/);
    assert.match(html, /\bsticky\b/);
    assert.match(html, /\btop-0\b/);
    assert.match(html, /\bz-30\b/);
    assert.match(html, /\bh-14\b/);
    assert.match(html, /bg-\[#f3f5f8\]/);
    assert.match(html, /Registro general/);
  });

  it('Navbar móvil usa fondo opaco z-40 y AdminView separa franjas fijas de nivel 1 y 2 fuera del scroll', () => {
    const navbarSrc = readSource('src/components/Navbar.tsx');
    assert.match(navbarSrc, /sticky top-0 z-40 md:hidden shrink-0 bg-white text-slate-900/);
    const adminViewSrc = readSource('src/components/AdminView.tsx');
    assert.match(adminViewSrc, /id="admin-desktop-topbar"/);
    assert.match(adminViewSrc, /id="admin-mobile-topbar"/);
    assert.match(adminViewSrc, /id="admin-content-scroll"/);
    assert.match(adminViewSrc, /id="admin-content-scroll-mobile"/);
    assert.match(adminViewSrc, /bg-\[#f3f5f8\]/);
  });

  it('Los módulos administrativos usan overflow-x-clip en contenedores de tabla y encabezado fijo', () => {
    const files = [
      'src/components/admin/CuentasPorPagarModule.tsx',
      'src/components/admin/SueldosModule.tsx',
      'src/components/admin/VentasUtilidadesModule.tsx',
      'src/components/admin/ReportesAdminModule.tsx',
      'src/components/admin/CierreMensualModule.tsx',
    ];
    for (const file of files) {
      const src = readSource(file);
      assert.match(
        src,
        /AdminStickyScreenHeader|MobileSubScreenHeader/,
        `${file} debe usar AdminStickyScreenHeader / MobileSubScreenHeader`
      );
      assert.match(src, /overflow-x-clip/, `${file} debe evitar overflow-hidden sobre tablas sticky`);
    }
  });
});

describe('2. Botón unificado Compartir (Imprimir, Guardar PDF, Guardar PNG, Exportar Excel, WhatsApp)', () => {
  it('AdminShareMenuButton renderiza botón blanco con icono institucional rojo Share2 y sin texto visible', () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminShareMenuButton, {
        onPrint: () => {},
        onSavePdf: () => {},
        onExportExcel: () => {},
      })
    );
    assert.match(html, /data-admin-share-button="true"/);
    assert.match(html, /bg-white/);
    assert.match(html, /border-slate-200/);
    assert.match(html, /text-\[#D20201\]/);
    assert.doesNotMatch(html, />Compartir</);
    assert.doesNotMatch(html, />Imprimir</);
    assert.doesNotMatch(html, />Excel</);
  });

  it('AdminShareMenuButton no renderiza nada si no recibe acciones', () => {
    const html = renderToStaticMarkup(React.createElement(AdminShareMenuButton, {}));
    assert.equal(html, '');
  });

  it('AdminShareMenuButton define Imprimir (azul), Guardar PDF (#D20201), Guardar imagen PNG (morado), Exportar Excel (verde) y WhatsApp en portal', () => {
    const src = readSource('src/components/admin/AdminShareMenuButton.tsx');
    assert.match(src, /createPortal\(menuContent, document\.body\)/);
    assert.match(src, /<Printer className="h-4 w-4 text-blue-600 shrink-0" \/>/);
    assert.match(src, /<span>Imprimir<\/span>/);
    assert.match(src, /<FileText className="h-4 w-4 text-\[#D20201\] shrink-0" \/>/);
    assert.match(src, /<span className="truncate">Guardar PDF<\/span>/);
    assert.match(src, /<ImageIcon className="h-4 w-4 text-violet-600 shrink-0" \/>/);
    assert.match(src, /<span className="truncate">Guardar imagen PNG<\/span>/);
    assert.match(src, /<FileSpreadsheet className="h-4 w-4 text-emerald-600 shrink-0" \/>/);
    assert.match(src, /<span>Exportar Excel<\/span>/);
    assert.match(src, /<span className="truncate">Compartir por WhatsApp<\/span>/);
    assert.match(src, /<span>Imagen PNG<\/span>/);
    assert.match(src, /<span>Documento PDF<\/span>/);
  });

  it('PrintDocumentModal, ReportsView y todos los módulos administrativos con exportación usan AdminShareMenuButton', () => {
    const files = [
      'src/components/admin/PrintDocumentModal.tsx',
      'src/components/ReportsView.tsx',
      'src/components/admin/CuentasPorPagarModule.tsx',
      'src/components/admin/SueldosModule.tsx',
      'src/components/admin/VentasUtilidadesModule.tsx',
      'src/components/admin/ReportesAdminModule.tsx',
    ];
    for (const file of files) {
      const src = readSource(file);
      assert.match(src, /<AdminShareMenuButton/, `${file} debe integrar AdminShareMenuButton`);
    }
    const modalSrc = readSource('src/components/admin/PrintDocumentModal.tsx');
    assert.doesNotMatch(modalSrc, /<span>Imprimir \/ PDF<\/span>/);
    const pwaInstallSrc = readSource('src/components/PWAInstallPrompt.tsx');
    assert.match(pwaInstallSrc, /<Share className="h-3\.5 w-3\.5 text-\[#007AFF\]" \/>/);
  });
});

describe('3, 4 y 6. Unificación de fichas de préstamos, iconos y nombres de clientes', () => {
  it('Ficha de préstamo con plan de pagos muestra cliente en título, Pencil, Share, Extracto azul y Pagos violeta', () => {
    const data = makeAdminDataFixture();
    const html = renderToStaticMarkup(
      React.createElement(CuentasPorPagarModule, {
        token: 'tok',
        adminKey: 'adm-key',
        adminData: data,
        syncing: false,
        syncError: null,
        initialSection: 'planes',
        initialDeudaId: 'DEU-PLAN-1',
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );

    assert.match(html, /data-loan-summary-card="plan"/);
    assert.match(html, /BANCO MERCANTIL/);
    assert.match(html, /Crédito hipotecario · Plan de pago/);
    assert.match(html, /title="Editar préstamo"/);
    assert.match(html, /data-admin-share-button="true"/);
    assert.match(html, /Pagar cuota #1/);
    assert.match(html, /Pago extra/);
    assert.match(html, /Extracto/);
    assert.match(html, /Pagos \(0\)/);
  });

  it('Ficha de préstamos normales por cliente comparte estructura de 4 acciones con Extracto azul, Pagos violeta, Nueva deuda rojo y Pagar azul oscuro', () => {
    const src = readSource('src/components/admin/CuentasPorPagarModule.tsx');
    assert.match(src, /data-loan-summary-card="normal-client"/);
    assert.match(src, /'Cliente activo' : 'Cliente inactivo'\} · Préstamos normales/);
    assert.match(src, /acreedorPagosOpen/);
    assert.match(src, /<FileText className="h-4 w-4 shrink-0 text-\[#1E40AF\]" \/>/);
    assert.match(src, /<History className="h-4 w-4 shrink-0 text-violet-600" \/>/);
    assert.match(src, /<Plus className="h-4 w-4 shrink-0 text-\[#(?:D20201|B91C1C|881337)\]" \/>/);
    assert.match(src, /<Wallet className="h-4 w-4 shrink-0 text-white" \/>/);
    assert.doesNotMatch(src, /Edit3/);
  });

  it('Los listados de Planes de pago y Préstamos normales aplican tipografía uniforme bold al nombre del cliente', () => {
    const data = makeAdminDataFixture();
    const html = renderToStaticMarkup(
      React.createElement(CuentasPorPagarModule, {
        token: 'tok',
        adminKey: 'adm-key',
        adminData: data,
        syncing: false,
        syncError: null,
        initialSection: 'planes',
        onSyncModules: async () => {},
        onAdminAuthInvalid: () => {},
        onPrintDocument: () => {},
        onSuccessToast: () => {},
        onErrorToast: () => {},
      })
    );
    assert.match(html, /BANCO MERCANTIL/);
    assert.match(html, /JUAN PEREZ/);
    assert.match(html, /text-sm font-bold text-slate-900/);
  });
});

describe('5. Ajustes puntuales del recibo de pago de planes (plan-loan)', () => {
  it('Coloca TC debajo de Fecha en cabecera, Equiv. Bs en negro negrita más grande abajo a la izquierda y amplia firmas', () => {
    const doc: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: '00042',
      date: '15/03/2026',
      showSignature: true,
      receipt: {
        moduleSubtitle: 'Préstamo con plan de pagos',
        receiptLayout: 'plan-loan',
        metaLines: [
          { label: 'Cliente', value: 'BANCO MERCANTIL' },
          { label: 'Préstamo', value: 'Crédito hipotecario' },
        ],
        detailRows: [],
        totalLabel: 'TOTAL PAGADO',
        totalValue: '$us 1.000,00',
        exchangeLines: [
          { label: 'TC', value: '12,05' },
          { label: 'Equiv. Bs', value: 'Bs 12.050,00' },
        ],
        planBreakdownColumns: {
          saldoAnterior: '$us 10.000,00',
          interes: '$us 100,00',
          capital: '$us 900,00',
          saldoPendiente: '$us 9.100,00',
        },
      },
    };

    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc }));

    const fechaIdx = html.indexOf('Fecha:');
    const tcIdx = html.indexOf('data-plan-receipt-tc="true"');
    const tableIdx = html.indexOf('<table');
    const equivIdx = html.indexOf('data-plan-receipt-equiv="true"');
    const totalIdx = html.indexOf('TOTAL PAGADO');
    const sigIdx = html.indexOf('data-plan-receipt-signatures="true"');

    assert.ok(
      fechaIdx > -1 && tcIdx > fechaIdx && tcIdx < tableIdx,
      'TC debe aparecer en el encabezado justo debajo de Fecha'
    );
    assert.match(html, /data-plan-receipt-tc="true"[^>]*>TC:\s*<span[^>]*>12,05<\/span>/);

    assert.ok(
      equivIdx > tableIdx && equivIdx < totalIdx,
      'Equiv. Bs debe mantenerse abajo a la izquierda frente a Total Pagado'
    );
    assert.match(
      html,
      /data-plan-receipt-equiv="true"[^>]*class="[^"]*text-\[13px\][^"]*font-bold[^"]*text-\[#000000\]/
    );
    assert.ok(
      !html.slice(equivIdx, totalIdx).includes('TC:'),
      'TC no debe duplicarse en la zona inferior'
    );

    assert.ok(sigIdx > totalIdx, 'Firmas deben aparecer debajo del total');
    assert.match(
      html,
      /data-plan-receipt-signatures="true"[^>]*class="[^"]*mt-\[25mm\][^"]*grid-cols-2/
    );
  });
});

describe('7 y 8. Menú lateral reorganizado en 3 grupos e iconos/colores exactos', () => {
  it('Define exactamente 8 accesos agrupados en GESTIÓN ADMINISTRATIVA, CONTROL CONTABLE y CONFIGURACIÓN (Contraseñas consolidado)', () => {
    assert.equal(ADMIN_MENU_ITEMS.length, 8);

    const gestion = ADMIN_MENU_ITEMS.filter((i) => i.group === 'gestion').map((i) => i.label);
    const control = ADMIN_MENU_ITEMS.filter((i) => i.group === 'control').map((i) => i.label);
    const config = ADMIN_MENU_ITEMS.filter((i) => i.group === 'configuracion').map((i) => i.label);

    assert.deepEqual(gestion, [
      'Cuentas por pagar',
      'Sueldos',
      'Ventas y utilidades',
      'Reportes administrativos',
    ]);
    assert.deepEqual(control, ['Cierre mensual', 'Historial posterior al cierre']);
    assert.deepEqual(config, ['Contraseñas', 'Base de datos']);
  });

  it('Aplica los colores hexadecimales exactos y KeyRound para Contraseñas consolidado', () => {
    const byId = new Map(ADMIN_MENU_ITEMS.map((item) => [item.id, item]));

    assert.equal(byId.get('cuentas_por_pagar')?.iconBadgeClass, 'bg-[#E0F2FE] text-[#087EA4]');
    assert.equal(byId.get('sueldos')?.iconBadgeClass, 'bg-[#D1FAE5] text-[#059669]');
    assert.equal(byId.get('ventas_utilidades')?.iconBadgeClass, 'bg-[#FEF3C7] text-[#B45309]');
    assert.equal(
      byId.get('reportes_administrativos')?.iconBadgeClass,
      'bg-[#F3E8FF] text-[#9333EA]'
    );
    assert.equal(byId.get('cierre_mensual')?.iconBadgeClass, 'bg-[#FFEDD5] text-[#EA580C]');
    assert.equal(
      byId.get('historial_post_cierre')?.iconBadgeClass,
      'bg-[#E0E7FF] text-[#4F46E5]'
    );
    assert.equal(byId.get('passwords')?.iconBadgeClass, 'bg-[#DBEAFE] text-[#2563EB]');
    assert.equal(byId.get('base_datos_sync')?.iconBadgeClass, 'bg-[#CCFBF1] text-[#0D9488]');

    const adminViewSrc = readSource('src/components/AdminView.tsx');
    assert.match(adminViewSrc, /GESTIÓN ADMINISTRATIVA/);
    assert.match(adminViewSrc, /CONTROL CONTABLE/);
    assert.match(adminViewSrc, /CONFIGURACIÓN/);
    assert.match(adminViewSrc, /id:\s*'passwords'/);
    assert.match(adminViewSrc, /label:\s*'Contraseñas'/);
    assert.match(adminViewSrc, /Contraseña de usuario/);
    assert.match(adminViewSrc, /Contraseña de administrador/);
  });
});
