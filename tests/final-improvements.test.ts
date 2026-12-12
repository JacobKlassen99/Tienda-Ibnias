import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  detectStandaloneMode,
  detectInstallPlatform,
  getBrowserInstallGuide,
} from '../src/hooks/usePWAInstall';
import {
  formatAuditPeriodLabel,
  formatAuditModuleLabel,
  classifyAuditOperation,
  buildAuditDetailModel,
} from '../src/utils/historialPostCierreHelpers';
import { parsePeriodId, summarizeAuditPayload } from '../src/utils/cierreMensual';
import { OFFICIAL_LOGO_URL, OFFICIAL_APP_ICON_URL } from '../src/utils/brandAssets';
import { PrintableSheetBody, type PrintableDocument } from '../src/components/admin/PrintDocumentModal';
import { HistorialPostCierreModule } from '../src/components/admin/CierreMensualModule';
import type { Acreedor, Deuda, HistorialPostCierreItem } from '../src/types';

describe('1. Activos oficiales de marca Tienda Ibnias', () => {
  it('Expone rutas versionadas del logotipo completo rojo transparente y del icono oficial de aplicación', () => {
    assert.match(OFFICIAL_LOGO_URL, /logo-tienda-ibnias-red-v3\.png\?v=3/);
    assert.match(OFFICIAL_APP_ICON_URL, /app-icon-ibnias-v2\.png\?v=2/);
  });
});

describe('2. Detección PWA (standalone, iOS/iPadOS, Android, escritorio y guía de pasos)', () => {
  it('Detecta modo instalado mediante matchMedia display-mode, navigator.standalone y android-app referrer', () => {
    const mkWin = (standalone: boolean, matchesStandalone: boolean) =>
      ({
        navigator: { standalone } as unknown as Navigator,
        matchMedia: (q: string) =>
          ({ matches: matchesStandalone && q.includes('standalone') }) as MediaQueryList,
      }) as Pick<Window, 'matchMedia' | 'navigator'>;

    assert.equal(detectStandaloneMode(mkWin(true, false), { referrer: '' }), true);
    assert.equal(detectStandaloneMode(mkWin(false, true), { referrer: '' }), true);
    assert.equal(
      detectStandaloneMode(mkWin(false, false), { referrer: 'android-app://com.tienda.ibnias' }),
      true
    );
    assert.equal(
      detectStandaloneMode(mkWin(false, false), { referrer: 'https://google.com' }),
      false
    );
  });

  it('Detecta correctamente iPhone Safari, iPhone Chrome, iPadOS MacIntel+touch, Android Chrome y escritorio', () => {
    const iphoneSafari = detectInstallPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      'iPhone',
      5
    );
    assert.equal(iphoneSafari.isIOS, true);
    assert.equal(iphoneSafari.isIPad, false);
    assert.equal(iphoneSafari.browser, 'safari');

    const iphoneChrome = detectInstallPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.0.0 Mobile/15E148 Safari/604.1',
      'iPhone',
      5
    );
    assert.equal(iphoneChrome.isIOS, true);
    assert.equal(iphoneChrome.browser, 'chrome');

    const ipadDesktopUA = detectInstallPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
      'MacIntel',
      5
    );
    assert.equal(ipadDesktopUA.isIOS, true);
    assert.equal(ipadDesktopUA.isIPad, true);
    assert.equal(ipadDesktopUA.browser, 'safari');

    const androidChrome = detectInstallPlatform(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
      'Linux armv8l',
      5
    );
    assert.equal(androidChrome.isAndroid, true);
    assert.equal(androidChrome.browser, 'chrome');

    const desktopMac = detectInstallPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'MacIntel',
      0
    );
    assert.equal(desktopMac.isDesktop, true);
    assert.equal(desktopMac.isIOS, false);
    assert.equal(desktopMac.browser, 'chrome');
  });

  it('Genera los 3 pasos claros de instalación en iOS Safari y adapta guía para iOS Chrome', () => {
    const safariGuide = getBrowserInstallGuide({
      isIOS: true,
      isIPad: false,
      isAndroid: false,
      isDesktop: false,
      isMacSafari: false,
      browser: 'safari',
    });
    assert.equal(safariGuide.steps.length, 3);
    assert.match(safariGuide.steps[0].title, /Pulsa Compartir/);
    assert.match(safariGuide.steps[1].title, /Añadir a pantalla de inicio/);
    assert.match(safariGuide.steps[2].title, /Pulsa Añadir/);

    const chromeIOSGuide = getBrowserInstallGuide({
      isIOS: true,
      isIPad: false,
      isAndroid: false,
      isDesktop: false,
      isMacSafari: false,
      browser: 'chrome',
    });
    assert.equal(chromeIOSGuide.steps.length, 3);
    assert.match(chromeIOSGuide.steps[0].hint || '', /Chrome/i);
  });
});

describe('3. Historial de modificaciones posteriores al cierre (legible, sin [object Object] y con ejemplo real Enero 2026)', () => {
  const acreedores: Acreedor[] = [
    {
      ID: 'ACR-001',
      Nombre: 'Wilfred Hiebert',
      Telefono: '',
      Observacion: '',
      Activo: true,
      CreadoEn: '2025-12-01T00:00:00Z',
      ActualizadoEn: '2025-12-01T00:00:00Z',
    },
  ];
  const deudas: Deuda[] = [
    {
      ID: 'DEU-100',
      AcreedorID: 'ACR-001',
      Modalidad: 'NORMAL',
      FechaInicial: '2025-12-20',
      Moneda: 'BS',
      CapitalInicial: 20000,
      TasaAnual: 0,
      CuotaMensual: 0,
      IntervaloDias: 0,
      TipoCambioInicial: 1,
      CapitalInicialBs: 20000,
      MetodoRecepcion: 'Efectivo',
      NumeroRecibo: '',
      Detalle: 'Saldo inicial',
      Estado: 'ACTIVA',
      Observacion: '',
      CreadoEn: '2025-12-20T00:00:00Z',
      ActualizadoEn: '2025-12-20T00:00:00Z',
    },
    {
      ID: 'DEU-101',
      AcreedorID: 'ACR-001',
      Modalidad: 'NORMAL',
      FechaInicial: '2026-01-14',
      Moneda: 'BS',
      CapitalInicial: 9049.5,
      TasaAnual: 0,
      CuotaMensual: 0,
      IntervaloDias: 0,
      TipoCambioInicial: 1,
      CapitalInicialBs: 9049.5,
      MetodoRecepcion: 'Efectivo',
      NumeroRecibo: '',
      Detalle: 'Ganancia de Diciembre',
      Estado: 'ACTIVA',
      Observacion: '',
      CreadoEn: '2026-01-14T00:00:00Z',
      ActualizadoEn: '2026-01-14T00:00:00Z',
    },
  ];

  it('Traduce códigos técnicos de módulo, operación y período ISO a español legible', () => {
    assert.deepEqual(parsePeriodId('2026-01-01T08:00:00.000Z'), { anio: 2026, mes: 1 });
    assert.equal(formatAuditPeriodLabel({ Periodo: '2026-01-01T08:00:00.000Z' }), 'Enero 2026');
    assert.equal(formatAuditPeriodLabel({ Periodo: '2026-03' }), 'Marzo 2026');
    assert.equal(formatAuditModuleLabel('admin.deudas'), 'Cuentas por pagar');
    assert.equal(formatAuditModuleLabel('admin.sueldos'), 'Sueldos');
    assert.equal(formatAuditModuleLabel('admin.ventas'), 'Ventas y utilidades');

    const opImport = classifyAuditOperation('IMPORTACION_HISTORICA');
    assert.equal(opImport.category, 'importacion');
    assert.equal(opImport.label, 'Importación histórica');

    const opEdit = classifyAuditOperation('MODIFICACION');
    assert.equal(opEdit.category, 'modificacion');
    assert.equal(opEdit.label, 'Modificación');

    const opDel = classifyAuditOperation('ELIMINACION');
    assert.equal(opDel.category, 'eliminacion');
    assert.equal(opDel.label, 'Eliminación');
  });

  it('Evita [object Object] en summarizeAuditPayload con objetos y arreglos anidados', () => {
    const summary = summarizeAuditPayload(
      JSON.stringify({
        cliente: { nombre: 'Wilfred Hiebert' },
        movimientos: [{ importe: 9454 }, { importe: 9049.5 }],
      })
    );
    assert.ok(!summary.includes('[object Object]'));
    assert.match(summary, /2 movimientos/);
  });

  it('Reconstruye exactamente el ejemplo de importación histórica de Enero 2026 agrupando solo divisiones verificables y nunca por fecha', () => {
    const entry: HistorialPostCierreItem = {
      ID: 'HIST-JAN-2026',
      Fecha: '2026-02-05T15:30:00.000Z',
      Periodo: '2026-01-01T08:00:00.000Z',
      Anio: 0,
      Mes: 0,
      Modulo: 'admin.deudas',
      Operacion: 'IMPORTACION_HISTORICA',
      Anterior: '',
      Contabilizado: false,
      Nuevo: JSON.stringify({
        deudas: [
          {
            ID: 'DEU-101',
            AcreedorID: 'ACR-001',
            Fecha: '2026-01-14',
            Moneda: 'BS',
            ImporteOriginal: 9049.5,
            Detalle: 'Ganancia de Diciembre',
          },
        ],
        pagos: [
          {
            ID: 'PAG-1A',
            DeudaID: 'DEU-100',
            AcreedorID: 'ACR-001',
            GrupoPagoID: 'GRP-12ENE',
            FechaReal: '2026-01-12',
            Moneda: 'BS',
            ImportePago: 5000,
            MetodoPago: 'Efectivo',
            Detalle: 'Sacado',
          },
          {
            ID: 'PAG-1B',
            DeudaID: 'DEU-100',
            AcreedorID: 'ACR-001',
            GrupoPagoID: 'GRP-12ENE',
            FechaReal: '2026-01-12',
            Moneda: 'BS',
            ImportePago: 4454,
            MetodoPago: 'Efectivo',
            Detalle: 'Sacado',
          },
          {
            ID: 'PAG-2',
            DeudaID: 'DEU-101',
            AcreedorID: 'ACR-001',
            FechaReal: '2026-01-14',
            Moneda: 'BS',
            ImportePago: 9049.5,
            MetodoPago: 'Efectivo',
            Detalle: 'Sacado',
          },
        ],
      }),
    };

    const detail = buildAuditDetailModel(entry, { acreedores, deudas, trabajadores: [] });

    assert.equal(detail.periodLabel, 'Enero 2026');
    assert.equal(detail.moduleLabel, 'Cuentas por pagar');
    assert.equal(detail.category, 'importacion');
    assert.equal(detail.operationLabel, 'Importación histórica');
    assert.equal(
      detail.movements.length,
      3,
      'Debe colapsar solo los 2 splits del mismo GrupoPagoID, manteniendo 3 movimientos'
    );

    assert.equal(detail.movements[0].fechaLabel, '12/01/2026');
    assert.equal(detail.movements[0].detalle, 'Sacado');
    assert.equal(detail.movements[0].devolucion, 9454);
    assert.equal(detail.movements[0].prestamo, 0);
    assert.equal(detail.movements[0].splitCount, 2);

    assert.equal(detail.movements[1].fechaLabel, '14/01/2026');
    assert.equal(detail.movements[1].detalle, 'Ganancia de Diciembre');
    assert.equal(detail.movements[1].prestamo, 9049.5);
    assert.equal(detail.movements[1].devolucion, 0);

    assert.equal(detail.movements[2].fechaLabel, '14/01/2026');
    assert.equal(detail.movements[2].detalle, 'Sacado');
    assert.equal(detail.movements[2].devolucion, 9049.5);
    assert.equal(detail.movements[2].prestamo, 0);

    assert.equal(detail.currencyTotals.length, 1);
    assert.equal(detail.currencyTotals[0].moneda, 'BS');
    assert.equal(detail.currencyTotals[0].totalPrestamos, 9049.5);
    assert.equal(detail.currencyTotals[0].totalDevoluciones, 18503.5);
    assert.equal(detail.currencyTotals[0].efectoNeto, -9454);
    assert.ok(detail.summaryText.includes('Wilfred Hiebert'));
    assert.ok(!detail.summaryText.includes('[object Object]'));
  });

  it('NO agrupa dos pagos independientes del mismo día que carecen de vínculo verificable', () => {
    const entry: HistorialPostCierreItem = {
      ID: 'HIST-NO-MERGE',
      Fecha: '2026-02-05T15:30:00.000Z',
      Periodo: '2026-01',
      Anio: 2026,
      Mes: 1,
      Modulo: 'admin.deudas',
      Operacion: 'IMPORTACION_HISTORICA',
      Anterior: '',
      Contabilizado: false,
      Nuevo: JSON.stringify({
        pagos: [
          {
            ID: 'P1',
            DeudaID: 'DEU-100',
            AcreedorID: 'ACR-001',
            FechaReal: '2026-01-14',
            Moneda: 'BS',
            ImportePago: 1000,
            Detalle: 'Sacado',
          },
          {
            ID: 'P2',
            DeudaID: 'DEU-100',
            AcreedorID: 'ACR-001',
            FechaReal: '2026-01-14',
            Moneda: 'BS',
            ImportePago: 2000,
            Detalle: 'Sacado',
          },
        ],
      }),
    };
    const detail = buildAuditDetailModel(entry, { acreedores, deudas, trabajadores: [] });
    assert.equal(
      detail.movements.length,
      2,
      'No debe fusionar dos pagos distintos solo por compartir fecha y cliente'
    );
  });

  it('Construye comparación antes/después con diferencia de importe para modificaciones', () => {
    const entry: HistorialPostCierreItem = {
      ID: 'HIST-EDIT-1',
      Fecha: '2026-03-04T11:10:00.000Z',
      Periodo: '2026-02',
      Anio: 2026,
      Mes: 2,
      Modulo: 'admin.deudas',
      Operacion: 'MODIFICACION',
      Contabilizado: false,
      Anterior: JSON.stringify({
        AcreedorID: 'ACR-001',
        FechaReal: '2026-02-18',
        Moneda: 'BS',
        ImportePago: 1200,
        MetodoPago: 'Efectivo',
        Detalle: 'Pago parcial',
      }),
      Nuevo: JSON.stringify({
        AcreedorID: 'ACR-001',
        FechaReal: '2026-02-18',
        Moneda: 'BS',
        ImportePago: 1500,
        MetodoPago: 'Transferencia',
        Detalle: 'Pago parcial corregido',
      }),
    };
    const detail = buildAuditDetailModel(entry, { acreedores, deudas, trabajadores: [] });
    assert.equal(detail.category, 'modificacion');
    assert.ok(detail.amountChange);
    assert.equal(detail.amountChange?.importeAnterior, 1200);
    assert.equal(detail.amountChange?.importeNuevo, 1500);
    assert.equal(detail.amountChange?.diferencia, 300);
    assert.ok(detail.fieldRows.some((r) => r.label === 'Devolución (pago)' && r.changed));
    assert.ok(detail.fieldRows.some((r) => r.label === 'Método de pago' && r.changed));
  });

  it('Renderiza la tabla principal de HistorialPostCierreModule con las 7 columnas exactas y sin textos técnicos ni [object Object]', () => {
    const html = renderToStaticMarkup(
      React.createElement(HistorialPostCierreModule, {
        items: [
          {
            ID: 'H-1',
            Fecha: '2026-02-05T15:30:00.000Z',
            Periodo: '2026-01-01T08:00:00.000Z',
            Anio: 0,
            Mes: 0,
            Modulo: 'admin.deudas',
            Operacion: 'IMPORTACION_HISTORICA',
            Anterior: '',
            Contabilizado: false,
            Nuevo: JSON.stringify({
              deudas: [
                {
                  ID: 'D1',
                  AcreedorID: 'ACR-001',
                  Fecha: '2026-01-14',
                  Moneda: 'BS',
                  ImporteOriginal: 9049.5,
                  Detalle: 'Ganancia de Diciembre',
                },
              ],
            }),
          },
        ],
        acreedores,
        deudas,
        trabajadores: [],
        onMarkContabilizado: async () => {},
      })
    );

    for (const col of [
      'Fecha',
      'Período',
      'Módulo',
      'Operación',
      'Resumen del cambio',
      'Estado',
      'Acciones',
    ]) {
      assert.ok(html.includes(`>${col}<`), `Falta columna ${col}`);
    }
    assert.ok(html.includes('Enero 2026'));
    assert.ok(html.includes('Cuentas por pagar'));
    assert.ok(html.includes('Importación histórica'));
    assert.ok(html.includes('Pendiente'));
    assert.ok(html.includes('Confirmar contabilización'));
    assert.ok(!html.includes('Marcar contabilizado'));
    assert.ok(!html.includes('[object Object]'));
    assert.ok(!html.includes('admin.deudas'));
    assert.ok(!html.includes('IMPORTACION_HISTORICA'));
    assert.ok(!html.includes('2026-01-01T08:00:00.000Z'));
  });
});

describe('4. Recibos de Cuentas por pagar con logotipo oficial y columna Detalle antes de Saldo anterior', () => {
  it('Cuenta normal: incluye logotipo oficial y coloca Detalle en tabla horizontal antes de Saldo anterior sin duplicar arriba', () => {
    const doc: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: '00125',
      date: '14/01/2026',
      showSignature: true,
      receipt: {
        moduleSubtitle: 'Cuentas por pagar',
        receiptLayout: 'normal-loan',
        metaLines: [
          { label: 'Cliente', value: 'Wilfred Hiebert' },
          { label: 'Método de pago', value: 'Efectivo' },
        ],
        detailRows: [],
        normalBalanceColumns: {
          fecha: '14/01/2026',
          detalle: 'Sacado',
          saldoAnterior: '18,503.50\u00A0Bs',
          importePagado: '9,049.50\u00A0Bs',
          saldoRestante: '9,454.00\u00A0Bs',
        },
        totalLabel: 'TOTAL PAGADO',
        totalValue: '9,049.50\u00A0Bs',
      },
    };

    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc }));
    assert.match(html, /data-print-official-logo="true"/);
    assert.match(html, /logo-tienda-ibnias-red-v3\.png\?v=3/);
    assert.doesNotMatch(html, /Detalle:/, 'Detalle no debe aparecer en los metadatos superiores');

    const fechaTh = html.indexOf('>Fecha</th>');
    const conceptoTh = html.indexOf('>Concepto</th>');
    const detalleTh = html.indexOf('>Detalle</th>');
    const saldoAntTh = html.indexOf('>Saldo anterior</th>');
    const importeTh = html.indexOf('>Importe pagado</th>');
    const saldoResTh = html.indexOf('>Saldo restante</th>');

    assert.ok(
      fechaTh > -1 && conceptoTh > fechaTh && detalleTh > conceptoTh && detalleTh < saldoAntTh,
      'Orden de columnas debe ser Fecha | Concepto | Detalle | Saldo anterior'
    );
    assert.ok(saldoAntTh < importeTh && importeTh < saldoResTh);
    assert.ok(html.includes('>Sacado</td>'));
    assert.match(html, /data-normal-receipt-signatures="true"[^>]*class="[^"]*mt-\[25mm\]/);
  });

  it('Plan de pagos: incluye logotipo oficial y coloca Fecha y Detalle en tabla horizontal antes de Saldo anterior', () => {
    const doc: PrintableDocument = {
      format: 'half-a4',
      title: 'RECIBO DE PAGO',
      receiptNumber: '00126',
      date: '15/03/2026',
      showSignature: true,
      receipt: {
        moduleSubtitle: 'Cuentas por pagar',
        receiptLayout: 'plan-loan',
        metaLines: [
          { label: 'Cliente', value: 'Banco Mercantil' },
          { label: 'Concepto', value: 'Crédito hipotecario — Cuota #3 (15/03/2026)' },
          { label: 'Método de pago', value: 'Transferencia' },
        ],
        detailRows: [],
        planBreakdownColumns: {
          fecha: '15/03/2026',
          detalle: 'Cuota #3 (15/03/2026)',
          saldoAnterior: '10,000.00\u00A0$',
          interes: '100.00\u00A0$',
          capital: '900.00\u00A0$',
          saldoPendiente: '9,100.00\u00A0$',
        },
        totalLabel: 'TOTAL PAGADO',
        totalValue: '1,000.00\u00A0$',
        exchangeLines: [
          { label: 'TC', value: '12.05' },
          { label: 'Equiv. Bs', value: '12,050.00\u00A0Bs' },
        ],
      },
    };

    const html = renderToStaticMarkup(React.createElement(PrintableSheetBody, { doc }));
    assert.match(html, /data-print-official-logo="true"/);
    assert.doesNotMatch(html, /Detalle:/, 'Detalle no debe duplicarse en los metadatos superiores');

    const fechaTh = html.indexOf('>Fecha</th>');
    const detalleTh = html.indexOf('>Detalle</th>');
    const saldoAntTh = html.indexOf('>Saldo anterior</th>');
    const interesTh = html.indexOf('>Interés</th>');
    const capitalTh = html.indexOf('>Capital</th>');
    const saldoPenTh = html.indexOf('>Saldo pendiente</th>');

    assert.ok(fechaTh > -1 && detalleTh > fechaTh && detalleTh < saldoAntTh);
    assert.ok(saldoAntTh < interesTh && interesTh < capitalTh && capitalTh < saldoPenTh);
    assert.match(html, /data-plan-receipt-signatures="true"[^>]*class="[^"]*mt-\[25mm\]/);
  });
});
