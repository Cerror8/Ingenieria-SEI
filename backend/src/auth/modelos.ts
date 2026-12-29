import { z } from "zod";
import type { Rol } from "./permisos.js";
import { HttpError } from "../http.js";

export const CAMPOS_USUARIO = `
  id, email, nombre, foto_url AS "fotoUrl", telefono,
  whatsapp_opt_in AS "whatsappOptIn", proveedor, rol,
  (totp_habilitado_en IS NOT NULL) AS "totpHabilitado",
  ultimo_acceso AS "ultimoAcceso"
`;

export const TTL_DESAFIO_2FA = 5 * 60 * 1000;
export const MAX_INTENTOS_2FA = 5;

export const loginSchema = z.object({
  email: z.string().trim().email("Correo inválido"),
  password: z.string().min(1, "La contraseña es obligatoria"),
});

export const registroSchema = z.object({
  email: z.string().trim().email("Correo inválido").max(160),
  nombre: z.string().trim().min(2, "El nombre es obligatorio").max(120),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(72),
});

export const perfilSchema = z.object({
  nombre: z.string().trim().min(2, "El nombre es obligatorio").max(120),
  fotoUrl: z
    .union([z.string().trim().url("La URL de la foto no es válida"), z.literal(""), z.null()])
    .optional(),
  telefono: z
    .union([
      z.string().trim().max(30, "El teléfono es demasiado largo"),
      z.literal(""),
      z.null(),
    ])
    .optional(),
  whatsappOptIn: z.boolean().optional(),
});

export const cambiarCorreoSchema = z.object({
  email: z.string().trim().email("Correo inválido").max(160),
  password: z.string().min(1, "La contraseña es obligatoria"),
});

export const cambiarPasswordSchema = z.object({
  actual: z.string().min(1, "La contraseña actual es obligatoria"),
  nueva: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(72),
});

export const codigo2faSchema = z.object({
  codigo: z.string().trim().min(6, "Escribe el código de 6 dígitos").max(12),
});

export const iniciar2faSchema = z.object({
  password: z.string().optional(),
});

export const confirmar2faSchema = z.object({
  password: z.string().optional(),
  codigo: z.string().trim().min(6, "Escribe tu código actual").max(12),
});

export type UsuarioLogin = {
  id: string;
  email: string;
  nombre: string;
  fotoUrl: string | null;
  telefono: string | null;
  whatsappOptIn: boolean;
  proveedor: "local";
  rol: Rol;
  totpHabilitado: boolean;
  passwordHash: string;
  activo: boolean;
  pendienteAprobacion: boolean;
};

export type DesafioFila = {
  id: string;
  usuarioId: string;
  intentos: number;
  expiraEn: Date;
  secreto: string | null;
  habilitadoEn: string | null;
  codigos: string[] | null;
  activo: boolean;
  pendienteAprobacion: boolean;
  nombre: string;
};

/** Error de un reto 2FA que, al fallar, debe además limpiar la cookie del desafío. */
export class Error2fa extends HttpError {
  constructor(status: number, message: string, readonly limpiar: boolean) {
    super(status, message);
  }
}
