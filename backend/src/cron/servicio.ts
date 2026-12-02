import { HttpError } from "../http.js";
import {
  adminsParaCorreo,
  avisarRecordatorios,
  avisarRecordatoriosEdt,
  correoConfigurado,
} from "../lib/correo.js";
import { imapConfigurado, sincronizarCorreosEntrantes } from "../lib/correoEntrante.js";
import { almacenDeRespaldos, crearRespaldo } from "../lib/respaldo.js";
import { avisarRecordatoriosWhatsApp, whatsappConfigurado } from "../lib/whatsapp.js";
import { agruparRecordatorios, agruparRecordatoriosEdt } from "./modelos.js";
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
    const filasEdt = await this.repo.actividadesEdtParaRecordatorio();

    // Las tareas espejo del EDT se avisan una sola vez, con el digest del EDT.
    const gruposCorreo = agruparRecordatorios(
      filas.filter((fila) => !fila.edtActividadId),
    );
    const gruposEdt = agruparRecordatoriosEdt(filasEdt, await adminsParaCorreo());

    let enviados = 0;
    if (correoConfigurado()) {
      enviados += await avisarRecordatorios(gruposCorreo);
      enviados += await avisarRecordatoriosEdt(gruposEdt);
    }
    const porWhatsApp = whatsappConfigurado() ? await avisarRecordatoriosWhatsApp(grupos) : 0;

    console.log(
      `[cron] recordatorios · ${filas.length} tareas · ${filasEdt.length} EDT · ${grupos.length} personas · ${enviados} correos · ${porWhatsApp} WhatsApp`,
    );
    return {
      ok: true,
      tareas: filas.length,
      edt: filasEdt.length,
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
