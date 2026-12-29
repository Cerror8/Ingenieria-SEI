import { registrarAuditoria } from "../audit.js";
import { puede } from "../auth/permisos.js";
import type { UsuarioSesion } from "../auth/session.js";
import { HttpError } from "../http.js";
import { completarIA, iaConfigurada, iaPermitida } from "../ia/cliente.js";
import { buscarProcesosSecop } from "../lib/secop.js";
import { lineaOportunidad, pesosCOP } from "./contexto.js";
import { avisarNuevasOportunidades, enviarResumenDiario } from "./correos.js";
import {
  analisisIASchema,
  TAMANO_PAGINA,
  type ConfiguracionOportunidades,
  type FiltrosListado,
  type Oportunidad,
} from "./modelos.js";
import { OportunidadesRepositorio } from "./repositorio.js";

/**
 * datos.gov.co carga los procesos con uno o dos días de retraso respecto a su fecha de publicación,
 * así que cada revisión vuelve a mirar una ventana móvil (4 días por defecto) en lugar de "desde la
 * última corrida". Los repetidos se actualizan sin volver a avisar. La primera revisión mira 7 días.
 */
const DIA_MS = 24 * 60 * 60 * 1000;
const VENTANA_INICIAL_MS = 7 * DIA_MS;
const VENTANA_MOVIL_MS = Number(process.env.OPORTUNIDADES_VENTANA_DIAS ?? 4) * DIA_MS;
/** Cuántos procesos nuevos califica Claude automáticamente en cada corrida (controla el costo). */
const ANALISIS_AUTOMATICOS = Number(process.env.OPORTUNIDADES_IA_POR_CORRIDA ?? 3);
/** La función de Vercel se corta a los 60 s: los análisis automáticos paran pasados 30 s. */
const PRESUPUESTO_IA_MS = 30_000;

const INSTRUCCIONES_ANALISIS = `Eres Claude, analista de licitaciones de SE Ingeniería SAS, una firma de ingeniería civil de Pasto (Nariño, Colombia)
que ejecuta contratos de obra, consultoría, interventoría de obra e interventoría de consultoría.
Evalúa si a la firma le conviene presentarse al proceso de SECOP II que se te entrega.
Considera: afinidad con ingeniería civil, cercanía a Pasto/Nariño (logística y costos), tamaño del presupuesto,
modalidad (mínima cuantía y selección abreviada suelen tener menos competencia; licitación pública exige más experiencia),
plazo restante para ofertar y riesgos típicos (acceso a zonas rurales, clima, orden público, anticipo, experiencia exigida).
No inventes datos que no estén en el texto; si falta información, dilo en los riesgos.
Responde SOLO con JSON válido, sin texto adicional:
{"puntaje":0-100,"resumen":"2-3 frases","fortalezas":["…"],"riesgos":["…"],"requisitosClave":["…"],"recomendacion":"Ofertar|Evaluar|No ofertar"}`;

function extraerJson(texto: string): unknown {
  const limpio = texto.replace(/```(?:json)?/gi, "").trim();
  const inicio = limpio.indexOf("{");
  const fin = limpio.lastIndexOf("}");
  if (inicio < 0 || fin <= inicio) throw new HttpError(502, "La IA no devolvió un resultado legible.");
  try {
    return JSON.parse(limpio.slice(inicio, fin + 1));
  } catch {
    throw new HttpError(502, "La IA devolvió un JSON incompleto.");
  }
}

function soloAdmin(usuario: UsuarioSesion) {
  if (!puede(usuario, "secop")) throw new HttpError(403, "Solo un administrador o licitador puede hacer esta acción.");
}

export class OportunidadesServicio {
  constructor(private readonly repo: OportunidadesRepositorio = new OportunidadesRepositorio()) {}

  async listar(usuario: UsuarioSesion, filtros: FiltrosListado) {
    const [{ oportunidades, total }, resumen, valores, config] = await Promise.all([
      this.repo.listar(filtros),
      this.repo.resumen(),
      this.repo.valoresFiltro(),
      this.repo.configuracion(),
    ]);
    // El análisis de IA es, por ahora, información solo para administradores.
    const verIA = iaPermitida(usuario.rol);
    return {
      oportunidades: verIA
        ? oportunidades
        : oportunidades.map((o) => ({ ...o, iaPuntaje: null, iaAnalisis: null, iaEn: null })),
      total,
      pagina: filtros.pagina,
      tamanoPagina: TAMANO_PAGINA,
      resumen,
      valoresFiltro: valores,
      ultimaSincronizacion: config.ultimaSincronizacion,
      ia: { disponible: verIA && iaConfigurada() },
    };
  }

  async avisos(usuario: UsuarioSesion) {
    const visto = await this.repo.vistoEn(usuario.id);
    const desde = visto ?? new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const nuevas = await this.repo.nuevasAbiertasDesde(desde, 20);
    return {
      total: nuevas.length,
      oportunidades: nuevas.slice(0, 6).map((o) => ({
        id: o.id,
        objeto: o.objeto,
        entidad: o.entidad,
        ciudad: o.ciudad,
        tipoContrato: o.tipoContrato,
        precioBase: o.precioBase,
        fechaCierre: o.fechaCierre,
      })),
    };
  }

  async marcarVisto(usuario: UsuarioSesion) {
    await this.repo.marcarVisto(usuario.id);
    return { ok: true };
  }

  async configuracion(usuario: UsuarioSesion) {
    soloAdmin(usuario);
    return { configuracion: await this.repo.configuracion() };
  }

  async guardarConfiguracion(usuario: UsuarioSesion, config: ConfiguracionOportunidades) {
    soloAdmin(usuario);
    if (!config.tipos.length && !config.palabrasClave.length) {
      throw new HttpError(400, "Elige al menos un tipo de contrato o una palabra clave.");
    }
    await this.repo.guardarConfiguracion(config, usuario.nombre);
    await registrarAuditoria({
      usuario: usuario.nombre,
      accion: "Configuró filtros",
      entidad: "Oportunidades SECOP",
      registro: "Filtros",
      nuevo: `${config.tipos.join(", ")} · ${config.departamentos.join(", ")}`,
    }).catch(() => {});
    return { configuracion: await this.repo.configuracion() };
  }

  async decidir(usuario: UsuarioSesion, id: string, decision: Oportunidad["decision"], nota?: string) {
    soloAdmin(usuario);
    const previa = await this.repo.obtener(id);
    if (!previa) throw new HttpError(404, "Proceso no encontrado");
    await this.repo.decidir(id, decision, nota, usuario.nombre);
    await registrarAuditoria({
      usuario: usuario.nombre,
      accion: "Decisión de oferta",
      entidad: "Oportunidades SECOP",
      registro: previa.referencia || id,
      previo: previa.decision,
      nuevo: decision,
    }).catch(() => {});
    return { oportunidad: await this.repo.obtener(id) };
  }

  /** Califica un proceso con Claude. Solo administradores (o todos si IA_PARA_TODOS=true). */
  async analizar(usuario: UsuarioSesion, id: string) {
    if (!iaPermitida(usuario.rol)) throw new HttpError(403, "Por ahora la IA está disponible solo para administradores.");
    const oportunidad = await this.repo.obtener(id);
    if (!oportunidad) throw new HttpError(404, "Proceso no encontrado");
    await this.analizarYGuardar(oportunidad);
    await registrarAuditoria({
      usuario: usuario.nombre,
      accion: "Análisis IA",
      entidad: "Oportunidades SECOP",
      registro: oportunidad.referencia || id,
    }).catch(() => {});
    return { oportunidad: await this.repo.obtener(id) };
  }

  private async analizarYGuardar(o: Oportunidad) {
    const ficha = [
      lineaOportunidad(o),
      `Descripción completa: ${o.descripcion.slice(0, 4000) || "sin descripción"}`,
      `Duración: ${o.duracion || "sin dato"} · Precio base: ${pesosCOP(o.precioBase)}`,
      `Fecha de hoy: ${new Date().toISOString().slice(0, 10)}`,
    ].join("\n");
    const { texto, modelo } = await completarIA(
      [
        { role: "system", content: INSTRUCCIONES_ANALISIS },
        { role: "user", content: ficha },
      ],
      { maxTokens: 900, temperatura: 0.2 },
    );
    const analisis = analisisIASchema.parse(extraerJson(texto));
    await this.repo.guardarAnalisis(o.id, analisis, modelo);
  }

  /** Descarga procesos nuevos de SECOP II y los guarda. Usado por el cron y por el botón del administrador. */
  async sincronizar() {
    const config = await this.repo.configuracion();
    const ahora = new Date();
    const desde = new Date(ahora.getTime() - (config.ultimaSincronizacion ? VENTANA_MOVIL_MS : VENTANA_INICIAL_MS));

    const procesos = await buscarProcesosSecop(config, desde);
    const nuevosIds = await this.repo.guardarProcesos(procesos);
    const resultado = { revisados: procesos.length, nuevos: nuevosIds.length, desde: desde.toISOString() };
    await this.repo.registrarSincronizacion(ahora, resultado);
    console.log(`[oportunidades] ${procesos.length} revisados · ${nuevosIds.length} nuevos`);
    return { ...resultado, nuevosIds, primera: !config.ultimaSincronizacion };
  }

  async sincronizarManual(usuario: UsuarioSesion) {
    soloAdmin(usuario);
    const { nuevosIds: _ids, primera: _primera, ...resultado } = await this.sincronizar();
    return { ok: true, ...resultado };
  }

  /** Corrida programada (cada 2 horas): sincroniza, califica con IA unos pocos y avisa por correo. */
  async corridaProgramada(opciones: { avisar: boolean }) {
    const inicio = Date.now();
    const sincronizacion = await this.sincronizar();

    let analizados = 0;
    if (iaConfigurada() && ANALISIS_AUTOMATICOS > 0) {
      for (const o of await this.repo.sinAnalizarRecientes(ANALISIS_AUTOMATICOS)) {
        if (Date.now() - inicio > PRESUPUESTO_IA_MS) break;
        try {
          await this.analizarYGuardar(o);
          analizados += 1;
        } catch (error) {
          console.error("[oportunidades] análisis IA falló:", error instanceof Error ? error.message : error);
          break;
        }
      }
    }

    let correos = 0;
    // La primera revisión trae una semana completa: no se envía como "nuevos" por correo.
    if (opciones.avisar && !sincronizacion.primera && sincronizacion.nuevosIds.length) {
      const nuevas = (await this.repo.porIds(sincronizacion.nuevosIds)).filter(
        (o) => o.abierta && o.decision !== "Descartada",
      );
      if (nuevas.length) {
        const usuarios = await this.repo.usuariosActivos();
        // El puntaje de IA solo viaja en los correos de quienes pueden verlo.
        const conIA = usuarios.filter((u) => iaPermitida(u.rol));
        const sinIA = usuarios.filter((u) => !iaPermitida(u.rol));
        const recargadas = await this.repo.porIds(nuevas.map((o) => o.id));
        correos += await avisarNuevasOportunidades(conIA, recargadas);
        correos += await avisarNuevasOportunidades(
          sinIA,
          recargadas.map((o) => ({ ...o, iaPuntaje: null })),
        );
      }
    }

    return {
      ok: true,
      revisados: sincronizacion.revisados,
      nuevos: sincronizacion.nuevos,
      analizadosIA: analizados,
      correosEnviados: correos,
    };
  }

  /** Resumen de las 6:30 a. m. para cada usuario activo. */
  async resumenDiario() {
    try {
      await this.sincronizar();
    } catch (error) {
      console.error("[oportunidades] sincronización previa al resumen falló:", error instanceof Error ? error.message : error);
    }
    const desde = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [nuevas, cierran, usuarios] = await Promise.all([
      this.repo.nuevasAbiertasDesde(desde, 30),
      this.repo.cierranPronto(3, 15),
      this.repo.usuariosActivos(),
    ]);

    let enviados = 0;
    for (const u of usuarios) {
      const agenda = await this.repo.agendaDeHoy(u.id);
      const ocultarIA = (lista: Oportunidad[]) =>
        iaPermitida(u.rol) ? lista : lista.map((o) => ({ ...o, iaPuntaje: null }));
      const ok = await enviarResumenDiario({
        nombre: u.nombre,
        email: u.email,
        nuevas: ocultarIA(nuevas),
        cierranPronto: ocultarIA(cierran),
        eventos: agenda.eventos,
        tareas: agenda.tareas,
      });
      if (ok) enviados += 1;
    }
    console.log(`[oportunidades] resumen diario · ${usuarios.length} usuarios · ${enviados} correos`);
    return { ok: true, usuarios: usuarios.length, correosEnviados: enviados, nuevas: nuevas.length };
  }
}
