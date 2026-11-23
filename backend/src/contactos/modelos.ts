export type ContactoExterno = {
  id: string;
  nombre: string;
  email: string;
  organizacion: string;
  activo: boolean;
  creadoPor: string | null;
  creadoEn: string;
};

export type DatosContacto = {
  nombre: string;
  email: string;
  organizacion: string;
};

export type CambiosContacto = Partial<DatosContacto> & { activo?: boolean };
