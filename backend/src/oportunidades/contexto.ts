import { OportunidadesRepositorio } from "./repositorio.js";
import type { Oportunidad } from "./modelos.js";

export const pesosCOP = (valor: number | null | undefined) =>
  `$${Math.round(Number(valor ?? 0)).toLocaleString("es-CO")}`;

export function fechaCorta(iso: string | null): string {
  if (!iso) return "sin fecha";
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function lineaOportunidad(o: Oportunidad): string {
  return (
    `- ${o.referencia || o.id} · ${o.entidad} (${o.ciudad}, ${o.departamento}) | ${o.tipoContrato} · ${o.modalidad} | ` +
    `precio base ${pesosCOP(o.precioBase)} | cierre ${fechaCorta(o.fechaCierre)} | estado: ${o.estado} | ` +
    `decisión: ${o.decision}${o.iaPuntaje !== null ? ` | puntaje IA ${o.iaPuntaje}` : ""} | objeto: ${o.objeto.slice(0, 220)}`
  );
}

/** Resumen de las oportunidades SECOP abiertas para el asistente de IA. */
export async function contextoOportunidades(repo = new OportunidadesRepositorio()): Promise<string> {
  const { oportunidades, total } = await repo.listar({ estado: "abiertas", pagina: 1 });
  if (!total) return "OPORTUNIDADES SECOP II ABIERTAS: ninguna registrada todavía.";
  return `OPORTUNIDADES SECOP II ABIERTAS (${total}, se listan ${oportunidades.length}):\n${oportunidades
    .map(lineaOportunidad)
    .join("\n")}`;
}
