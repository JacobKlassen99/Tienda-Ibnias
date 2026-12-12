import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildDocumentFilename } from '../src/utils/documentExport';
import { translateAdminError } from '../src/utils/adminFormat';
import {
  clearPwaUpdateGuard,
  getActivePwaUpdateBlockers,
  hasActivePwaUpdateBlockers,
  setPwaUpdateGuard,
} from '../src/utils/pwaUpdateGuard';
import { AdminShareMenuButton } from '../src/components/admin/AdminShareMenuButton';
import { ConfirmDialog } from '../src/components/admin/ConfirmDialog';
import { ClosedMonthAuthModal } from '../src/components/admin/ClosedMonthAuthModal';
import { IdentityConfirmModal } from '../src/components/IdentityConfirmModal';
import { PWAUpdateBanner } from '../src/components/PWAUpdateBanner';
import { PWAInstallPrompt } from '../src/components/PWAInstallPrompt';
import {
  PrintableSheetBody,
  type PrintableDocument,
} from '../src/components/admin/PrintDocumentModal';

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('1. Exportación unificada, texto negro puro y estructura de recibos', () => {
  it('buildDocumentFilename genera nombres limpios para recibos y reportes', () => {
    const salaryDoc: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: 'SU-000319',
      receipt: {
        moduleSubtitle: 'Sueldos',
        metaLines: [{ label: 'Trabajador', value: 'Arminda Chávez' }],
        detailRows: [],
        totalLabel: 'TOTAL PAGADO',
        totalValue: '2,400.00 Bs',
      },
    };
    assert.equal(buildDocumentFilename(salaryDoc, 'png'), 'Recibo_SU_000319_Arminda_Chavez.png');

    const reportDoc: PrintableDocument = {
      format: 'a4',
      title: 'Reporte de Sueldos',
      subtitle: 'Noviembre 2026',
    };
    assert.equal(buildDocumentFilename(reportDoc, 'pdf'), 'Reporte_de_Sueldos_Noviembre_2026.pdf');
  });

  it('AdminShareMenuButton coloca opciones en orden estricto sin auto-seleccionar WhatsApp', () => {
    const src = readSource('src/components/admin/AdminShareMenuButton.tsx');
    const iPrint = src.indexOf('<span>Imprimir</span>');
    const iPdf = src.indexOf('<span className="truncate">Guardar PDF</span>');
    const iPng = src.indexOf('<span className="truncate">Guardar imagen PNG</span>');
    const iExcel = src.indexOf('<span>Exportar Excel</span>');
    const iDivider = src.indexOf('role="separator"');
    const iWhatsapp = src.indexOf('<span className="truncate">Compartir por WhatsApp</span>');
    const iWaPng = src.indexOf('<span>Imagen PNG</span>');
    const iWaPdf = src.indexOf('<span>Documento PDF</span>');

    assert.ok(iPrint > 0 && iPdf > iPrint && iPng > iPdf && iExcel > iPng);
    assert.ok(iDivider > iExcel && iWhatsapp > iDivider);
    assert.ok(iWaPng > iWhatsapp && iWaPdf > iWaPng);
    assert.match(src, /const \[whatsAppExpanded, setWhatsAppExpanded\] = useState\(false\)/);
  });

  it('PrintableSheetBody usa texto negro puro #000000 en cuerpos de recibos y reportes, sin gris en datos contables', () => {
    const planDoc: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: '00099',
      date: '15/03/2026',
      showSignature: true,
      receipt: {
        moduleSubtitle: 'Cuentas por pagar',
        receiptLayout: 'plan-loan',
        metaLines: [
          { label: 'Cliente', value: 'BANCO MERCANTIL' },
          { label: 'Cuota', value: 'Nº 3' },
          { label: 'Método de pago', value: 'Banco' },
        ],
        detailRows: [],
        totalLabel: 'TOTAL PAGADO',
        totalValue: '1,000.00 USD',
        exchangeLines: [
          { label: 'TC', value: '12.05' },
          { label: 'Equiv. Bs', value: '12,050.00 Bs' },
        ],
        planBreakdownColumns: {
          fecha: '15/03/2026',
          concepto: 'Préstamo de dinero',
          detalle: 'Marzo — Pago regular',
          saldoAnterior: '10,000.00 USD',
          interes: '100.00 USD',
          capital: '900.00 USD',
          saldoPendiente: '9,100.00 USD',
        },
      },
    };

    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc: planDoc }));
    assert.match(html, /class="bg-white text-\[#000000\] print-receipt-sheet/);
    assert.doesNotMatch(html, /text-slate-(500|600|700)/);

    const metaIdx = html.indexOf('data-plan-receipt-meta="true"');
    const tableIdx = html.indexOf('data-plan-receipt-table="true"');
    const clienteIdx = html.indexOf('Cliente:');
    const cuotaIdx = html.indexOf('Cuota:');
    assert.ok(metaIdx > 0 && tableIdx > metaIdx);
    assert.ok(clienteIdx > metaIdx && cuotaIdx > clienteIdx && cuotaIdx < tableIdx);
    assert.match(html, /Nº 3/);
    assert.match(html, /Préstamo de dinero/);
    assert.match(html, /Marzo — Pago regular/);
  });

  it('PrintDocumentModal y módulos exportables preservan #D20201 y no alteran el icono Share azul de PWAInstallPrompt', () => {
    const shareHtml = renderToStaticMarkup(
      React.createElement(AdminShareMenuButton, {
        document: { format: 'a4', title: 'Prueba' },
        onPrint: () => {},
      })
    );
    assert.match(shareHtml, /text-\[#D20201\]/);

    const installSrc = readSource('src/components/PWAInstallPrompt.tsx');
    assert.match(installSrc, /<Share className="h-3\.5 w-3\.5 text-\[#007AFF\]" \/>/);
    assert.ok(typeof PWAInstallPrompt === 'function');
  });
});

describe('2. Modales de advertencia, confirmación de identidad y mes cerrado + lenguaje no técnico', () => {
  it('ConfirmDialog usa diseño unificado con círculo centrado, botón X y botón primario #D20201', () => {
    const html = renderToStaticMarkup(
      React.createElement(ConfirmDialog, {
        isOpen: true,
        title: '¿Eliminar registro?',
        message: 'Esta acción no se puede deshacer.',
        confirmLabel: 'Eliminar',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    assert.match(html, /rounded-full border flex items-center justify-center mx-auto/);
    assert.match(html, /aria-label="Cerrar"/);
    assert.match(html, /bg-\[#D20201\]/);
    assert.match(html, /¿Eliminar registro\?/);
  });

  it('IdentityConfirmModal y ClosedMonthAuthModal mantienen anti-autofill, #D20201 y textos exactos', () => {
    const idHtml = renderToStaticMarkup(
      React.createElement(IdentityConfirmModal, {
        open: true,
        operation: 'deleteRecord',
        submitting: false,
        error: null,
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    assert.match(idHtml, /Confirmar identidad/);
    assert.match(idHtml, /Contraseña de acceso/);
    assert.match(idHtml, /bg-\[#D20201\]/);

    const closedOtherMonthHtml = renderToStaticMarkup(
      React.createElement(ClosedMonthAuthModal, {
        open: true,
        anio: 2026,
        mes: 2,
        isCurrentMonthClosed: false,
        submitting: false,
        error: null,
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    assert.match(closedOtherMonthHtml, /Mes cerrado/);
    assert.match(
      closedOtherMonthHtml,
      /Registra en el mes actual o solicita autorización para registrar en el mes cerrado\./
    );
    assert.match(closedOtherMonthHtml, /Contraseña de administrador/);
    assert.match(closedOtherMonthHtml, /Autorizar y continuar/);
    assert.match(closedOtherMonthHtml, /Cancelar/);
    assert.match(closedOtherMonthHtml, /bg-\[#D20201\]/);

    const closedCurrentMonthHtml = renderToStaticMarkup(
      React.createElement(ClosedMonthAuthModal, {
        open: true,
        anio: 2026,
        mes: 3,
        isCurrentMonthClosed: true,
        submitting: false,
        error: null,
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    assert.match(
      closedCurrentMonthHtml,
      /Este período está cerrado\. Solicita autorización para continuar con el registro\./
    );

    const idSrc = readSource('src/components/IdentityConfirmModal.tsx');
    const closedSrc = readSource('src/components/admin/ClosedMonthAuthModal.tsx');
    assert.match(idSrc, /useAntiAutofillPassword/);
    assert.match(closedSrc, /useAntiAutofillPassword/);
  });

  it('translateAdminError elimina términos técnicos y ninguno aparece en los componentes visibles de UI', () => {
    assert.equal(
      translateAdminError('MES_CERRADO: El período está cerrado'),
      'Este período está cerrado. Solicita autorización para continuar con el registro.'
    );
    assert.equal(
      translateAdminError('Error en el servidor: HTTP 502'),
      'No se pudo completar la conexión con el servidor. Intente nuevamente.'
    );
    assert.doesNotMatch(
      translateAdminError('Fallo al sincronizar con Google Sheets via Apps Script'),
      /Google Sheets|Apps Script|HTTP\s*[45]\d{2}|MES_CERRADO/i
    );

    const uiFiles = [
      'src/components/App.tsx'.replace('src/components/', 'src/'),
      'src/components/LoginView.tsx',
      'src/components/RegisterForms.tsx',
      'src/components/ReportsView.tsx',
      'src/components/AdminView.tsx',
      'src/components/WriteStatusNotice.tsx',
      'src/components/IdentityConfirmModal.tsx',
      'src/components/admin/ConfirmDialog.tsx',
      'src/components/admin/ClosedMonthAuthModal.tsx',
      'src/components/admin/CierreMensualModule.tsx',
      'src/components/admin/VentasUtilidadesModule.tsx',
      'src/components/admin/AdminShareMenuButton.tsx',
    ];

    for (const file of uiFiles) {
      const src = readSource(file);
      // Strip comments before checking visible strings
      const withoutComments = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      assert.doesNotMatch(
        withoutComments,
        /Google Sheets|Apps Script|HTTP \$\{|MES_CERRADO/,
        `${file} no debe exponer tecnicismos en la UI`
      );
    }
  });
});

describe('3. Actualización PWA Liquid Glass, cabeceras sin caché y protección contra recarga con trabajo activo', () => {
  it('PWAUpdateBanner replica la geometría Liquid Glass de PWAInstallPrompt con textos e icono oficial', () => {
    const html = renderToStaticMarkup(
      React.createElement(PWAUpdateBanner, {
        show: true,
        updating: false,
        hasBottomNav: true,
        blockedReason: 'Tienes cambios sin guardar. Guarda o descarta antes de actualizar.',
        onUpdate: () => {},
        onDismiss: () => {},
      })
    );

    assert.match(html, /data-pwa-update-card="true"/);
    assert.match(html, /max-w-\[364px\]/);
    assert.match(html, /rounded-\[22px\]/);
    assert.match(html, /bg-white\/82/);
    assert.match(html, /backdrop-blur-2xl/);
    assert.match(html, /app-icon-ibnias-v2\.png/);
    assert.match(html, /Nueva versión disponible/);
    assert.match(html, /Actualiza Tienda Ibnias para aplicar las últimas mejoras\./);
    assert.match(html, /bg-\[#007AFF\]/);
    assert.match(html, /Actualizar aplicación/);
    assert.match(html, /data-pwa-update-blocked="true"/);
    assert.match(html, /Tienes cambios sin guardar/);
    assert.match(html, /bottom-\[calc\(70px\+env\(safe-area-inset-bottom,0px\)\)\]/);
  });

  it('pwaUpdateGuard registra y limpia bloqueos activos correctamente', () => {
    clearPwaUpdateGuard('test-form');
    assert.equal(hasActivePwaUpdateBlockers(), false);

    setPwaUpdateGuard('test-form', true, 'Hay un registro en curso.');
    assert.equal(hasActivePwaUpdateBlockers(), true);
    assert.deepEqual(getActivePwaUpdateBlockers(), ['Hay un registro en curso.']);

    setPwaUpdateGuard('test-form', false, 'Hay un registro en curso.');
    assert.equal(hasActivePwaUpdateBlockers(), false);
  });

  it('vite.config.ts, netlify.toml y usePWAUpdate configuran detección confiable y recarga estrictamente manual', () => {
    const viteSrc = readSource('vite.config.ts');
    assert.match(viteSrc, /registerType:\s*'prompt'/);

    const netlifySrc = readSource('netlify.toml');
    for (const target of ['/sw.js', '/registerSW.js', '/manifest.webmanifest', '/index.html', '/']) {
      assert.ok(netlifySrc.includes(`for = "${target}"`), `Falta regla no-cache para ${target}`);
    }
    assert.match(netlifySrc, /Cache-Control = "no-cache, no-store, must-revalidate"/);

    const hookSrc = readSource('src/hooks/usePWAUpdate.ts');
    assert.match(hookSrc, /sessionStorage\.getItem\(SESSION_DISMISSED_KEY\)/);
    assert.match(hookSrc, /userInitiatedUpdateRef/);
    assert.match(hookSrc, /getActivePwaUpdateBlockers/);
    assert.match(hookSrc, /registration\.waiting/);
    assert.match(hookSrc, /visibilitychange/);
    assert.match(hookSrc, /focus/);
    assert.match(hookSrc, /online/);

    const appSrc = readSource('src/App.tsx');
    assert.match(appSrc, /suppressed=\{showBanner\}/);
    assert.match(appSrc, /blockedReason=\{blockedReason\}/);
  });
});
