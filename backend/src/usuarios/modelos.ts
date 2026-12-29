import { z } from "zod";

import { ROLES } from "../auth/permisos.js";

export { ROLES };

export const crearUsuarioSchema = z.object({
  email: z.string().trim().email("Correo inválido").max(160),
  nombre: z.string().trim().min(2, "El nombre es obligatorio").max(120),
  rol: z.enum(ROLES).optional().default("usuario"),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(72),
});

export const actualizarUsuarioSchema = z.object({
  nombre: z.string().trim().min(2, "El nombre es obligatorio").max(120).optional(),
  rol: z.enum(ROLES).optional(),
  activo: z.boolean().optional(),
});

export const aprobarUsuarioSchema = z.object({
  rol: z.enum(ROLES).optional().default("usuario"),
});

export const CAMPOS_USUARIO = `
  u.id, u.email, u.nombre, u.foto_url AS "fotoUrl", u.proveedor, u.rol, u.activo,
  u.pendiente_aprobacion AS "pendienteAprobacion",
  (u.totp_habilitado_en IS NOT NULL) AS "totpHabilitado",
  u.ultimo_acceso AS "ultimoAcceso", u.creado_en AS "creadoEn"
`;

export const CAMPOS_USUARIO_EDITADO = `
  id, email, nombre, foto_url AS "fotoUrl", proveedor, rol, activo,
  pendiente_aprobacion AS "pendienteAprobacion",
  ultimo_acceso AS "ultimoAcceso", creado_en AS "creadoEn"
`;

export type DatosUsuario = z.infer<typeof crearUsuarioSchema>;
export type CambiosUsuario = z.infer<typeof actualizarUsuarioSchema>;

export type UsuarioBase = {
  id: string;
  email: string;
  nombre: string;
  fotoUrl: string | null;
  proveedor: string;
  rol: string;
  activo: boolean;
};

export type UsuarioFila = UsuarioBase & {
  pendienteAprobacion: boolean;
  ultimoAcceso: string | null;
  creadoEn: string;
};

export type UsuarioListado = UsuarioFila & {
  totpHabilitado: boolean;
  tareasAsignadas: number;
  tareasCompletadas: number;
};

export type UsuarioAsignable = {
  id: string;
  nombre: string;
  fotoUrl: string | null;
  rol: string;
};
