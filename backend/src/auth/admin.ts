import bcrypt from "bcryptjs";
import { pool } from "../db.js";

export async function asegurarAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    console.warn("[auth] ADMIN_EMAIL/ADMIN_PASSWORD no configurados; no se creó el administrador.");
    return;
  }

  const { rowCount } = await pool.query(
    "SELECT 1 FROM usuarios WHERE rol = 'admin' AND activo = true LIMIT 1",
  );

  if (rowCount) {
    console.log("[auth] Administrador local ya configurado; no se crea otro.");
    return;
  }

  const hash = await bcrypt.hash(password, 12);
  // Si dos instancias arrancan a la vez, la segunda no falla: el correo ya existe.
  const creado = await pool.query(
    `INSERT INTO usuarios (email, nombre, proveedor, password_hash, rol)
     VALUES ($1, 'Administrador', 'local', $2, 'admin')
     ON CONFLICT ((lower(email))) DO NOTHING`,
    [email, hash],
  );
  if (creado.rowCount) console.log(`[auth] Administrador creado: ${email}`);
}
