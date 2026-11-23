import type { RecordatorioTarea } from "../lib/correo.js";

export type FilaRecordatorio = RecordatorioTarea & {
  usuarioId: string;
  email: string;
  nombre: string;
  telefono: string | null;
  whatsappOptIn: boolean;
};

export type GrupoRecordatorio = {
  nombre: string;
  email: string;
  telefono: string | null;
  tareas: RecordatorioTarea[];
};

/** Agrupa las tareas con fecha por responsable; el teléfono solo viaja con opt-in de WhatsApp. */
export function agruparRecordatorios(filas: FilaRecordatorio[]): GrupoRecordatorio[] {
  const grupos = new Map<string, GrupoRecordatorio>();
  for (const fila of filas) {
    const grupo = grupos.get(fila.usuarioId) ?? {
      nombre: fila.nombre,
      email: fila.email,
      telefono: fila.whatsappOptIn ? fila.telefono : null,
      tareas: [],
    };
    grupo.tareas.push({
      titulo: fila.titulo,
      tablero: fila.tablero,
      proyecto: fila.proyecto,
      fechaLimite: fila.fechaLimite,
      diasRestantes: fila.diasRestantes,
      prioridad: fila.prioridad,
    });
    grupos.set(fila.usuarioId, grupo);
  }
  return [...grupos.values()];
}
