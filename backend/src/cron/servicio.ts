import { HttpError } from "../http.js";
import { avisarRecordatorios, correoConfigurado } from "../lib/correo.js";
import { imapConfigurado, sincronizarCorreosEntrantes } from "../lib/correoEntrante.js";
import { almacenDeRespaldos, crearRespaldo } from "../lib/respaldo.js";
import { avisarRecordatoriosWhatsApp, whatsappConfigurado } from "../lib/whatsapp.js";
import { agruparRecordatorios } from "./modelos.js";
import { CronRepositorio } from "./repositorio.js";

/** Casos de uso ejecutados por el planificador (cron) sin sesión de usuario. */
export class CronServicio {
  constructor(private readonly repo: CronRepositorio = new CronRepositorio()) {}

  async recordatorios() {
    if (!correoConfigurado() && !whatsappConfigurado()) {
      throw new HttpError(503, "El envío de correo y WhatsApp no está configurado.");
    }

    const filas = await this.repo.tareasParaRecordatorio();
    const grupos = agruparRecordatorios(filas);

    const enviados = correoConfigurado() ? await avisarRecordatorios(grupos) : 0;
    const porWhatsApp = whatsappConfigurado() ? await avisarRecordatoriosWhatsApp(grupos) : 0;

    console.log(
      `[cron] recordatorios · ${filas.length} tareas · ${grupos.length} personas · ${enviados} correos · ${porWhatsApp} WhatsApp`,
    );
    return {
      ok: true,
      tareas: filas.length,
      personas: grupos.length,
      correosEnviados: enviados,
      whatsappEnviados: porWhatsApp,
    };
  }

  async correos() {
    if (!imapConfigurado()) {
      throw new HttpError(503, "La recepción de correo (IMAP) no está configurada.");
    }

    const resultado = await sincronizarCorreosEntrantes();
    console.log(
      `[cron] correos · ${resultado.revisados} revisados · ${resultado.registrados} registrados · ${resultado.documentos} documentos`,
    );
    return { ok: true, ...resultado };
  }

  async respaldo() {
    if (!almacenDeRespaldos()) {
      throw new HttpError(503, "El almacenamiento en Blob no está configurado.");
    }

    const resultado = await crearRespaldo();
    return { ok: true, ...resultado };
  }
}
