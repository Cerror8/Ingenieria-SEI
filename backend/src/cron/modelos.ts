import type { RecordatorioEdt, RecordatorioTarea } from "../lib/correo.js";

export type FilaRecordatorio = RecordatorioTarea & {
  usuarioId: string;
  email: string;
  nombre: string;
  telefono: string | null;
  whatsappOptIn: boolean;
  edtActividadId: string | null;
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

export type FilaRecordatorioEdt = {
  actividad: string;
  proyecto: string;
  fase: string;
  responsable: string;
  responsableId: string | null;
  email: string | null;
  nombre: string | null;
  estado: string;
  fecha: string;
  diasRestantes: number;
  prioridad: string;
};

export type GrupoRecordatorioEdt = {
  nombre: string;
  email: string;
  actividades: RecordatorioEdt[];
};

const comoRecordatorioEdt = (fila: FilaRecordatorioEdt): RecordatorioEdt => ({
  actividad: fila.actividad,
  proyecto: fila.proyecto,
  fase: fila.fase,
  responsable: fila.responsable,
  fecha: fila.fecha,
  diasRestantes: fila.diasRestantes,
  estado: fila.estado,
  prioridad: fila.prioridad,
});

/** Un digest por responsable y uno consolidado por administrador, sin duplicar correos. */
export function agruparRecordatoriosEdt(
  filas: FilaRecordatorioEdt[],
  admins: Array<{ nombre: string; email: string }>,
): GrupoRecordatorioEdt[] {
  if (!filas.length) return [];

  const grupos = new Map<string, GrupoRecordatorioEdt>();
  const todas = filas.map(comoRecordatorioEdt);

  for (const fila of filas) {
    if (!fila.email) continue;
    const email = fila.email.toLowerCase();
    const grupo = grupos.get(email) ?? {
      nombre: fila.nombre ?? fila.responsable,
      email,
      actividades: [],
    };
    grupo.actividades.push(comoRecordatorioEdt(fila));
    grupos.set(email, grupo);
  }

  for (const admin of admins) {
    grupos.set(admin.email.toLowerCase(), {
      nombre: admin.nombre,
      email: admin.email.toLowerCase(),
      actividades: todas,
    });
  }

  return [...grupos.values()];
}
