import crypto from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { pool } from "../db.js";
import { HttpError } from "../http.js";

/**
 * Conexión personal de cada usuario con su cuenta de Google (Calendar y Gmail).
 * Es independiente del inicio de sesión con Google: el usuario entra como siempre
 * y, si quiere, conecta su Google desde "Mi perfil".
 */

export const ALCANCES_GOOGLE = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/gmail.readonly",
];

const clientId = () => process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
const clientSecret = () => process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
const claveTokens = () => process.env.GOOGLE_TOKENS_KEY?.trim() ?? "";

export function redirectConexion() {
  const explicita = process.env.GOOGLE_CONEXION_REDIRECT_URI?.trim();
  if (explicita) return explicita;
  const login = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (login) return login.replace(/\/auth\/google\/callback$/, "/google/callback");
  return "http://localhost:4000/api/google/callback";
}

export function conexionGoogleConfigurada() {
  return Boolean(clientId() && clientSecret() && claveTokens().length >= 16);
}

function cliente() {
  if (!conexionGoogleConfigurada()) {
    throw new HttpError(503, "La conexión con Google aún no está configurada. Un administrador debe crear las credenciales en Google Cloud y las variables GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y GOOGLE_TOKENS_KEY.");
  }
  return new OAuth2Client({ clientId: clientId(), clientSecret: clientSecret(), redirectUri: redirectConexion() });
}

// ── Cifrado AES-256-GCM del refresh token ──────────────────────────────────────
const llave = () => crypto.createHash("sha256").update(claveTokens()).digest();

function cifrar(texto: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", llave(), iv);
  const datos = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), datos].map((b) => b.toString("base64")).join(".");
}

function descifrar(valor: string) {
  const [iv, tag, datos] = valor.split(".").map((p) => Buffer.from(p, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", llave(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(datos), d.final()]).toString("utf8");
}

// ── Flujo OAuth ────────────────────────────────────────────────────────────────
export function urlConexion(state: string, email?: string) {
  return cliente().generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: ALCANCES_GOOGLE,
    state,
    login_hint: email,
  });
}

export async function completarConexion(usuarioId: string, code: string) {
  const oauth = cliente();
  const { tokens } = await oauth.getToken(code);
  if (!tokens.refresh_token) {
    throw new HttpError(400, "Google no entregó permiso permanente. Desconecta la app en tu cuenta de Google y vuelve a conectar.");
  }
  let email = "";
  if (tokens.id_token) {
    const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: clientId() });
    email = ticket.getPayload()?.email?.toLowerCase() ?? "";
  }
  await pool.query(
    `INSERT INTO conexiones_google (usuario_id, email, token_cifrado, alcances)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (usuario_id) DO UPDATE
       SET email = EXCLUDED.email, token_cifrado = EXCLUDED.token_cifrado,
           alcances = EXCLUDED.alcances, actualizado_en = now()`,
    [usuarioId, email, cifrar(tokens.refresh_token), tokens.scope ?? ALCANCES_GOOGLE.join(" ")],
  );
}

export async function estadoConexion(usuarioId: string) {
  const { rows } = await pool.query<{ email: string; alcances: string; actualizadoEn: string }>(
    `SELECT email, alcances, actualizado_en AS "actualizadoEn" FROM conexiones_google WHERE usuario_id = $1`,
    [usuarioId],
  );
  const fila = rows[0];
  return {
    configurada: conexionGoogleConfigurada(),
    conectado: Boolean(fila),
    email: fila?.email ?? null,
    calendario: Boolean(fila?.alcances.includes("calendar")),
    gmail: Boolean(fila?.alcances.includes("gmail")),
    actualizadoEn: fila?.actualizadoEn ?? null,
  };
}

export async function desconectar(usuarioId: string) {
  const { rows } = await pool.query<{ token_cifrado: string }>(
    "DELETE FROM conexiones_google WHERE usuario_id = $1 RETURNING token_cifrado",
    [usuarioId],
  );
  const fila = rows[0];
  if (fila && conexionGoogleConfigurada()) {
    try {
      await cliente().revokeToken(descifrar(fila.token_cifrado));
    } catch {
      /* si Google ya lo había revocado no importa */
    }
  }
}

async function tokenAcceso(usuarioId: string) {
  const { rows } = await pool.query<{ token_cifrado: string }>(
    "SELECT token_cifrado FROM conexiones_google WHERE usuario_id = $1",
    [usuarioId],
  );
  if (!rows[0]) throw new HttpError(409, "Primero conecta tu cuenta de Google en Mi perfil.");
  const oauth = cliente();
  oauth.setCredentials({ refresh_token: descifrar(rows[0].token_cifrado) });
  try {
    const { token } = await oauth.getAccessToken();
    if (!token) throw new Error("sin token");
    return token;
  } catch {
    throw new HttpError(409, "Google rechazó la conexión (pudo vencer o ser revocada). Vuelve a conectar tu cuenta.");
  }
}

async function llamarGoogle<T>(usuarioId: string, url: string, init: RequestInit = {}): Promise<T> {
  const token = await tokenAcceso(usuarioId);
  const r = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const datos = (await r.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!r.ok) {
    if (r.status === 403) throw new HttpError(403, "Tu cuenta de Google no dio este permiso. Desconecta y vuelve a conectar aceptando todos los permisos.");
    throw new HttpError(502, `Google respondió con error: ${datos.error?.message ?? r.status}`);
  }
  return datos;
}

// ── Google Calendar ────────────────────────────────────────────────────────────
type EventoGoogle = {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
};

const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export async function eventosGoogle(usuarioId: string, desde: string, hasta: string) {
  const q = new URLSearchParams({
    timeMin: new Date(desde).toISOString(),
    timeMax: new Date(hasta).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "50",
  });
  const datos = await llamarGoogle<{ items?: EventoGoogle[] }>(usuarioId, `${CAL}?${q}`);
  return (datos.items ?? []).map((e) => ({
    id: e.id,
    titulo: e.summary ?? "(sin título)",
    descripcion: e.description ?? "",
    lugar: e.location ?? "",
    inicio: e.start?.dateTime ?? e.start?.date ?? "",
    fin: e.end?.dateTime ?? e.end?.date ?? "",
    todoElDia: Boolean(e.start?.date && !e.start?.dateTime),
    enlace: e.htmlLink ?? null,
  }));
}

export async function crearEventoGoogle(
  usuarioId: string,
  e: { titulo: string; descripcion?: string; lugar?: string; inicio: string; fin: string; todoElDia?: boolean },
) {
  const cuando = (v: string) => (e.todoElDia ? { date: v.slice(0, 10) } : { dateTime: new Date(v).toISOString(), timeZone: "America/Bogota" });
  const creado = await llamarGoogle<EventoGoogle>(usuarioId, CAL, {
    method: "POST",
    body: JSON.stringify({
      summary: e.titulo,
      description: e.descripcion || undefined,
      location: e.lugar || undefined,
      start: cuando(e.inicio),
      end: cuando(e.fin),
    }),
  });
  return { id: creado.id, enlace: creado.htmlLink ?? null };
}

/**
 * Al asignar una tarea con fecha límite, se agrega como evento de todo el día en el
 * Google Calendar del responsable (solo si conectó su Google). Nunca interrumpe la asignación.
 */
export async function agendarTareaEnGoogle(
  usuarioId: string,
  tarea: { titulo: string; fechaLimite: string | null; proyecto?: string | null; tablero?: string | null },
) {
  if (!tarea.fechaLimite || !conexionGoogleConfigurada()) return;
  try {
    const { rows } = await pool.query("SELECT 1 FROM conexiones_google WHERE usuario_id = $1 AND alcances LIKE '%calendar%'", [usuarioId]);
    if (!rows.length) return;
    const dia = String(tarea.fechaLimite).slice(0, 10);
    const siguiente = new Date(`${dia}T12:00:00Z`);
    siguiente.setUTCDate(siguiente.getUTCDate() + 1);
    await crearEventoGoogle(usuarioId, {
      titulo: `Vence: ${tarea.titulo}`,
      descripcion: [tarea.proyecto ? `Proyecto: ${tarea.proyecto}` : "Tarea libre", tarea.tablero ? `Tablero: ${tarea.tablero}` : "", "Asignada en SE Ingeniería SAS."].filter(Boolean).join("\n"),
      inicio: dia,
      fin: siguiente.toISOString().slice(0, 10),
      todoElDia: true,
    });
  } catch (e) {
    console.warn("[google] No se pudo agendar la tarea:", e instanceof Error ? e.message : e);
  }
}

// ── Gmail (solo lectura) ───────────────────────────────────────────────────────
export async function correosRecientes(usuarioId: string, buscar = "", cantidad = 10) {
  const q = new URLSearchParams({ maxResults: String(Math.min(cantidad, 25)) });
  if (buscar.trim()) q.set("q", buscar.trim());
  const lista = await llamarGoogle<{ messages?: { id: string }[] }>(
    usuarioId,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${q}`,
  );
  const ids = (lista.messages ?? []).map((m) => m.id);
  const detalles = await Promise.all(
    ids.map((id) =>
      llamarGoogle<{ id: string; snippet?: string; payload?: { headers?: { name: string; value: string }[] } }>(
        usuarioId,
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
      ),
    ),
  );
  return detalles.map((m) => {
    const h = (n: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === n.toLowerCase())?.value ?? "";
    return {
      id: m.id,
      de: h("From"),
      asunto: h("Subject") || "(sin asunto)",
      fecha: h("Date"),
      resumen: m.snippet ?? "",
      enlace: `https://mail.google.com/mail/u/0/#inbox/${m.id}`,
    };
  });
}
