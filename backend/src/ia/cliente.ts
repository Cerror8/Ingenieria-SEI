import { readFileSync } from "node:fs";
import { puede, type Rol } from "../auth/permisos.js";
import { homedir } from "node:os";
import path from "node:path";
import { HttpError } from "../http.js";

/**
 * Cliente de IA de la plataforma.
 *
 * Proveedor principal: Claude (Anthropic), activo cuando existe ANTHROPIC_API_KEY.
 * Respaldo: NVIDIA (API compatible con OpenAI Chat Completions). IA_PROVEEDOR=nvidia fuerza NVIDIA.
 *
 * La clave de NVIDIA se toma de NVIDIA_API_KEY. En desarrollo local, si no está definida, se lee el
 * mismo archivo secreto que usa tools/nvidia-gateway (~/.config/nvidia/agent.env), para no
 * duplicar la clave dentro del repositorio.
 */

export type MensajeIA = { role: "system" | "user" | "assistant"; content: string };

const MODELO_PREDETERMINADO = "nvidia/nemotron-3.5-super-vl-120b-a12b";
const BASE_PREDETERMINADA = "https://integrate.api.nvidia.com/v1";
// Vercel corta la función a los 60 s; dejamos margen para responder con un error claro.
const TIEMPO_MAXIMO_MS = Number(process.env.IA_TIMEOUT_MS ?? process.env.NVIDIA_TIMEOUT_MS ?? 50_000);

let claveDeArchivo: string | null | undefined;

function claveDesdeArchivoLocal(): string | null {
  if (claveDeArchivo !== undefined) return claveDeArchivo;
  claveDeArchivo = null;
  if (process.env.VERCEL) return claveDeArchivo;
  const archivo = process.env.NVIDIA_SECRET_FILE ?? path.join(homedir(), ".config", "nvidia", "agent.env");
  try {
    const texto = readFileSync(archivo, "utf8");
    const linea = texto.split(/\r?\n/).find((l) => /^\s*NVIDIA_API_KEY\s*=/.test(l));
    const valor = linea?.split("=").slice(1).join("=").trim().replace(/^(['"])(.*)\1$/, "$2");
    if (valor && !/<.*>|YOUR_API_KEY|PLACEHOLDER/i.test(valor)) claveDeArchivo = valor;
  } catch {
    // Sin archivo local: la IA queda desactivada hasta definir NVIDIA_API_KEY.
  }
  return claveDeArchivo;
}

const MODELO_CLAUDE_PREDETERMINADO = "claude-sonnet-5-5";
const BASE_CLAUDE = "https://api.anthropic.com/v1";

export type ProveedorIA = "Claude" | "NVIDIA";

type ConfigIA = { proveedor: ProveedorIA; clave: string | null; modelo: string; base: string };

/**
 * Si Claude responde que la cuenta no tiene saldo, se usa NVIDIA durante un rato sin volver a
 * intentar con Claude en cada pregunta. Cuando se compren créditos, Claude vuelve solo.
 */
const PAUSA_CLAUDE_MS = 30 * 60 * 1000;
let claudeEnPausaHasta = 0;

function configNvidia(): ConfigIA {
  return {
    proveedor: "NVIDIA",
    clave: process.env.NVIDIA_API_KEY?.trim() || claveDesdeArchivoLocal(),
    modelo: process.env.NVIDIA_MODEL?.trim() || MODELO_PREDETERMINADO,
    base: (process.env.NVIDIA_BASE_URL?.trim() || BASE_PREDETERMINADA).replace(/\/$/, ""),
  };
}

export function configuracionIA(): ConfigIA {
  const claveClaude = process.env.ANTHROPIC_API_KEY?.trim();
  const forzarNvidia = process.env.IA_PROVEEDOR?.trim().toLowerCase() === "nvidia";
  const claudeEnPausa = Date.now() < claudeEnPausaHasta && Boolean(configNvidia().clave);
  if (claveClaude && !forzarNvidia && !claudeEnPausa) {
    return {
      proveedor: "Claude",
      clave: claveClaude,
      modelo: process.env.CLAUDE_MODEL?.trim() || MODELO_CLAUDE_PREDETERMINADO,
      base: (process.env.ANTHROPIC_BASE_URL?.trim() || BASE_CLAUDE).replace(/\/$/, ""),
    };
  }
  return configNvidia();
}

export function iaConfigurada(): boolean {
  return Boolean(configuracionIA().clave);
}

/**
 * La IA está disponible para los roles con permiso «ia» (hoy, todos).
 * IA_PARA_TODOS=true la abre aunque se quite ese permiso de algún rol.
 */
export function iaPermitida(rol: string): boolean {
  return puede({ rol: rol as Rol }, "ia") || process.env.IA_PARA_TODOS?.trim().toLowerCase() === "true";
}

/** Algunos modelos de razonamiento devuelven su borrador interno entre etiquetas <think>. */
export function limpiarRespuesta(texto: string): string {
  return texto
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[\s\S]*?<\/think>/i, "")
    .trim();
}

type OpcionesIA = { maxTokens?: number; temperatura?: number };

export async function completarIA(
  mensajes: MensajeIA[],
  opciones: OpcionesIA = {},
): Promise<{ texto: string; modelo: string }> {
  const config = configuracionIA();
  if (!config.clave) {
    throw new HttpError(
      503,
      "La IA no está configurada. Define ANTHROPIC_API_KEY (Claude) o NVIDIA_API_KEY en el servidor.",
    );
  }
  if (config.proveedor === "Claude") {
    try {
      return await completarClaude(mensajes, opciones, { clave: config.clave, modelo: config.modelo, base: config.base });
    } catch (error) {
      // Sin saldo en Claude: se responde con NVIDIA (si tiene clave) y se deja la conexión de Claude lista.
      const respaldo = configNvidia();
      if (error instanceof HttpError && error.status === 402 && respaldo.clave) {
        claudeEnPausaHasta = Date.now() + PAUSA_CLAUDE_MS;
        console.warn("[IA] Claude sin saldo; se usa NVIDIA por 30 minutos.");
        return completarNvidia(mensajes, opciones, { clave: respaldo.clave, modelo: respaldo.modelo, base: respaldo.base });
      }
      throw error;
    }
  }
  return completarNvidia(mensajes, opciones, { clave: config.clave, modelo: config.modelo, base: config.base });
}

/** Claude (Messages API de Anthropic). Las instrucciones "system" van en un campo aparte. */
async function completarClaude(
  mensajes: MensajeIA[],
  opciones: OpcionesIA,
  { clave, modelo, base }: { clave: string; modelo: string; base: string },
): Promise<{ texto: string; modelo: string }> {
  const sistema = mensajes.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const conversacion = mensajes
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  if (!conversacion.length || conversacion[0].role !== "user") {
    conversacion.unshift({ role: "user", content: "Responde según las instrucciones." });
  }

  let respuesta: Response;
  try {
    respuesta = await fetch(`${base}/messages`, {
      method: "POST",
      headers: {
        "x-api-key": clave,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        model: modelo,
        max_tokens: opciones.maxTokens ?? 1800,
        ...(sistema ? { system: sistema } : {}),
        messages: conversacion,
      }),
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
  } catch (error) {
    const agotado = error instanceof Error && error.name === "TimeoutError";
    throw new HttpError(
      504,
      agotado
        ? "Claude tardó demasiado en responder. Intenta con una pregunta más corta."
        : "No se pudo conectar con Claude (Anthropic).",
    );
  }

  const datos = (await respuesta.json().catch(() => ({}))) as {
    content?: { type?: string; text?: string }[];
    error?: { type?: string; message?: string };
  };

  if (!respuesta.ok) {
    console.error(`[IA] Claude respondió ${respuesta.status}: ${datos.error?.message ?? "sin detalle"}`);
    if (respuesta.status === 401 || respuesta.status === 403) {
      throw new HttpError(502, "Anthropic rechazó la clave de API. Revisa ANTHROPIC_API_KEY.");
    }
    // Cuenta sin saldo: la llave sirve, pero hay que comprar créditos en la consola de Claude.
    if (/credit balance|billing|purchase credits/i.test(datos.error?.message ?? "")) {
      throw new HttpError(
        402,
        "La cuenta de Claude no tiene saldo y no hay respaldo de NVIDIA. Agrega NVIDIA_API_KEY en Vercel (gratis en build.nvidia.com) o compra créditos en platform.claude.com → Billing.",
      );
    }
    if (respuesta.status === 404 || respuesta.status === 400) {
      throw new HttpError(502, `Claude no aceptó la solicitud (${datos.error?.message ?? "revisa CLAUDE_MODEL"}).`);
    }
    if (respuesta.status === 429 || respuesta.status === 529) {
      throw new HttpError(429, "Claude está ocupado o se alcanzó el límite de uso. Espera un momento.");
    }
    throw new HttpError(502, "Claude no pudo procesar la solicitud.");
  }

  const texto = (datos.content ?? [])
    .filter((bloque) => bloque.type === "text" && bloque.text)
    .map((bloque) => bloque.text)
    .join("\n")
    .trim();
  if (!texto) throw new HttpError(502, "Claude devolvió una respuesta vacía.");
  return { texto, modelo };
}

async function completarNvidia(
  mensajes: MensajeIA[],
  opciones: OpcionesIA,
  { clave, modelo, base }: { clave: string; modelo: string; base: string },
): Promise<{ texto: string; modelo: string }> {

  let respuesta: Response;
  try {
    respuesta = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${clave}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        model: modelo,
        messages: mensajes,
        stream: false,
        max_tokens: opciones.maxTokens ?? 1800,
        temperature: opciones.temperatura ?? 0.3,
        top_p: 0.9,
      }),
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
  } catch (error) {
    const agotado = error instanceof Error && error.name === "TimeoutError";
    throw new HttpError(
      504,
      agotado
        ? "La IA tardó demasiado en responder. Intenta con una pregunta más corta."
        : "No se pudo conectar con el servicio de IA de NVIDIA.",
    );
  }

  const datos = (await respuesta.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string | null } }[];
    error?: { message?: string } | string;
    detail?: string;
  };

  if (!respuesta.ok) {
    const detalle = typeof datos.error === "string" ? datos.error : datos.error?.message ?? datos.detail;
    console.error(`[IA] NVIDIA respondió ${respuesta.status}: ${detalle ?? "sin detalle"}`);
    if (respuesta.status === 401 || respuesta.status === 403) {
      throw new HttpError(502, "NVIDIA rechazó la clave de API. Revisa NVIDIA_API_KEY.");
    }
    if (respuesta.status === 429) {
      throw new HttpError(429, "Se alcanzó el límite de uso de la IA. Espera un momento e inténtalo de nuevo.");
    }
    throw new HttpError(502, "El servicio de IA no pudo procesar la solicitud.");
  }

  const texto = limpiarRespuesta(datos.choices?.[0]?.message?.content ?? "");
  if (!texto) throw new HttpError(502, "La IA devolvió una respuesta vacía.");
  return { texto, modelo };
}
