import { app } from "../backend/dist/app.js";

let preparacion = null;

async function preparar() {
  if (!preparacion) {
    preparacion = (async () => {
      try {
        const [{ asegurarAdmin }, { asegurarEsquema }, { rellenarHitosDeActividades }] =
          await Promise.all([
            import("../backend/dist/auth/admin.js"),
            import("../backend/dist/lib/esquema.js"),
            import("../backend/dist/lib/edtFases.js"),
          ]);
        await asegurarEsquema();
        await asegurarAdmin();
        try {
          const hitos = await rellenarHitosDeActividades();
          if (hitos > 0) {
            console.log(`[vercel] Backfill del Gantt: ${hitos} hitos sincronizados.`);
          }
        } catch (error) {
          console.error("[vercel] Backfill del Gantt falló:", error.message);
        }
      } catch (error) {
        console.error("[vercel] No se pudo preparar el administrador:", error.message);
        preparacion = null;
      }
    })();
  }
  return preparacion;
}

export default async function handler(req, res) {
  await preparar();
  return app(req, res);
}
