import { pool, type Db } from "../db.js";

type Consulta = Db | typeof pool;

// Un adjunto de una tarea vinculada al EDT es evidencia de su actividad. Se
// registra como documento espejo (mismo archivo, sin copiarlo) para que cuente
// en el avance y se vea en la pestaña EDT. La ruta conserva la subcarpeta real
// donde se guardó el adjunto.
const INSERTAR_ESPEJO = `
  INSERT INTO documentos
    (id, nombre, tipo, carpeta, version, fecha, usuario, estado, proyecto_id,
     archivo_nombre, archivo_ruta, archivo_mime, archivo_tamano, fecha_documento,
     edt_actividad_id, adjunto_tarea_id)
  SELECT gen_random_uuid()::text, a.nombre, 'Evidencias', NULL, 'v1.0',
         (now() AT TIME ZONE 'America/Bogota')::date,
         COALESCE(u.nombre, 'Sistema'),
         CASE WHEN t.columna = 'completado'
                   OR EXISTS (
                     SELECT 1 FROM edt_actividades e
                      WHERE e.id = t.edt_actividad_id AND e.estado = 'Completado'
                   )
              THEN 'Aprobado' ELSE 'En revisión' END,
         t.proyecto_id,
         a.nombre,
         CASE WHEN a.ruta LIKE 'blob:%' THEN a.ruta ELSE 'tareas/' || a.ruta END,
         a.mime, a.tamano, (now() AT TIME ZONE 'America/Bogota')::date,
         t.edt_actividad_id, a.id
    FROM adjuntos_tarea a
    JOIN tareas_tablero t ON t.id = a.tarea_id
    LEFT JOIN usuarios u ON u.id = a.usuario_id
   WHERE t.edt_actividad_id IS NOT NULL
     AND t.proyecto_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM documentos d WHERE d.adjunto_tarea_id = a.id)
`;

// Reubica las evidencias ya creadas y crea las que falten. Se usa al subir un
// adjunto, al cambiar el vínculo EDT de la tarea y en el backfill de arranque.
export async function registrarDocumentosDeAdjuntos(db: Consulta, tareaId: string): Promise<void> {
  await db.query(
    `UPDATE documentos d
        SET edt_actividad_id = t.edt_actividad_id
       FROM adjuntos_tarea a
       JOIN tareas_tablero t ON t.id = a.tarea_id
      WHERE d.adjunto_tarea_id = a.id
        AND a.tarea_id = $1
        AND d.edt_actividad_id IS DISTINCT FROM t.edt_actividad_id`,
    [tareaId],
  );
  await db.query(`${INSERTAR_ESPEJO} AND a.tarea_id = $1`, [tareaId]);
}

// Evidencias subidas antes de existir el espejo: se registran sin volver a cargar.
export async function registrarDocumentosDeAdjuntosDeTodo(): Promise<number> {
  const { rowCount } = await pool.query(INSERTAR_ESPEJO);
  return rowCount ?? 0;
}

// Integra las evidencias del tablero general que aún no estén en el EDT del
// proyecto; se lanza desde "Sincronizar respuestas".
export async function registrarDocumentosDeAdjuntosDeProyecto(
  proyectoId: string,
): Promise<number> {
  const { rowCount } = await pool.query(`${INSERTAR_ESPEJO} AND t.proyecto_id = $1`, [proyectoId]);
  return rowCount ?? 0;
}

export async function aprobarDocumentosDeTarea(db: Consulta, tareaId: string): Promise<void> {
  await db.query(
    `UPDATE documentos
        SET estado = 'Aprobado', actualizado_en = now()
      WHERE estado = 'En revisión'
        AND adjunto_tarea_id IN (SELECT id FROM adjuntos_tarea WHERE tarea_id = $1)`,
    [tareaId],
  );
}

// Las evidencias de una actividad completada ya cumplieron su ciclo: se
// aprueban aunque se hayan cargado después de cerrarla. Cubre tareas movidas a
// "completado", checklist y cualquier cambio de estado del EDT.
export async function aprobarDocumentosDeActividadesCompletadas(
  db: Consulta,
  proyectoId?: string,
): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE documentos d
        SET estado = 'Aprobado', actualizado_en = now()
       FROM edt_actividades a
      WHERE d.edt_actividad_id = a.id
        AND a.estado = 'Completado'
        AND d.estado = 'En revisión'
        ${proyectoId ? "AND a.proyecto_id = $1" : ""}`,
    proyectoId ? [proyectoId] : [],
  );
  return rowCount ?? 0;
}
