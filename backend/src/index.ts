import "dotenv/config";
import { app } from "./app.js";
import { pool } from "./db.js";
import { asegurarAdmin } from "./auth/admin.js";
import { asegurarEsquema } from "./lib/esquema.js";
import { rellenarHitosDeActividades } from "./lib/edtFases.js";
import { registrarDocumentosDeAdjuntosDeTodo, aprobarDocumentosDeActividadesCompletadas } from "./lib/adjuntosEdt.js";

const port = Number(process.env.PORT ?? 4000);

asegurarEsquema()
  .then(() => asegurarAdmin())
  .then(() => {
    app.listen(port, () => {
      console.log(`API RAP-16 escuchando en http://localhost:${port}/api`);
    });
    // Backfill del puente Gantt↔EDT para proyectos previos: idempotente y fuera
    // del arranque del servidor, para no bloquear ni tumbar la API si falla.
    rellenarHitosDeActividades()
      .then((hitos) => {
        if (hitos > 0) {
          console.log(`Backfill del Gantt: ${hitos} hitos sincronizados desde actividades EDT.`);
        }
      })
      .catch((err) => console.error("No se pudo ejecutar el backfill del Gantt:", err));
    // Las evidencias subidas como adjuntos antes de este vínculo también cuentan
    // como documentos de su actividad: idempotente, fuera del arranque.
    registrarDocumentosDeAdjuntosDeTodo()
      .then((documentos) => {
        if (documentos > 0) {
          console.log(`Backfill del EDT: ${documentos} adjuntos registrados como documentos.`);
        }
        // Las evidencias de actividades ya completadas no deben quedar en revisión.
        return aprobarDocumentosDeActividadesCompletadas(pool);
      })
      .then((aprobados) => {
        if (aprobados > 0) {
          console.log(`Backfill del EDT: ${aprobados} documentos aprobados por actividad completada.`);
        }
      })
      .catch((err) => console.error("No se pudo registrar los adjuntos como documentos:", err));
  })
  .catch((err) => {
    console.error("No se pudo inicializar la base de datos. ¿Está Docker arriba?", err);
    process.exit(1);
  });
