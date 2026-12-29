import type { ViewType } from "../types";

/** Cada vista simple tiene su segmento de URL; el panel principal vive en "/". */
const SEGMENTOS: Partial<Record<ViewType, string>> = {
  dashboard: "",
  projects: "proyectos",
  antecedentes: "antecedentes",
  informes: "informes",
  documentos: "documentos",
  seguimiento: "seguimiento",
  presupuesto: "presupuesto",
  tableros: "tareas",
  licitaciones: "carpetas-licitaciones",
  contabilidad: "contabilidad",
  "mi-tablero": "mi-tablero",
  calendario: "calendario",
  formatos: "formatos",
  usuarios: "usuarios",
  indicadores: "indicadores",
  oportunidades: "oportunidades",
  perfil: "perfil",
};

const VISTA_DE_SEGMENTO = new Map(
  Object.entries(SEGMENTOS).map(([vista, segmento]) => [segmento, vista as ViewType]),
);

export function rutaDeVista(vista: ViewType, proyectoId?: string | null, pestana?: string): string {
  if (vista === "create-project") return "/proyectos/nuevo";
  if ((vista === "edit-project" || vista === "project-detail") && proyectoId) {
    const base = `/proyectos/${encodeURIComponent(proyectoId)}`;
    if (vista === "edit-project") return `${base}/editar`;
    return pestana && pestana !== "resumen" ? `${base}/${encodeURIComponent(pestana)}` : base;
  }
  const segmento = SEGMENTOS[vista];
  return segmento === undefined || segmento === "" ? "/" : `/${segmento}`;
}

export function vistaDeRuta(pathname: string): {
  view: ViewType;
  proyectoId: string | null;
  pestana: string;
} {
  const partes = pathname.split("/").filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });

  if (partes[0] === "proyectos" && partes[1]) {
    if (partes[1] === "nuevo") return { view: "create-project", proyectoId: null, pestana: "resumen" };
    if (partes[2] === "editar") return { view: "edit-project", proyectoId: partes[1], pestana: "resumen" };
    return { view: "project-detail", proyectoId: partes[1], pestana: partes[2] || "resumen" };
  }

  const vista = VISTA_DE_SEGMENTO.get(partes[0] ?? "") ?? "dashboard";
  return { view: vista, proyectoId: null, pestana: "resumen" };
}
