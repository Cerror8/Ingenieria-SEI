import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { UsuarioSesion } from "../auth/session.js";
import {
  completarConexion,
  correosRecientes,
  crearEventoGoogle,
  desconectar,
  estadoConexion,
  eventosGoogle,
  urlConexion,
} from "../google/conexion.js";
import { ah } from "../http.js";

const frontend = () => (process.env.FRONTEND_URL ?? "http://localhost:5174").replace(/\/$/, "");
const COOKIE = "google_conexion_state";
const usuarioDe = (locals: Record<string, unknown>) => locals.usuario as UsuarioSesion;

const rangoSchema = z.object({
  desde: z.string().min(8),
  hasta: z.string().min(8),
});

const eventoSchema = z.object({
  titulo: z.string().trim().min(1, "Escribe el título").max(200),
  descripcion: z.string().max(4000).optional(),
  lugar: z.string().max(300).optional(),
  inicio: z.string().min(10),
  fin: z.string().min(10),
  todoElDia: z.boolean().optional(),
});

export const google = Router();

google.get("/estado", ah(async (_req, res) => {
  res.json(await estadoConexion(usuarioDe(res.locals).id));
}));

// Devuelve la URL de consentimiento; el navegador va allí y Google vuelve a /callback.
google.get("/conectar", ah(async (_req, res) => {
  const state = crypto.randomBytes(24).toString("hex");
  const url = urlConexion(state, usuarioDe(res.locals).email);
  res.cookie(COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 10 * 60 * 1000,
    path: "/",
  });
  res.json({ url });
}));

google.get("/callback", ah(async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const esperado = (req.cookies?.[COOKIE] as string | undefined) ?? "";
  res.clearCookie(COOKIE, { path: "/" });
  const volver = (r: string) => res.redirect(`${frontend()}/perfil?google=${r}`);
  if (req.query.error) return volver("cancelado");
  if (!code || !state || state !== esperado) return volver("estado");
  try {
    await completarConexion(usuarioDe(res.locals).id, code);
    return volver("conectado");
  } catch (e) {
    console.error("[google] No se pudo completar la conexión", e);
    return volver("error");
  }
}));

google.post("/desconectar", ah(async (_req, res) => {
  await desconectar(usuarioDe(res.locals).id);
  res.json({ ok: true });
}));

google.get("/calendario", ah(async (req, res) => {
  const { desde, hasta } = rangoSchema.parse(req.query);
  res.json({ eventos: await eventosGoogle(usuarioDe(res.locals).id, desde, hasta) });
}));

google.post("/calendario", ah(async (req, res) => {
  const datos = eventoSchema.parse(req.body);
  res.status(201).json(await crearEventoGoogle(usuarioDe(res.locals).id, datos));
}));

google.get("/gmail", ah(async (req, res) => {
  const buscar = typeof req.query.q === "string" ? req.query.q.slice(0, 200) : "";
  res.json({ correos: await correosRecientes(usuarioDe(res.locals).id, buscar) });
}));
