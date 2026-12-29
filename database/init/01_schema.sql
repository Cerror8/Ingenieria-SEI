-- =====================================================================
-- RAP-16 · Esquema de autenticación
-- PostgreSQL 14+ · esquema "app"
-- =====================================================================
CREATE SCHEMA IF NOT EXISTS app;
SET search_path = app, public;

-- Con poolers (Neon/PgBouncer) un SET de sesión no sobrevive entre consultas.
-- Fijarlo por base garantiza que toda conexión nueva herede el esquema.
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET search_path TO app, public', current_database());
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'America/Bogota');
END
$$;

-- Usuarios con Google y administradores locales.
CREATE TABLE IF NOT EXISTS usuarios (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL,
  nombre        TEXT NOT NULL,
  foto_url      TEXT,
  telefono      TEXT,
  whatsapp_opt_in BOOLEAN NOT NULL DEFAULT false,
  proveedor     TEXT NOT NULL CHECK (proveedor IN ('google', 'local')),
  google_id     TEXT UNIQUE,
  password_hash TEXT,
  rol           TEXT NOT NULL DEFAULT 'usuario'
                CHECK (rol IN ('admin', 'licitador', 'contador', 'usuario', 'externo')),
  activo        BOOLEAN NOT NULL DEFAULT true,
  pendiente_aprobacion BOOLEAN NOT NULL DEFAULT false,
  perfil_editado BOOLEAN NOT NULL DEFAULT false,
  ultimo_acceso TIMESTAMPTZ,
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (proveedor <> 'local' OR password_hash IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_usuarios_email ON usuarios (lower(email));
CREATE INDEX IF NOT EXISTS ix_usuarios_rol ON usuarios (rol);

-- Los roles docente y estudiante se retiraron (2026-11-09): solo admin y usuario.
UPDATE usuarios SET rol = 'usuario' WHERE rol IN ('docente', 'estudiante');
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check
  CHECK (rol IN ('admin', 'licitador', 'contador', 'usuario', 'externo'));

-- Sesiones opacas: la cookie guarda el token y aquí solo su hash.
CREATE TABLE IF NOT EXISTS sesiones (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expira_en  TIMESTAMPTZ NOT NULL,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_sesiones_usuario ON sesiones (usuario_id);
CREATE INDEX IF NOT EXISTS ix_sesiones_expira ON sesiones (expira_en);

-- Segundo factor (TOTP, RFC 6238). El secreto se guarda en base32 y los
-- códigos de respaldo como hashes SHA-256 de un solo uso.
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_secret TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_habilitado_en TIMESTAMPTZ;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_codigos TEXT[];

-- Retos temporales entre la contraseña (o Google) y el código de 6 dígitos.
CREATE TABLE IF NOT EXISTS desafios_2fa (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expira_en  TIMESTAMPTZ NOT NULL,
  intentos   INT NOT NULL DEFAULT 0,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_desafios_2fa_expira ON desafios_2fa (expira_en);

CREATE OR REPLACE FUNCTION app.touch_actualizado_en() RETURNS trigger AS $$
BEGIN
  NEW.actualizado_en = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS usuarios_touch ON usuarios;
CREATE TRIGGER usuarios_touch
BEFORE UPDATE ON usuarios
FOR EACH ROW EXECUTE FUNCTION app.touch_actualizado_en();
