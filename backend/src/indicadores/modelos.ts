export const ESTADOS_INDICADOR = ["Cumplido", "En riesgo", "No cumplido", "Pendiente"] as const;
export type EstadoIndicador = (typeof ESTADOS_INDICADOR)[number];

export const ORIGENES_INDICADOR = ["Manual", "EDT"] as const;
export type OrigenIndicador = (typeof ORIGENES_INDICADOR)[number];

/** En modo EDT el cumplimiento se calcula al leer desde las actividades vinculadas o la fase. */
export const CAMPOS_INDICADOR = `
  id, nombre, meta, avance,
  CASE WHEN origen = 'EDT' AND edt_fase_id IS NOT NULL THEN
    COALESCE((
      SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE a.estado = 'Completado') / NULLIF(COUNT(*), 0))::int
        FROM edt_actividades a
       WHERE a.no_aplica = false
         AND CASE
           WHEN EXISTS (
             SELECT 1 FROM indicadores_actividades ia WHERE ia.indicador_id = indicadores.id
           ) THEN a.id IN (
             SELECT ia.actividad_id FROM indicadores_actividades ia WHERE ia.indicador_id = indicadores.id
           )
           ELSE a.fase_id = indicadores.edt_fase_id
         END
    ), 0)
  ELSE cumplimiento END AS cumplimiento,
  estado, responsable, fecha, proyecto_id AS "proyectoId",
  origen, edt_fase_id AS "edtFaseId",
  (SELECT f.nombre FROM edt_fases f WHERE f.id = indicadores.edt_fase_id) AS "edtFaseNombre",
  ARRAY(
    SELECT ia.actividad_id FROM indicadores_actividades ia WHERE ia.indicador_id = indicadores.id
  ) AS "edtActividadesIds"
`;

export type FilaIndicador = {
  id: string;
  nombre: string;
  meta: string;
  avance: string;
  cumplimiento: number;
  estado: EstadoIndicador;
  responsable: string;
  fecha: string;
  proyectoId: string;
  origen: OrigenIndicador;
  edtFaseId: string | null;
  edtFaseNombre: string | null;
  edtActividadesIds: string[];
};

export type NuevoIndicador = {
  proyectoId: string;
  nombre: string;
  meta: string;
  avance: string;
  cumplimiento: number;
  estado: EstadoIndicador;
  responsable: string;
  fecha: string;
  origen: OrigenIndicador;
  edtFaseId: string | null;
  actividadesIds: string[];
};

export type CambiosIndicador = Partial<
  Pick<NuevoIndicador, "nombre" | "meta" | "avance" | "cumplimiento" | "estado" | "responsable" | "fecha" | "origen" | "edtFaseId" | "actividadesIds">
>;

export const ACCIONES_AUDITORIA = {
  crear: "Creación",
  editar: "Edición",
  eliminar: "Eliminación",
} as const;
