import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { RegistroItem } from '../src/types';
import {
  buildVencidoEditRowValues,
  computeVencidoTotal,
  formatRegistroDisplay,
  isRedundantRegistroDetail,
} from '../src/utils/registrosDisplay';
import { AdminShareMenuButton } from '../src/components/admin/AdminShareMenuButton';
import { ReportsView } from '../src/components/ReportsView';

const ROOT = process.cwd();
function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('1. Rediseño unificado de la tabla de Registros (PC y móvil)', () => {
  it('Formatea correctamente todos los ejemplos de Detalle / Concepto y Cantidad · Precio', () => {
    // Ejemplo 1: Vencidos — detalle redundante "Vencido" omitido, producto directo en negrita
    const banana: RegistroItem = {
      id: 'Vencidos-2',
      hoja: 'Vencidos',
      origen: 'Vencidos',
      row: 2,
      fecha: '10/12/2026',
      producto: 'BANANA',
      detalle: 'Vencido',
      cantidad: 0.372,
      precioCompra: 4.73,
      precioVenta: 6.5,
      monto: 1.76,
    };
    const dBanana = formatRegistroDisplay(banana);
    assert.equal(dBanana.primaryText, 'BANANA');
    assert.equal(dBanana.secondaryText, null);
    assert.equal(dBanana.quantityPriceText, 'Cant: 0.372 · Precio: 4.73\u00A0Bs');
    assert.equal(dBanana.formattedAmount, '1.76\u00A0Bs');

    // Ejemplo 2: Retiro de inventario — detalle relevante + producto + cantidad y precio
    const vasos: RegistroItem = {
      id: 'Retiro-2',
      hoja: 'Retiro de inventario',
      origen: 'Inventario',
      row: 2,
      fecha: '10/12/2026',
      producto: 'VASOS DESECHABLES',
      detalle: 'Para clientes',
      cantidad: 1,
      precio: 8.5,
      monto: 8.5,
    };
    const dVasos = formatRegistroDisplay(vasos);
    assert.equal(dVasos.primaryText, 'Para clientes');
    assert.equal(dVasos.secondaryText, 'VASOS DESECHABLES');
    assert.equal(dVasos.quantityPriceText, 'Cant: 1 · Precio: 8.50\u00A0Bs');

    // Ejemplo 3: Retiro de inventario — Uso propio
    const cable: RegistroItem = {
      id: 'Retiro-3',
      hoja: 'Retiro de inventario',
      origen: 'Inventario',
      row: 3,
      fecha: '10/12/2026',
      producto: 'CABLE CARGADOR',
      detalle: 'Uso propio',
      cantidad: 1,
      precio: 12.55,
      monto: 12.55,
    };
    const dCable = formatRegistroDisplay(cable);
    assert.equal(dCable.primaryText, 'Uso propio');
    assert.equal(dCable.secondaryText, 'CABLE CARGADOR');
    assert.equal(dCable.quantityPriceText, 'Cant: 1 · Precio: 12.55\u00A0Bs');

    // Ejemplo 4: Retiro de inventario — Material de limpieza
    const ambientador: RegistroItem = {
      id: 'Retiro-4',
      hoja: 'Retiro de inventario',
      origen: 'Inventario',
      row: 4,
      fecha: '10/12/2026',
      producto: 'AMBIENTADOR LAVANDA',
      detalle: 'Material de limpieza',
      cantidad: 1,
      precio: 10.3,
      monto: 10.3,
    };
    const dAmb = formatRegistroDisplay(ambientador);
    assert.equal(dAmb.primaryText, 'Material de limpieza');
    assert.equal(dAmb.secondaryText, 'AMBIENTADOR LAVANDA');
    assert.equal(dAmb.quantityPriceText, 'Cant: 1 · Precio: 10.30\u00A0Bs');
  });

  it('No muestra cantidad ni precio en módulos que no los utilizan y omite detalles redundantes', () => {
    const caja: RegistroItem = {
      id: 'Caja-2',
      hoja: 'Gastos de Caja y Banco',
      origen: 'Efectivo y Banco',
      row: 2,
      fecha: '11/12/2026',
      producto: 'Pago de energía eléctrica',
      detalle: 'Servicios básicos',
      precio: 420,
      monto: 420,
    };
    const dCaja = formatRegistroDisplay(caja);
    assert.equal(dCaja.primaryText, 'Servicios básicos');
    assert.equal(dCaja.secondaryText, 'Pago de energía eléctrica');
    assert.equal(dCaja.quantityPriceText, null);

    const compra: RegistroItem = {
      id: 'Compra-2',
      hoja: 'Compra bienes y Construccion',
      origen: 'Compra bienes y Construccion',
      row: 2,
      fecha: '11/12/2026',
      producto: 'Estantería metálica',
      detalle: 'Compra y Construcción', // redundante con módulo
      precio: 850,
      monto: 850,
    };
    const dCompra = formatRegistroDisplay(compra);
    assert.equal(dCompra.primaryText, 'Estantería metálica');
    assert.equal(dCompra.secondaryText, null);
    assert.equal(dCompra.quantityPriceText, null);

    const bonif: RegistroItem = {
      id: 'Bonif-2',
      hoja: 'Bonificaciones',
      origen: 'Bonificaciones',
      row: 2,
      fecha: '11/12/2026',
      producto: 'Bonificación proveedor',
      detalle: '',
      monto: 120,
    };
    const dBonif = formatRegistroDisplay(bonif);
    assert.equal(dBonif.primaryText, 'Bonificación proveedor');
    assert.equal(dBonif.secondaryText, null);
    assert.equal(dBonif.quantityPriceText, null);
    assert.equal(dBonif.formattedAmount, '+120.00\u00A0Bs');

    assert.equal(
      isRedundantRegistroDetail('Vencido', { origen: 'Vencidos', hoja: 'Vencidos', producto: 'Leche' }),
      true
    );
    assert.equal(
      isRedundantRegistroDetail('Leche', { origen: 'Inventario', hoja: 'Retiro de inventario', producto: 'Leche' }),
      true
    );
    assert.equal(
      isRedundantRegistroDetail('Para clientes', { origen: 'Inventario', hoja: 'Retiro de inventario', producto: 'Vasos' }),
      false
    );
  });

  it('Renderiza la tabla de PC con 5 columnas exactas, texto negro puro #000000 y sin P.U. ni Compra:', () => {
    const sampleRecords: RegistroItem[] = [
      {
        id: 'Vencidos-2',
        hoja: 'Vencidos',
        origen: 'Vencidos',
        row: 2,
        fecha: '10/12/2026',
        producto: 'BANANA',
        detalle: 'Vencido',
        cantidad: 0.372,
        precioCompra: 4.73,
        precioVenta: 6.0,
        monto: 1.76,
      },
      {
        id: 'Retiro-2',
        hoja: 'Retiro de inventario',
        origen: 'Inventario',
        row: 2,
        fecha: '10/12/2026',
        producto: 'VASOS DESECHABLES',
        detalle: 'Para clientes',
        cantidad: 1,
        precio: 8.5,
        monto: 8.5,
      },
      {
        id: 'Bonif-2',
        hoja: 'Bonificaciones',
        origen: 'Bonificaciones',
        row: 2,
        fecha: '10/12/2026',
        producto: 'Bonificación proveedor',
        detalle: '',
        monto: 120,
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(ReportsView, {
        token: 'tok',
        role: 'admin',
        records: sampleRecords,
        moduleOptions: { inventario: [], caja: [], compra: [] },
        initialLoading: false,
        refreshing: false,
        isOnline: true,
        onRefresh: () => {},
        onSyncModule: async () => true,
        onSuccessToast: () => {},
        onErrorToast: () => {},
        onSessionExpired: () => {},
      })
    );

    assert.match(html, /data-registros-desktop-table="true"/);
    assert.match(html, />Fecha<\/th>/);
    assert.match(html, />Módulo<\/th>/);
    assert.match(html, />Detalle \/ Concepto<\/th>/);
    assert.match(html, />Importe<\/th>/);
    assert.match(html, />Acciones<\/th>/);
    assert.doesNotMatch(html, />Concepto<\/th>/);
    assert.doesNotMatch(html, />Detalle<\/th>/);
    assert.match(html, /Cant: 0\.372 · Precio: 4\.73/);
    assert.match(html, /Cant: 1 · Precio: 8\.50/);
    assert.doesNotMatch(html, /P\.U:/);
    assert.doesNotMatch(html, /Compra:/);
    assert.doesNotMatch(html, /Venta:/);

    // Extraer bloque de tabla y confirmar que no hay grises en celdas/encabezados de datos
    const tableStart = html.indexOf('<table data-registros-desktop-table="true"');
    const tableEnd = html.indexOf('</table>', tableStart);
    const tableHtml = html.slice(tableStart, tableEnd);
    assert.match(tableHtml, /text-\[#000000\]/);
    assert.doesNotMatch(tableHtml, /text-slate-(400|500|600|700|800|900)/);
    assert.doesNotMatch(tableHtml, /Sin categoría/);
  });
});

describe('2. Simplificación de formularios de Vencidos y preservación histórica', () => {
  it('Calcula Cantidad × Precio de compra con redondeo monetario exacto (0.372 × 4.73 = 1.76)', () => {
    assert.equal(computeVencidoTotal(0.372, 4.73), 1.76);
    assert.equal(computeVencidoTotal(2, 15.25), 30.5);
    assert.equal(computeVencidoTotal(0, 10), 0);
    assert.equal(computeVencidoTotal(3, 0), 0);
  });

  it('Preserva cualquier Precio de venta histórico al editar un registro de Vencidos sin exponer el campo', () => {
    const editedWithHist = buildVencidoEditRowValues({
      fechaDMY: '12/12/2026',
      cantidad: 0.372,
      producto: 'BANANA',
      precioCompra: 4.73,
      existingRecord: {
        precioVenta: 6.5,
        rawValores: ['10/12/2026', 0.5, 'BANANA', 4.5, 6.5, 1.0],
      },
    });
    assert.deepEqual(editedWithHist, ['12/12/2026', 0.372, 'BANANA', 4.73, 6.5, 1.76]);

    const editedWithZero = buildVencidoEditRowValues({
      fechaDMY: '12/12/2026',
      cantidad: 2,
      producto: 'LECHE',
      precioCompra: 7.25,
      existingRecord: {
        precioVenta: 0,
        rawValores: ['10/12/2026', 1, 'LECHE', 7.25, 0, 7.25],
      },
    });
    assert.deepEqual(editedWithZero, ['12/12/2026', 2, 'LECHE', 7.25, 0, 14.5]);

    const editedWithEmptyHistoricalCell = buildVencidoEditRowValues({
      fechaDMY: '12/12/2026',
      cantidad: 1,
      producto: 'YOGURT',
      precioCompra: 10,
      existingRecord: {
        precioVenta: 0,
        rawValores: ['10/12/2026', 1, 'YOGURT', 10, '', 10],
      },
    });
    assert.deepEqual(editedWithEmptyHistoricalCell, ['12/12/2026', 1, 'YOGURT', 10, '', 10]);
  });

  it('Elimina Precio de venta visualmente de RegisterForms y ReportsView y usa etiquetas exactas', () => {
    const registerSrc = readSource('src/components/RegisterForms.tsx');
    const vencCreateIdx = registerSrc.indexOf('data-vencidos-create-form="true"');
    const compraStartIdx = registerSrc.indexOf('4. COMPRA Y CONSTRUCCIÓN', vencCreateIdx);
    const vencCreateBlock = registerSrc.slice(vencCreateIdx, compraStartIdx);

    assert.ok(vencCreateIdx > 0);
    assert.match(vencCreateBlock, /grid-cols-2/);
    assert.match(vencCreateBlock, />[\s\n]*Cantidad[\s\n]*</);
    assert.match(vencCreateBlock, />[\s\n]*Precio de compra[\s\n]*</);
    assert.match(vencCreateBlock, />[\s\n]*Total calculado[\s\n]*</);
    assert.doesNotMatch(vencCreateBlock, /Precio de venta/i);
    assert.doesNotMatch(vencCreateBlock, /P\. Venta/i);
    assert.doesNotMatch(vencCreateBlock, /P\. Compra/i);
    assert.match(registerSrc, /precioVenta:\s*0/);

    const reportsSrc = readSource('src/components/ReportsView.tsx');
    const vencEditIdx = reportsSrc.indexOf('data-vencidos-edit-fields="true"');
    const vencEditBlock = reportsSrc.slice(Math.max(0, vencEditIdx - 60), vencEditIdx + 2200);

    assert.ok(vencEditIdx > 0);
    assert.match(vencEditBlock, /grid-cols-2/);
    assert.match(vencEditBlock, />[\s\n]*Cantidad[\s\n]*</);
    assert.match(vencEditBlock, />[\s\n]*Precio de compra[\s\n]*</);
    assert.doesNotMatch(vencEditBlock, /Precio de venta/i);
    assert.doesNotMatch(vencEditBlock, /P\. Venta/i);
    assert.doesNotMatch(vencEditBlock, /P\. Compra/i);
  });
});

describe('3. Botón centralizado Imprimir / Compartir', () => {
  it('Muestra icono Share2 en #D20201 junto al texto Imprimir / Compartir en PC/tablet y solo icono en celular', () => {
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
    assert.match(html, /rounded-xl/);
    assert.match(html, /h-9 w-9 md:w-auto md:px-3/);
    assert.match(html, /text-\[#D20201\]/);
    assert.match(html, /<span class="hidden md:inline text-xs font-semibold text-\[#D20201\] whitespace-nowrap">Imprimir \/ Compartir<\/span>/);
  });

  it('Conserva intactos los botones azules de instalación PWA', () => {
    const pwaSrc = readSource('src/components/PWAInstallPrompt.tsx');
    assert.match(pwaSrc, /bg-\[#007AFF\]/);
    assert.match(pwaSrc, /text-\[#007AFF\]/);
  });
});
