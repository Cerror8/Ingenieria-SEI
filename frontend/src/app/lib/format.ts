export const fmt = (n: number | null | undefined) =>
  typeof n === "number" && Number.isFinite(n) ? "$" + n.toLocaleString("es-CO") : "—";
