import crypto from "node:crypto";
import { Router, type Response } from "express";
import rateLimit from "express-rate-limit";
import { googleConfigurado, perfilDeGoogle, urlConsentimiento } from "../auth/google.js";
import {
  Error2fa,
  cambiarCorreoSchema,
  cambiarPasswordSchema,
  codigo2faSchema,
  confirmar2faSchema,
  iniciar2faSchema,
  loginSchema,
  perfilSchema,
  registroSchema,
} from "../auth/modelos.js";
import { AuthServicio } from "../auth/servicio.js";
import { crearSesion, destruirSesion, usuarioDeSesion } from "../auth/session.js";
import { ah, HttpError } from "../http.js";

const frontend = () => (process.env.FRONTEND_URL ?? "http://localhost:5174").replace(/\/$/, "");
const esProduccion = process.env.NODE_ENV === "production";

const COOKIE_DESAFIO_2FA = "rap_2fa";
const TTL_DESAFIO_2FA = 5 * 60 * 1000;

const opcionesDesafio = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: esProduccion,
  path: "/",
});

function guardarDesafio(res: Response, token: string) {
  res.cookie(COOKIE_DESAFIO_2FA, token, {
    ...opcionesDesafio(),
    maxAge: TTL_DESAFIO_2FA,
  });
}

function limpiarDesafio2fa(res: Response) {
  res.clearCookie(COOKIE_DESAFIO_2FA, opcionesDesafio());
}

const limitadorLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." },
});

const limitadorRegistro = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Demasiadas solicitudes de registro. Inténtalo más tarde." },
});

const limitador2fa = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Demasiados intentos de verificación. Espera unos minutos." },
});

export const auth = Router();
const servicio = new AuthServicio();

// Solicitud pública de registro con correo y contraseña.
auth.post(
  "/registro",
  limitadorRegistro,
  ah(async (req, res) => {
    const datos = registroSchema.parse(req.body);
    res.status(201).json(await servicio.registro(datos));
  }),
);

// Acceso local (administradores y cuentas aprobadas).
auth.post(
  "/login",
  limitadorLogin,
  ah(async (req, res) => {
    const datos = loginSchema.parse(req.body);
    const resultado = await servicio.login(datos);

    if (resultado.requiere2fa) {
      guardarDesafio(res, resultado.token);
      res.json({ requiere2fa: true });
      return;
    }

    await crearSesion(res, resultado.usuario.id);
    res.json({ usuario: resultado.usuario });
  }),
);

// Segundo paso: canje del reto emitido por /login cuando la cuenta tiene TOTP.
auth.post(
  "/2fa",
  limitador2fa,
  ah(async (req, res) => {
    const { codigo } = codigo2faSchema.parse(req.body);
    const token = req.cookies?.[COOKIE_DESAFIO_2FA] as string | undefined;

    if (!token) {
      throw new HttpError(401, "La verificación expiró. Inicia sesión de nuevo.");
    }

    try {
      const { usuario } = await servicio.canjear2fa(token, codigo);
      limpiarDesafio2fa(res);
      await crearSesion(res, usuario.id);
      res.json({ usuario });
    } catch (err) {
      if (err instanceof Error2fa && err.limpiar) limpiarDesafio2fa(res);
      throw err;
    }
  }),
);

// Inicio del flujo OAuth 2.0 con Google.
auth.get("/google", (_req, res) => {
  if (!googleConfigurado()) {
    return res.redirect(`${frontend()}/login?error=google_no_configurado`);
  }

  const state = crypto.randomBytes(24).toString("hex");
  res.cookie("oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: esProduccion,
    maxAge: 10 * 60 * 1000,
    path: "/",
  });
  return res.redirect(urlConsentimiento(state));
});

auth.get(
  "/google/callback",
  ah(async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const esperado = (req.cookies?.oauth_state as string | undefined) ?? "";
    res.clearCookie("oauth_state", { path: "/" });

    if (req.query.error) return res.redirect(`${frontend()}/login?error=google`);
    if (!code || !state || !esperado || state !== esperado) {
      return res.redirect(`${frontend()}/login?error=oauth_state`);
    }

    try {
      const perfil = await perfilDeGoogle(code);
      const resultado = await servicio.ingresarConGoogle(perfil);

      if (resultado.tipo === "dominio") {
        return res.redirect(`${frontend()}/login?error=dominio`);
      }

      if (resultado.tipo === "bloqueo") {
        return res.redirect(`${frontend()}/login?error=${resultado.motivo}`);
      }

      if (resultado.tipo === "2fa") {
        guardarDesafio(res, resultado.token);
        return res.redirect(`${frontend()}/login?paso=2fa`);
      }

      await crearSesion(res, resultado.usuarioId);
      return res.redirect(frontend());
    } catch (e) {
      console.error("[auth] Error en el callback de Google", e);
      return res.redirect(`${frontend()}/login?error=google`);
    }
  }),
);

auth.get(
  "/me",
  ah(async (req, res) => {
    const usuario = await usuarioDeSesion(req);
    if (!usuario) throw new HttpError(401, "No autenticado");
    res.json({ usuario });
  }),
);

auth.patch(
  "/me",
  ah(async (req, res) => {
    const actual = await usuarioDeSesion(req);
    if (!actual) throw new HttpError(401, "No autenticado");

    const datos = perfilSchema.parse(req.body);
    res.json(await servicio.actualizarPerfil(actual, datos));
  }),
);

auth.patch(
  "/me/correo",
  limitadorLogin,
  ah(async (req, res) => {
    const actual = await usuarioDeSesion(req);
    if (!actual) throw new HttpError(401, "No autenticado");

    const datos = cambiarCorreoSchema.parse(req.body);
    res.json(await servicio.cambiarCorreo(actual, datos));
  }),
);

auth.patch(
  "/me/password",
  limitadorLogin,
  ah(async (req, res) => {
    const actual = await usuarioDeSesion(req);
    if (!actual) throw new HttpError(401, "No autenticado");

    const datos = cambiarPasswordSchema.parse(req.body);
    res.json(await servicio.cambiarPassword(actual, datos));
  }),
);

auth.get(
  "/2fa",
  ah(async (req, res) => {
    const actual = await usuarioDeSesion(req);
    if (!actual) throw new HttpError(401, "No autenticado");

    res.json(await servicio.estado2fa(actual));
  }),
);

// Genera un secreto pendiente y su QR; todavía no activa el segundo factor.
auth.post(
  "/2fa/iniciar",
  limitador2fa,
  ah(async (req, res) => {
    const actual = await usuarioDeSesion(req);
    if (!actual) throw new HttpError(401, "No autenticado");

    const { password } = iniciar2faSchema.parse(req.body ?? {});
    res.json(await servicio.iniciar2fa(actual, password));
  }),
);

auth.post(
  "/2fa/activar",
  limitador2fa,
  ah(async (req, res) => {
    const actual = await usuarioDeSesion(req);
    if (!actual) throw new HttpError(401, "No autenticado");

    const { codigo } = codigo2faSchema.parse(req.body);
    res.json(await servicio.activar2fa(actual, codigo));
  }),
);

auth.post(
  "/2fa/desactivar",
  limitador2fa,
  ah(async (req, res) => {
    const actual = await usuarioDeSesion(req);
    if (!actual) throw new HttpError(401, "No autenticado");

    const datos = confirmar2faSchema.parse(req.body);
    res.json(await servicio.desactivar2fa(actual, datos));
  }),
);

auth.post(
  "/2fa/codigos",
  limitador2fa,
  ah(async (req, res) => {
    const actual = await usuarioDeSesion(req);
    if (!actual) throw new HttpError(401, "No autenticado");

    const datos = confirmar2faSchema.parse(req.body);
    res.json(await servicio.regenerarCodigos(actual, datos));
  }),
);

auth.post(
  "/logout",
  ah(async (req, res) => {
    await destruirSesion(req, res);
    limpiarDesafio2fa(res);
    res.json({ ok: true });
  }),
);
