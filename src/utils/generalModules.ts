import React from 'react';
import {
  PackageMinus,
  Wallet,
  CalendarX,
  Hammer,
  Gift,
  ClipboardList,
} from 'lucide-react';
import { GeneralSyncModule, RegisterFormType, RegistroOrigen } from '../types';

export interface GeneralModuleVisualMeta {
  formId: RegisterFormType;
  syncModule: GeneralSyncModule;
  origen: RegistroOrigen;
  hoja: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  iconContainerClass: string;
  badgeClass: string;
  accentTextClass: string;
  activeTabClass: string;
}

export const GENERAL_MODULES_META: GeneralModuleVisualMeta[] = [
  {
    formId: 'inventario',
    syncModule: 'retiro_inventario',
    origen: 'Inventario',
    hoja: 'Retiro de inventario',
    label: 'Retiro de inventario',
    shortLabel: 'Retiro de inventario',
    icon: PackageMinus,
    iconContainerClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
    badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
    accentTextClass: 'text-emerald-700',
    activeTabClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  },
  {
    formId: 'caja_banco',
    syncModule: 'gastos_caja_banco',
    origen: 'Efectivo y Banco',
    hoja: 'Gastos de Caja y Banco',
    label: 'Efectivo y Banco',
    shortLabel: 'Efectivo y Banco',
    icon: Wallet,
    iconContainerClass: 'bg-sky-50 text-sky-700 border border-sky-200/80',
    badgeClass: 'bg-sky-50 text-sky-700 border border-sky-200/80',
    accentTextClass: 'text-sky-700',
    activeTabClass: 'bg-sky-50 text-sky-800 border-sky-300',
  },
  {
    formId: 'vencidos',
    syncModule: 'vencidos',
    origen: 'Vencidos',
    hoja: 'Vencidos',
    label: 'Vencidos',
    shortLabel: 'Vencidos',
    icon: CalendarX,
    iconContainerClass: 'bg-amber-50 text-amber-700 border border-amber-200/80',
    badgeClass: 'bg-amber-50 text-amber-700 border border-amber-200/80',
    accentTextClass: 'text-amber-700',
    activeTabClass: 'bg-amber-50 text-amber-800 border-amber-300',
  },
  {
    formId: 'compra',
    syncModule: 'compra_bienes_construccion',
    origen: 'Compra bienes y Construccion',
    hoja: 'Compra bienes y Construccion',
    label: 'Compra y Construcción',
    shortLabel: 'Compra y Construcción',
    icon: Hammer,
    iconContainerClass: 'bg-violet-50 text-violet-700 border border-violet-200/80',
    badgeClass: 'bg-violet-50 text-violet-700 border border-violet-200/80',
    accentTextClass: 'text-violet-700',
    activeTabClass: 'bg-violet-50 text-violet-800 border-violet-300',
  },
  {
    formId: 'bonificaciones',
    syncModule: 'bonificaciones',
    origen: 'Bonificaciones',
    hoja: 'Bonificaciones',
    label: 'Bonificaciones',
    shortLabel: 'Bonificaciones',
    icon: Gift,
    iconContainerClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
    badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
    accentTextClass: 'text-emerald-700',
    activeTabClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  },
];

export const ALL_ORIGEN_TAB_META = {
  id: 'todos' as const,
  label: 'Todos',
  icon: ClipboardList,
  iconContainerClass: 'bg-slate-100 text-slate-700 border border-slate-200',
};

export function getModuleMetaByOrigen(origen: RegistroOrigen): GeneralModuleVisualMeta {
  return (
    GENERAL_MODULES_META.find((m) => m.origen === origen) || GENERAL_MODULES_META[0]
  );
}

export function getModuleMetaByFormId(formId: RegisterFormType): GeneralModuleVisualMeta {
  return (
    GENERAL_MODULES_META.find((m) => m.formId === formId) || GENERAL_MODULES_META[0]
  );
}

export function getModuleMetaByHoja(hoja: string): GeneralModuleVisualMeta {
  return (
    GENERAL_MODULES_META.find((m) => m.hoja === hoja) || GENERAL_MODULES_META[0]
  );
}
