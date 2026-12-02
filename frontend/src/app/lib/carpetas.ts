// Las rutas documentales son largas; en pantalla se muestra sólo la carpeta
// final y la ruta completa queda en el atributo title.
export function nombreCarpeta(ruta: string | null | undefined): string {
  if (!ruta) return "";
  const partes = ruta.split("/").filter(Boolean);
  return partes[partes.length - 1] ?? ruta;
}
