/**
 * Consulta de procesos de SECOP II en los datos abiertos de Colombia (datos.gov.co, API SODA).
 *
 * Dataset "SECOP II - Procesos de Contratación" (p6dx-8zbt). Es público: funciona sin clave,
 * pero con SECOP_APP_TOKEN (gratuito en datos.gov.co) el límite de peticiones es mucho mayor.
 */

const URL_DATASET =
  process.env.SECOP_DATASET_URL?.trim() || "https://www.datos.gov.co/resource/p6dx-8zbt.json";
const TIEMPO_MAXIMO_MS = 25_000;
const LIMITE_POR_CONSULTA = 500;

export type FiltrosSecop = {
  tipos: string[];
  departamentos: string[];
  palabrasClave: string[];
  excluir: string[];
  incluirOtrosDepartamentos: boolean;
};

/** Fila tal como la devuelve la API (solo los campos que usamos). */
type FilaSecop = {
  id_del_proceso?: string;
  referencia_del_proceso?: string;
  entidad?: string;
  nit_entidad?: string;
  departamento_entidad?: string;
  ciudad_entidad?: string;
  nombre_del_procedimiento?: string;
  descripci_n_del_procedimiento?: string;
  modalidad_de_contratacion?: string;
  tipo_de_contrato?: string;
  fase?: string;
  estado_resumen?: string;
  estado_de_apertura_del_proceso?: string;
  precio_base?: string;
  duracion?: string;
  unidad_de_duracion?: string;
  fecha_de_publicacion_del?: string;
  fecha_de_ultima_publicaci?: string;
  fecha_de_recepcion_de?: string;
  codigo_principal_de_categoria?: string;
  urlproceso?: { url?: string } | string;
};

export type ProcesoSecop = {
  id: string;
  referencia: string;
  entidad: string;
  nitEntidad: string;
  departamento: string;
  ciudad: string;
  objeto: string;
  descripcion: string;
  modalidad: string;
  tipoContrato: string;
  fase: string;
  estado: string;
  estadoApertura: string;
  precioBase: number;
  duracion: string;
  fechaPublicacion: string | null;
  fechaUltimaPublicacion: string | null;
  fechaCierre: string | null;
  categoria: string;
  url: string;
};

/** Literal SoQL con comillas simples escapadas. */
function literal(valor: string): string {
  return `'${valor.replace(/'/g, "''")}'`;
}

function lista(valores: string[]): string {
  return valores.map(literal).join(", ");
}

/** Coincidencia sin distinguir mayúsculas en el objeto o la descripción. */
function coincideAlguna(palabras: string[]): string {
  return palabras
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean)
    .map((p) => {
      const patron = literal(`%${p}%`);
      return `(upper(nombre_del_procedimiento) like ${patron} OR upper(descripci_n_del_procedimiento) like ${patron})`;
    })
    .join(" OR ");
}

/** SECOP publica fechas "flotantes" en hora de Colombia; la API espera AAAA-MM-DDTHH:MM:SS. */
export function fechaSoql(fecha: Date): string {
  const bogota = new Date(fecha.getTime() - 5 * 60 * 60 * 1000);
  return bogota.toISOString().slice(0, 19);
}

/** Convierte una fecha flotante de SECOP (hora de Colombia) a ISO con zona. */
function fechaDeSecop(valor: string | undefined): string | null {
  if (!valor) return null;
  const limpio = valor.slice(0, 19);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(limpio)) return null;
  return `${limpio}-05:00`;
}

/**
 * Arma las consultas según los filtros del administrador:
 * A) tipos elegidos en los departamentos elegidos;
 * B) otros tipos de contrato en esos departamentos cuyo objeto menciona las palabras clave;
 * C) si se permite, tipos elegidos en otros departamentos que mencionan las palabras clave.
 */
export function construirConsultas(filtros: FiltrosSecop, desde: Date): string[] {
  const base = `fecha_de_ultima_publicaci > ${literal(fechaSoql(desde))}`;
  const tipos = filtros.tipos.length ? `tipo_de_contrato in (${lista(filtros.tipos)})` : null;
  const deptos = filtros.departamentos.length
    ? `departamento_entidad in (${lista(filtros.departamentos)})`
    : null;
  const palabras = coincideAlguna(filtros.palabrasClave);
  const consultas: string[] = [];

  consultas.push([base, tipos, deptos].filter(Boolean).join(" AND "));

  if (palabras && deptos) {
    const otrosTipos = filtros.tipos.length ? `tipo_de_contrato not in (${lista(filtros.tipos)})` : null;
    if (otrosTipos) consultas.push([base, otrosTipos, deptos, `(${palabras})`].join(" AND "));
  }

  if (filtros.incluirOtrosDepartamentos && deptos && palabras) {
    consultas.push(
      [base, tipos, `departamento_entidad not in (${lista(filtros.departamentos)})`, `(${palabras})`]
        .filter(Boolean)
        .join(" AND "),
    );
  }
  return consultas;
}

function normalizar(fila: FilaSecop): ProcesoSecop | null {
  const id = fila.id_del_proceso?.trim();
  if (!id) return null;
  const url = typeof fila.urlproceso === "string" ? fila.urlproceso : fila.urlproceso?.url ?? "";
  const duracion = [fila.duracion, fila.unidad_de_duracion].filter(Boolean).join(" ");
  return {
    id,
    referencia: fila.referencia_del_proceso ?? "",
    entidad: fila.entidad ?? "",
    nitEntidad: fila.nit_entidad ?? "",
    departamento: fila.departamento_entidad ?? "",
    ciudad: fila.ciudad_entidad ?? "",
    objeto: (fila.nombre_del_procedimiento ?? "").slice(0, 2000),
    descripcion: (fila.descripci_n_del_procedimiento ?? "").slice(0, 6000),
    modalidad: fila.modalidad_de_contratacion ?? "",
    tipoContrato: fila.tipo_de_contrato ?? "",
    fase: fila.fase ?? "",
    estado: fila.estado_resumen ?? "",
    estadoApertura: fila.estado_de_apertura_del_proceso ?? "",
    precioBase: Math.max(0, Math.round(Number(fila.precio_base ?? 0)) || 0),
    duracion,
    fechaPublicacion: fechaDeSecop(fila.fecha_de_publicacion_del),
    fechaUltimaPublicacion: fechaDeSecop(fila.fecha_de_ultima_publicaci),
    fechaCierre: fechaDeSecop(fila.fecha_de_recepcion_de),
    categoria: fila.codigo_principal_de_categoria ?? "",
    url,
  };
}

async function consultar(where: string): Promise<FilaSecop[]> {
  const params = new URLSearchParams({
    $where: where,
    $order: "fecha_de_ultima_publicaci DESC",
    $limit: String(LIMITE_POR_CONSULTA),
  });
  const headers: Record<string, string> = { accept: "application/json" };
  const token = process.env.SECOP_APP_TOKEN?.trim();
  if (token) headers["X-App-Token"] = token;

  const respuesta = await fetch(`${URL_DATASET}?${params.toString()}`, {
    headers,
    signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
  });
  if (!respuesta.ok) {
    const detalle = await respuesta.text().catch(() => "");
    throw new Error(`datos.gov.co respondió ${respuesta.status}: ${detalle.slice(0, 300)}`);
  }
  const datos = (await respuesta.json()) as unknown;
  return Array.isArray(datos) ? (datos as FilaSecop[]) : [];
}

/** Procesos publicados o actualizados desde `desde`, sin duplicados y sin los excluidos. */
export async function buscarProcesosSecop(filtros: FiltrosSecop, desde: Date): Promise<ProcesoSecop[]> {
  const resultados = new Map<string, ProcesoSecop>();
  const excluir = filtros.excluir.map((p) => p.trim().toUpperCase()).filter(Boolean);

  for (const where of construirConsultas(filtros, desde)) {
    for (const fila of await consultar(where)) {
      const proceso = normalizar(fila);
      if (!proceso || resultados.has(proceso.id)) continue;
      const texto = `${proceso.objeto} ${proceso.descripcion}`.toUpperCase();
      if (excluir.some((palabra) => texto.includes(palabra))) continue;
      resultados.set(proceso.id, proceso);
    }
  }
  return [...resultados.values()];
}

const ESTADOS_CERRADOS = ["ADJUDICADO", "CANCELADO", "DESIERTO", "TERMINADO", "CELEBRADO", "BORRADOR"];

/** Un proceso sigue abierto si no está en un estado final y su plazo de ofertas no ha vencido. */
export function procesoAbierto(p: { estado: string; fechaCierre: string | null }, ahora = new Date()): boolean {
  const estado = p.estado.toUpperCase();
  if (ESTADOS_CERRADOS.some((e) => estado.includes(e))) return false;
  if (p.fechaCierre && new Date(p.fechaCierre).getTime() < ahora.getTime()) return false;
  return true;
}
