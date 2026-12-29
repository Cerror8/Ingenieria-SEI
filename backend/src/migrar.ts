// Aplica las migraciones del esquema una vez (por ejemplo, antes de desplegar):
//   npm run db:migrar   (usa DATABASE_URL)
// El servidor también las aplica solo al arrancar si la base no está en la versión actual.
import { pool } from "./db.js";
import { asegurarEsquema, ESQUEMA_VERSION } from "./lib/esquema.js";

try {
  await asegurarEsquema();
  console.log(`[esquema] Base al día (versión ${ESQUEMA_VERSION}).`);
} finally {
  await pool.end();
}
