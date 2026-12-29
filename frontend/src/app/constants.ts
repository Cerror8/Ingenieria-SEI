import {
  Activity, BookOpen, Briefcase, Calculator, ClipboardList, DollarSign, FileText,
  FolderArchive, FolderOpen, LayoutDashboard, Radar, SquareKanban, Target, Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { IndicatorStatus, ProjectStatus } from "./types";

export const STATUS_CFG: Record<ProjectStatus, { bg: string; text: string; dot: string }> = {
  "En formulación": { bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-400" },
  "En ejecución":   { bg: "bg-orange-50",text: "text-orange-700",dot: "bg-orange-500"},
  "En ejecución, prorrogado en tiempo": { bg: "bg-amber-50", text: "text-amber-800", dot: "bg-amber-500" },
  "En ejecución, adición presupuestal": { bg: "bg-blue-50", text: "text-blue-800", dot: "bg-blue-500" },
  "En ejecución, modificado": { bg: "bg-violet-50", text: "text-violet-800", dot: "bg-violet-500" },
  "Suspendido":     { bg: "bg-slate-100",text: "text-slate-600", dot: "bg-slate-400" },
  "Finalizado":     { bg: "bg-green-50", text: "text-green-700", dot: "bg-green-500" },
  "Cerrado":        { bg: "bg-gray-100", text: "text-gray-600",  dot: "bg-gray-400"  },
};

export const IND_CFG: Record<IndicatorStatus, { bg: string; text: string; bar: string }> = {
  "Cumplido":    { bg: "bg-green-50",  text: "text-green-700",  bar: "bg-green-500" },
  "En riesgo":   { bg: "bg-amber-50",  text: "text-amber-700",  bar: "bg-amber-500" },
  "No cumplido": { bg: "bg-red-50",    text: "text-red-700",    bar: "bg-red-500"   },
  "Pendiente":   { bg: "bg-gray-100",  text: "text-gray-600",   bar: "bg-gray-400"  },
};

export const ACT_STATUS_CFG = {
  "Completada": { bg: "bg-green-50", text: "text-green-700" },
  "En curso":   { bg: "bg-orange-50",  text: "text-orange-700" },
  "Pendiente":  { bg: "bg-gray-100", text: "text-gray-600" },
  "Retrasada":  { bg: "bg-red-50",   text: "text-red-700"  },
};

export const GANTT_MONTHS = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];

export type NavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  adminOnly?: boolean;
  /** Solo para roles con este permiso (p. ej. "finanzas": administrador, licitador, contador y usuario). */
  permiso?: "finanzas";
};

export type NavGroup = {
  id: string;
  label: string;
  icon: LucideIcon;
  children: NavItem[];
};

export type NavEntry = ({ type: "item" } & NavItem) | ({ type: "group" } & NavGroup);

// Módulo Antecedentes en pausa: se oculta del menú y de las pestañas del
// proyecto, pero la vista y su API siguen disponibles para reactivarlo.
export const ANTECEDENTES_VISIBLE = false;

export const NAV_ENTRIES: NavEntry[] = [
  { type: "item", id: "dashboard", label: "Resumen proyectos", icon: LayoutDashboard },
  { type: "item", id: "tableros",  label: "Tareas generales", icon: SquareKanban  },
  { type: "item", id: "contabilidad", label: "Contabilidad", icon: Calculator, permiso: "finanzas" },
  { type: "item", id: "licitaciones", label: "Carpetas y licitaciones", icon: FolderArchive, adminOnly: true },
  { type: "item", id: "oportunidades", label: "Oportunidades SECOP", icon: Radar, adminOnly: true },
  {
    type: "group",
    id: "projects",
    label: "Área proyectos",
    icon: Briefcase,
    children: [
      { id: "projects",     label: "Ver proyectos", icon: Briefcase  },
      { id: "seguimiento",  label: "Seguimiento",   icon: Activity   },
      { id: "presupuesto", label: "Presupuesto",   icon: DollarSign },
      ...(ANTECEDENTES_VISIBLE
        ? [{ id: "antecedentes", label: "Antecedentes", icon: BookOpen }]
        : []),
      { id: "indicadores",  label: "Indicadores",   icon: Target     },
      { id: "informes",     label: "Informes",      icon: FileText   },
      { id: "documentos",   label: "Documentos",    icon: FolderOpen },
    ],
  },
  { type: "item", id: "formatos", label: "Formatos", icon: ClipboardList },
  { type: "item", id: "usuarios", label: "Usuarios", icon: Users, adminOnly: true },
];

// Menú de un usuario externo: solo sus proyectos asignados.
export const NAV_EXTERNO: NavEntry[] = [
  { type: "item", id: "projects", label: "Mis proyectos", icon: Briefcase },
  { type: "item", id: "formatos", label: "Formatos", icon: ClipboardList },
];

export const PROJ_TABS = [
  { id: "resumen",      label: "Resumen"            },
  { id: "seguimiento",  label: "Seguimiento"        },
  { id: "edt",          label: "EDT"                },
  { id: "gantt",        label: "Gantt"              },
  { id: "presupuesto",  label: "Presupuesto"        },
  { id: "documentos",   label: "Documentos"         },
  ...(ANTECEDENTES_VISIBLE ? [{ id: "antecedentes", label: "Antecedentes" }] : []),
  { id: "informes",     label: "Informes"           },
  { id: "auditoria",    label: "Auditoría"          },
];
