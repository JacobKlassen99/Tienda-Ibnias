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
  iconColorClass: string;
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
    iconContainerClass: 'liquid-glass-icon',
    iconColorClass: 'text-[#2563EB]',
    badgeClass: 'bg-blue-50 text-[#2563EB] border border-blue-200/80',
    accentTextClass: 'text-[#2563EB]',
    activeTabClass: 'bg-blue-50 text-[#2563EB] border-blue-300',
  },
  {
    formId: 'caja_banco',
    syncModule: 'gastos_caja_banco',
    origen: 'Efectivo y Banco',
    hoja: 'Gastos de Caja y Banco',
    label: 'Efectivo y Banco',
    shortLabel: 'Efectivo y Banco',
    icon: Wallet,
    iconContainerClass: 'liquid-glass-icon',
    iconColorClass: 'text-[#059669]',
    badgeClass: 'bg-emerald-50 text-[#059669] border border-emerald-200/80',
    accentTextClass: 'text-[#059669]',
    activeTabClass: 'bg-emerald-50 text-[#059669] border-emerald-300',
  },
  {
    formId: 'vencidos',
    syncModule: 'vencidos',
    origen: 'Vencidos',
    hoja: 'Vencidos',
    label: 'Vencidos',
    shortLabel: 'Vencidos',
    icon: CalendarX,
    iconContainerClass: 'liquid-glass-icon',
    iconColorClass: 'text-[#DC2626]',
    badgeClass: 'bg-red-50 text-[#DC2626] border border-red-200/80',
    accentTextClass: 'text-[#DC2626]',
    activeTabClass: 'bg-red-50 text-[#DC2626] border-red-300',
  },
  {
    formId: 'compra',
    syncModule: 'compra_bienes_construccion',
    origen: 'Compra bienes y Construccion',
    hoja: 'Compra bienes y Construccion',
    label: 'Compra y Construcción',
    shortLabel: 'Compra y Construcción',
    icon: Hammer,
    iconContainerClass: 'liquid-glass-icon',
    iconColorClass: 'text-[#D97706]',
    badgeClass: 'bg-amber-50 text-[#D97706] border border-amber-200/80',
    accentTextClass: 'text-[#D97706]',
    activeTabClass: 'bg-amber-50 text-[#D97706] border-amber-300',
  },
  {
    formId: 'bonificaciones',
    syncModule: 'bonificaciones',
    origen: 'Bonificaciones',
    hoja: 'Bonificaciones',
    label: 'Bonificaciones',
    shortLabel: 'Bonificaciones',
    icon: Gift,
    iconContainerClass: 'liquid-glass-icon',
    iconColorClass: 'text-[#9333EA]',
    badgeClass: 'bg-purple-50 text-[#9333EA] border border-purple-200/80',
    accentTextClass: 'text-[#9333EA]',
    activeTabClass: 'bg-purple-50 text-[#9333EA] border-purple-300',
  },
];

export const ALL_ORIGEN_TAB_META = {
  id: 'todos' as const,
  label: 'Todos',
  icon: ClipboardList,
  iconContainerClass: 'liquid-glass-icon',
  iconColorClass: 'text-[#475569]',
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
