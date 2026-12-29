import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const ah =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) {
    // Mensaje con los campos exactos que fallaron, para que se vea en pantalla qué corregir.
    const partes = err.issues.slice(0, 4).map((issue) => {
      if (issue.code === "unrecognized_keys") {
        return `campos no reconocidos (${issue.keys.join(", ")}): el backend que corre es de una versión anterior, reinícialo`;
      }
      const campo = issue.path.join(".");
      return campo ? `${campo}: ${issue.message}` : issue.message;
    });
    return res.status(400).json({ error: `Datos inválidos — ${partes.join("; ")}`, detalles: err.flatten().fieldErrors });
  }

  const e = err as { code?: string; constraint?: string; message?: string };
  if (e.code === "23505")
    return res.status(409).json({ error: "Ya existe un registro con ese valor único." });
  if (e.code === "23503")
    return res.status(409).json({ error: "Referencia inválida a otro registro." });
  if (e.code === "23514")
    return res.status(400).json({ error: "Un valor no cumple las reglas del negocio." });

  console.error(`[API 500] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: "Error interno" });
}
