import { registrarAuditoria } from "../audit.js";
import { HttpError } from "../http.js";
import type { CambiosContacto, DatosContacto } from "./modelos.js";
import { ContactosRepositorio } from "./repositorio.js";

export class ContactosServicio {
  constructor(
    private readonly usuario: string,
    private readonly repo: ContactosRepositorio = new ContactosRepositorio(),
  ) {}

  async listar(busca: string) {
    return { contactos: await this.repo.listar(busca) };
  }

  async crear(datos: DatosContacto) {
    if (await this.repo.existeEmail(datos.email)) {
      throw new HttpError(400, "Ya existe un contacto externo con ese correo.");
    }

    const contacto = await this.repo.crear(datos, this.usuario);

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Creación",
      entidad: "Contacto externo",
      registro: datos.email,
      nuevo: datos.nombre,
    });

    return { contacto };
  }

  async actualizar(id: string, datos: CambiosContacto) {
    const actual = await this.repo.buscar(id);
    if (!actual) throw new HttpError(404, "Contacto externo no encontrado");

    if (datos.email && datos.email !== actual.email) {
      if (await this.repo.existeEmail(datos.email, id)) {
        throw new HttpError(400, "Ya existe un contacto externo con ese correo.");
      }
    }

    const contacto = await this.repo.actualizar(id, datos);
    await this.repo.sincronizarResponsableEdt(id, datos.nombre ?? null);

    await registrarAuditoria({
      usuario: this.usuario,
      accion: "Actualización",
      entidad: "Contacto externo",
      registro: contacto?.email ?? actual.email,
      previo: actual.nombre,
      nuevo: contacto?.nombre ?? actual.nombre,
    });

    return { contacto };
  }
}
