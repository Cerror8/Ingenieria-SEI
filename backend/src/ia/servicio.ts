import type { UsuarioSesion } from "../auth/session.js";
import { asegurarAccesoProyecto, proyectosAsignados } from "../auth/permisos.js";
import { registrarAuditoria } from "../audit.js";
import { completarIA, configuracionIA, iaConfigurada, iaPermitida, type MensajeIA } from "./cliente.js";
import { contextoOportunidades } from "../oportunidades/contexto.js";
import { contextoGeneral, contextoProyecto } from "./contexto.js";
import { z } from "zod";
import { HttpError } from "../http.js";
import type {
  DatosBorradorInforme,
  DatosChatIA,
  DatosExtraerApu,
  DatosLlenarFormato,
  DatosRevisarFormato,
} from "./modelos.js";

const esExterno = (u: { rol: string }) => u.rol === "externo";

const normalizarClave = (texto: string) =>
  texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const observacionIA = z.object({
  fila: z.coerce.number().int().min(0).max(10_000).nullish(),
  campo: z.coerce.string().max(120).nullish(),
  nivel: z.enum(["alta", "media", "baja"]).catch("media"),
  mensaje: z.coerce.string().trim().min(1).max(600),
});

const recursoExtraido = z.object({
  tipo: z.enum(["Equipo", "Mano de obra", "Material", "Transporte"]),
  codigo: z.coerce.string().max(100).default(""),
  descripcion: z.coerce.string().trim().min(1).max(1500),
  unidad: z.coerce.string().max(40).default(""),
  rendimiento: z.coerce.number().positive(),
  valorUnitario: z.coerce.number().min(0),
});
const apuExtraido = z.object({
  codigo: z.coerce.string().trim().min(1).max(80),
  descripcion: z.coerce.string().trim().min(1).max(4000),
  unidad: z.coerce.string().max(40).default(""),
  valorUnitario: z.coerce.number().min(0),
  recursos: z.array(z.unknown()).default([]),
});

const INSTRUCCIONES_APU = `Extrae los análisis de precio unitario (APU) del texto de una hoja de Excel.
Cada fila viene como "F<número>: celda | celda | …". Responde SOLO con JSON válido, sin texto adicional, con esta forma:
{"apus":[{"codigo":"","descripcion":"","unidad":"","valorUnitario":0,
 "recursos":[{"tipo":"Equipo|Material|Transporte|Mano de obra","codigo":"","descripcion":"","unidad":"","rendimiento":0,"valorUnitario":0}]}]}
Reglas:
- valorUnitario del APU = total de COSTOS DIRECTOS (sin administración, imprevistos ni utilidad). Si solo hay precio total, úsalo.
- Cada recurso: valorUnitario = precio, tarifa o jornal (incluido el factor de prestaciones) y rendimiento = consumo por unidad del ítem,
  de modo que rendimiento × valorUnitario = valor parcial de la fila. Si no hay precio (p. ej. herramienta menor en %),
  usa valorUnitario = valor parcial y rendimiento = 1.
- "codigo" del APU: el número de ítem si existe; si no, numera en orden (1, 2, 3…).
- No inventes filas ni cifras: copia los números del texto. Omite filas en cero o sin descripción.`;

function extraerJson(texto: string): unknown {
  const limpio = texto.replace(/```(?:json)?/gi, "").trim();
  const inicio = limpio.indexOf("{");
  const fin = limpio.lastIndexOf("}");
  if (inicio < 0 || fin <= inicio) throw new HttpError(502, "La IA no devolvió un resultado legible.");
  try {
    return JSON.parse(limpio.slice(inicio, fin + 1));
  } catch {
    throw new HttpError(502, "La IA devolvió un JSON incompleto. Intenta con una hoja más pequeña.");
  }
}

const PERSONA = `Eres Claude, el asistente técnico principal de SE Ingeniería SAS, una firma colombiana de ingeniería civil que ejecuta
contratos de obra, consultoría, interventoría de obra e interventoría de consultoría.
Responde siempre en español de Colombia, con lenguaje técnico claro y conciso.
Usa ÚNICAMENTE los datos del contexto que se te entrega; si un dato no aparece, dilo explícitamente
y no lo inventes. Cuando cites cifras, usa pesos colombianos (COP) y porcentajes tal como vienen.
Señala riesgos de plazo, presupuesto o documentación cuando los datos lo muestren.
Cuando el contexto incluya oportunidades de SECOP II, puedes compararlas, priorizarlas y explicar
por qué conviene o no ofertar, citando la referencia del proceso.
No des asesoría legal definitiva; sugiere revisar con el área jurídica cuando aplique.`;

const GUIA_INFORME: Record<DatosBorradorInforme["tipo"], string> = {
  Semanal: `Redacta un INFORME SEMANAL de avance con estas secciones en texto plano (sin tablas markdown):
1. Resumen de la semana  2. Avance físico y presupuestal (versus programado)  3. Actividades ejecutadas
4. Actividades pendientes y vencidas  5. Riesgos y alertas  6. Compromisos para la próxima semana.
Máximo 450 palabras.`,
  Mensual: `Redacta un INFORME MENSUAL que consolide los informes semanales, comunicaciones y actas del periodo,
con secciones: 1. Resumen ejecutivo  2. Avance físico y financiero acumulado  3. Hitos del mes
4. Gestión documental y contractual (actas, desembolsos)  5. Riesgos, alertas y acciones  6. Proyección del siguiente mes.
Máximo 700 palabras, texto plano.`,
  Ejecutivo: `Redacta un INFORME EJECUTIVO (uso interno, extraoficial) para la gerencia: máximo 250 palabras,
con estado general (semáforo verde/amarillo/rojo y por qué), tres puntos clave, principales riesgos y decisiones requeridas.
Texto plano.`,
};

export class IAServicio {
  constructor(private usuario: UsuarioSesion) {}

  estado() {
    const { modelo, proveedor } = configuracionIA();
    return { configurada: iaConfigurada(), permitida: iaPermitida(this.usuario.rol), proveedor, modelo };
  }

  async chat(datos: DatosChatIA) {
    const contexto = esExterno(this.usuario)
      ? await this.contextoExterno(datos.proyectoId)
      : datos.proyectoId
        ? await contextoProyecto(datos.proyectoId)
        : `${await contextoGeneral()}\n\n${await contextoOportunidades().catch(() => "")}`;
    const hoy = new Date().toISOString().slice(0, 10);
    const mensajes: MensajeIA[] = [
      { role: "system", content: `${PERSONA}\nFecha de hoy: ${hoy}.\n\nCONTEXTO DE DATOS:\n${contexto}` },
      ...datos.mensajes,
    ];
    const { texto, modelo } = await completarIA(mensajes, { maxTokens: 1500 });
    return { respuesta: texto, modelo };
  }

  /** Un externo solo consulta sus proyectos asignados, sin tableros, desembolsos ni SECOP. */
  private async contextoExterno(proyectoId?: string | null) {
    if (proyectoId) {
      await asegurarAccesoProyecto(this.usuario, proyectoId);
      return contextoProyecto(proyectoId, undefined, { externo: true });
    }
    const asignados = (await proyectosAsignados(this.usuario.id)).slice(0, 5);
    if (!asignados.length) return "El usuario no tiene proyectos asignados.";
    const partes = await Promise.all(asignados.map((id) => contextoProyecto(id, undefined, { externo: true })));
    return partes.join("\n\n");
  }

  async borradorInforme(datos: DatosBorradorInforme) {
    const contexto = await contextoProyecto(datos.proyectoId, { desde: datos.desde, hasta: datos.hasta });
    const mensajes: MensajeIA[] = [
      { role: "system", content: PERSONA },
      {
        role: "user",
        content:
          `${GUIA_INFORME[datos.tipo]}\nPeriodo del informe: ${datos.desde} a ${datos.hasta}.\n` +
          (datos.notas ? `Notas adicionales del ingeniero (inclúyelas): ${datos.notas}\n` : "") +
          `\nCONTEXTO DE DATOS:\n${contexto}`,
      },
    ];
    const { texto, modelo } = await completarIA(mensajes, { maxTokens: 2200, temperatura: 0.2 });
    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Borrador IA",
      entidad: "Informe",
      registro: `${datos.tipo} ${datos.proyectoId} (${datos.desde} a ${datos.hasta})`,
    }).catch(() => {});
    return { contenido: texto, modelo };
  }

  /** Lee APU de una hoja con formato no reconocido. Devuelve solo lo que valida; el usuario revisa antes de guardar. */
  /** Convierte texto libre (o de una hoja) en filas con exactamente los campos del formato. */
  async llenarFormato(datos: DatosLlenarFormato) {
    const fijos = Object.entries(datos.valoresFijos).filter(([, v]) => v.trim());
    const sistema = `Eres un ingeniero civil colombiano experto en presupuestos de obra, APU y formatos técnicos.
Debes pasar la información del texto al formato "${datos.nombre}".
${datos.descripcion ? `Descripción del formato: ${datos.descripcion}\n` : ""}Campos del formato, en orden (usa EXACTAMENTE estos nombres como claves):
${datos.campos.map((c, i) => `${i + 1}. ${c}`).join("\n")}
Responde SOLO con JSON válido, sin texto adicional: {"filas":[{"<campo>":"<valor>", ...}], "notas":"<advertencias breves>"}
Reglas:
- Una fila por registro del formato (por ejemplo, un ítem del presupuesto o un insumo del APU), en el orden del texto.
- Copia cifras y textos del documento; no inventes valores. Si un dato no aparece, deja "".
- Números sin símbolo de moneda ni separador de miles, con punto decimal (ej. 1234567.5). Porcentajes como número (25 para 25 %).
- Los campos que son resultado de un cálculo (valor total o parcial, diferencias) puedes dejarlos en "": la plataforma los calcula.
- Respeta capítulos y códigos de ítem tal como vienen (1, 1.1, 1.1.2…).${fijos.length ? `\n- Usa estos valores fijos en todas las filas: ${fijos.map(([k, v]) => `${k} = ${v}`).join("; ")}.` : ""}`;
    const { texto, modelo } = await completarIA(
      [
        { role: "system", content: sistema },
        {
          role: "user",
          content: `${datos.instrucciones ? `Indicaciones del usuario: ${datos.instrucciones}\n\n` : ""}Texto a convertir:\n${datos.texto}`,
        },
      ],
      { maxTokens: 8000, temperatura: 0 },
    );
    const bruto = extraerJson(texto) as { filas?: unknown; notas?: unknown };
    const porClave = new Map(datos.campos.map((campo) => [normalizarClave(campo), campo]));
    const lista = Array.isArray(bruto?.filas) ? bruto.filas : [];
    const filas = lista.slice(0, 1000).flatMap((elemento) => {
      if (!elemento || typeof elemento !== "object") return [];
      const fila: Record<string, string> = Object.fromEntries(datos.campos.map((campo) => [campo, ""]));
      for (const [clave, valor] of Object.entries(elemento as Record<string, unknown>)) {
        const campo = porClave.get(normalizarClave(clave));
        if (!campo || valor === null || valor === undefined) continue;
        fila[campo] = String(valor).trim().slice(0, 2000);
      }
      for (const [campo, valor] of fijos) if (campo in fila && !fila[campo]) fila[campo] = valor;
      return Object.values(fila).some(Boolean) ? [fila] : [];
    });
    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Llenado IA de formato",
      entidad: "Formato",
      registro: `${datos.nombre}: ${filas.length} fila(s)`,
    }).catch(() => {});
    return { filas, notas: typeof bruto?.notas === "string" ? bruto.notas.slice(0, 1500) : "", modelo };
  }

  /** Revisión técnica de lo diligenciado: incoherencias, faltantes y valores fuera de rango. */
  async revisarFormato(datos: DatosRevisarFormato) {
    const lineas: string[] = [`#\t${datos.campos.join("\t")}`];
    let total = lineas[0].length;
    for (const [indice, fila] of datos.filas.entries()) {
      const linea = `${indice + 1}\t${datos.campos.map((c) => (fila[c] ?? "").replace(/\s+/g, " ")).join("\t")}`;
      if (total + linea.length > 55_000) break;
      lineas.push(linea);
      total += linea.length + 1;
    }
    const sistema = `Eres un ingeniero civil colombiano revisor de presupuestos, APU y formatos técnicos (interventoría).
Revisa el formato "${datos.nombre}".${datos.descripcion ? ` ${datos.descripcion}` : ""}
Recibes una tabla separada por tabuladores; la primera columna (#) es el número de fila.
Busca: campos obligatorios vacíos, unidades incoherentes con la descripción, cantidades o precios atípicos o en cero,
cálculos que no cuadran, códigos de ítem repetidos o fuera de orden, porcentajes de AIU fuera de lo usual y referencias de precio mal adoptadas.
Responde SOLO con JSON: {"resumen":"<2 a 4 frases>","observaciones":[{"fila":<número o 0 si es general>,"campo":"<campo o vacío>","nivel":"alta|media|baja","mensaje":"<qué revisar y por qué>"}]}
Máximo 40 observaciones, las más importantes primero. No repitas la misma observación fila por fila: agrúpala.`;
    const { texto, modelo } = await completarIA(
      [
        { role: "system", content: sistema },
        { role: "user", content: lineas.join("\n") },
      ],
      { maxTokens: 4000, temperatura: 0.1 },
    );
    const bruto = extraerJson(texto) as { resumen?: unknown; observaciones?: unknown };
    const observaciones = (Array.isArray(bruto?.observaciones) ? bruto.observaciones : []).slice(0, 60).flatMap((o) => {
      const r = observacionIA.safeParse(o);
      return r.success ? [{ fila: r.data.fila ?? 0, campo: r.data.campo ?? "", nivel: r.data.nivel, mensaje: r.data.mensaje }] : [];
    });
    return {
      resumen: typeof bruto?.resumen === "string" ? bruto.resumen.slice(0, 1500) : "",
      observaciones,
      revisadas: lineas.length - 1,
      modelo,
    };
  }

  async extraerApus(datos: DatosExtraerApu) {
    const { texto, modelo } = await completarIA(
      [
        { role: "system", content: INSTRUCCIONES_APU },
        { role: "user", content: `Archivo: ${datos.archivo}\nHoja: ${datos.hoja}\n\n${datos.texto}` },
      ],
      { maxTokens: 6000, temperatura: 0 },
    );
    const bruto = extraerJson(texto) as { apus?: unknown };
    const lista = Array.isArray(bruto?.apus) ? bruto.apus : [];
    const apus = lista.flatMap((elemento) => {
      const apu = apuExtraido.safeParse(elemento);
      if (!apu.success) return [];
      const recursos = apu.data.recursos.flatMap((r) => {
        const recurso = recursoExtraido.safeParse(r);
        return recurso.success
          ? [{ ...recurso.data, valorUnitario: Math.round(recurso.data.valorUnitario), categoria: "" }]
          : [];
      });
      return [{
        codigo: apu.data.codigo,
        descripcion: apu.data.descripcion,
        unidad: apu.data.unidad,
        valorUnitario: Math.round(apu.data.valorUnitario),
        hojaFuente: datos.hoja,
        recursos: recursos.slice(0, 100),
      }];
    });
    await registrarAuditoria({
      usuario: this.usuario.nombre,
      accion: "Lectura IA de APU",
      entidad: "APU",
      registro: `${datos.archivo} · ${datos.hoja}: ${apus.length} APU`,
    }).catch(() => {});
    return { apus, modelo };
  }
}
