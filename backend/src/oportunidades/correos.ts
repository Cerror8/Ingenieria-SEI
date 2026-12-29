import { correoConfigurado, enlaceApp, enviarCorreo, plantilla } from "../lib/correo.js";
import { fechaCorta, pesosCOP } from "./contexto.js";
import type { Oportunidad } from "./modelos.js";

type Destinatario = { nombre: string; email: string };

const RUTA_MODULO = "/oportunidades";

function detalleOportunidad(o: Oportunidad) {
  return {
    etiqueta: `${o.tipoContrato || "Proceso"} · ${o.ciudad || o.departamento}`,
    valor: `${o.objeto.slice(0, 180)} — ${o.entidad} · ${pesosCOP(o.precioBase)} · cierra ${fechaCorta(o.fechaCierre)}${
      o.iaPuntaje !== null ? ` · puntaje IA ${o.iaPuntaje}` : ""
    }`,
  };
}

function textoOportunidad(o: Oportunidad): string {
  return `• ${o.objeto.slice(0, 180)}\n  ${o.entidad} (${o.ciudad}, ${o.departamento}) · ${o.tipoContrato} · ${pesosCOP(
    o.precioBase,
  )} · cierra ${fechaCorta(o.fechaCierre)}\n  ${o.url}`;
}

/** Aviso de procesos nuevos (corrida cada 2 horas). Devuelve cuántos correos salieron. */
export async function avisarNuevasOportunidades(
  destinatarios: Destinatario[],
  nuevas: Oportunidad[],
): Promise<number> {
  if (!correoConfigurado() || !nuevas.length) return 0;
  const lista = nuevas.slice(0, 15);
  let enviados = 0;
  for (const d of destinatarios) {
    const ok = await enviarCorreo({
      para: d.email,
      asunto:
        nuevas.length === 1
          ? `SECOP: nuevo proceso · ${nuevas[0].objeto.slice(0, 70)}`
          : `SECOP: ${nuevas.length} procesos nuevos de ingeniería`,
      texto: `Hola ${d.nombre}, hay ${nuevas.length} proceso(s) nuevo(s) en SECOP II que cumplen los filtros de la empresa:\n\n${lista
        .map(textoOportunidad)
        .join("\n\n")}\n\nRevísalos en ${enlaceApp(RUTA_MODULO)}`,
      html: plantilla({
        titulo: nuevas.length === 1 ? "Nuevo proceso en SECOP II" : `${nuevas.length} procesos nuevos en SECOP II`,
        intro: `Hola ${d.nombre}, estos procesos de obra, interventoría o consultoría se publicaron recientemente y cumplen los filtros de la empresa.`,
        detalles: lista.map(detalleOportunidad),
        cta: { texto: "Ver oportunidades", url: enlaceApp(RUTA_MODULO) },
        nota:
          nuevas.length > lista.length
            ? `Se muestran ${lista.length} de ${nuevas.length}. El resto está en el módulo Oportunidades SECOP.`
            : undefined,
      }),
    });
    if (ok) enviados += 1;
  }
  return enviados;
}

export type ResumenDiarioUsuario = {
  nombre: string;
  email: string;
  nuevas: Oportunidad[];
  cierranPronto: Oportunidad[];
  eventos: Array<{ titulo: string; fechaInicio: string; todoElDia: boolean }>;
  tareas: Array<{ titulo: string; fechaLimite: string; diasRestantes: number }>;
};

function horaEvento(e: { fechaInicio: string; todoElDia: boolean }): string {
  if (e.todoElDia) return "Todo el día";
  return new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" }).format(
    new Date(e.fechaInicio),
  );
}

/** Resumen de la mañana: procesos nuevos, cierres próximos, agenda y tareas del día. */
export async function enviarResumenDiario(datos: ResumenDiarioUsuario): Promise<boolean> {
  if (!correoConfigurado()) return false;

  const detalles = [
    ...datos.nuevas.slice(0, 12).map((o) => ({ ...detalleOportunidad(o), etiqueta: `Nuevo · ${detalleOportunidad(o).etiqueta}` })),
    ...datos.cierranPronto.slice(0, 8).map((o) => ({ ...detalleOportunidad(o), etiqueta: "Cierra pronto" })),
    ...datos.eventos.map((e) => ({ etiqueta: `Agenda · ${horaEvento(e)}`, valor: e.titulo })),
    ...datos.tareas.map((t) => ({
      etiqueta: t.diasRestantes < 0 ? `Tarea vencida (${Math.abs(t.diasRestantes)} d)` : "Tarea vence hoy",
      valor: t.titulo,
    })),
  ];

  const partes = [
    `${datos.nuevas.length} proceso(s) nuevo(s) en SECOP II`,
    `${datos.cierranPronto.length} por cerrar en 3 días`,
    `${datos.eventos.length} evento(s) en tu agenda`,
    `${datos.tareas.length} tarea(s) para hoy o vencidas`,
  ];

  const texto = [
    `Buenos días ${datos.nombre}. Tu resumen de hoy: ${partes.join(", ")}.`,
    datos.nuevas.length ? `\nNUEVOS EN SECOP II\n${datos.nuevas.slice(0, 12).map(textoOportunidad).join("\n\n")}` : "",
    datos.cierranPronto.length
      ? `\nCIERRAN PRONTO\n${datos.cierranPronto.slice(0, 8).map(textoOportunidad).join("\n\n")}`
      : "",
    datos.eventos.length ? `\nAGENDA\n${datos.eventos.map((e) => `• ${horaEvento(e)} — ${e.titulo}`).join("\n")}` : "",
    datos.tareas.length ? `\nTAREAS\n${datos.tareas.map((t) => `• ${t.titulo}`).join("\n")}` : "",
    `\nAbre SE Ingeniería SAS: ${enlaceApp(RUTA_MODULO)}`,
  ]
    .filter(Boolean)
    .join("\n");

  return enviarCorreo({
    para: datos.email,
    asunto: `Resumen del día · ${datos.nuevas.length} nuevos en SECOP · ${datos.tareas.length} tareas`,
    texto,
    html: plantilla({
      titulo: "Tu resumen de la mañana",
      intro: `Buenos días ${datos.nombre}. Hoy tienes: ${partes.join(", ")}.`,
      detalles,
      cta: { texto: "Abrir SE Ingeniería SAS", url: enlaceApp(RUTA_MODULO) },
    }),
  });
}
