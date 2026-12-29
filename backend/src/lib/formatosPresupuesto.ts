import { pool } from "../db.js";

/**
 * Estructuras de presupuesto tomadas de los libros de referencia de la firma:
 * - PPTO Ricaurte Bomberos (contraste INVIAS v1.1): presupuesto con contraste de precios.
 * - PPTO Alcantarillado pluvial CRR 8 (V3.3, SMMLV 2026): presupuesto por capítulos y APU por ítem.
 * Quedan como formatos de referencia que se diligencian registro a registro desde "Formatos".
 * Las plantillas Excel en blanco viven en frontend/public/plantillas.
 */
const FORMATOS = [
  {
    id: "formato-referencia-ppto-contraste",
    nombre: "PPTO · Presupuesto de obra con contraste de precios",
    descripcion:
      "Estructura del presupuesto con contraste INVIAS y otras entidades (referencia: PPTO Ricaurte Bomberos v1.1). " +
      "Cada registro es un ítem: cantidades y precio del presupuesto, referencia adoptada y diferencia frente al precio de referencia.",
    campos: [
      "Proyecto",
      "Capítulo",
      "Ítem",
      "Descripción",
      "Unidad",
      "Cantidad",
      "Valor unitario",
      "Valor total",
      "Código INVIAS",
      "Descripción referencia INVIAS",
      "VU referencia INVIAS",
      "Entidad de referencia",
      "Código entidad",
      "VU otras entidades",
      "Referencia adoptada (INVIAS / Otra entidad)",
      "Diferencia % presupuesto vs referencia",
      "Equivalencia (Igual / Similar / Sin referencia)",
      "Observación",
    ],
  },
  {
    id: "formato-referencia-ppto-capitulos",
    nombre: "PPTO · Presupuesto general por capítulos",
    descripcion:
      "Estructura del presupuesto general por capítulos con subtotales (referencia: PPTO Alcantarillado pluvial CRR 8). " +
      "Cada registro es un ítem del capítulo; el valor parcial es cantidad por valor unitario.",
    campos: [
      "Proyecto",
      "Capítulo",
      "Ítem",
      "Descripción",
      "Unidad",
      "Cantidad",
      "Valor unitario",
      "Valor parcial",
      "Observaciones",
    ],
  },
  {
    id: "formato-referencia-apu",
    nombre: "APU · Análisis de precio unitario",
    descripcion:
      "Estructura del análisis de precio unitario (referencia: anexo APU del PPTO Alcantarillado pluvial CRR 8). " +
      "Cada registro es un insumo del ítem en su grupo: Equipo, Materiales, Transporte o Mano de obra. " +
      "Los porcentajes de administración, imprevistos y utilidad se registran con el grupo Costos indirectos.",
    campos: [
      "Proyecto",
      "Ítem",
      "Descripción del ítem",
      "Unidad del ítem",
      "Grupo (Equipo / Materiales / Transporte / Mano de obra / Costos indirectos)",
      "Descripción del insumo",
      "Tipo o unidad",
      "Cantidad",
      "Tarifa o precio unitario",
      "Rendimiento",
      "Distancia (transporte)",
      "Jornal (mano de obra)",
      "Factor de prestaciones",
      "Porcentaje (costos indirectos)",
      "Valor parcial",
      "Observaciones",
    ],
  },
];

export async function sembrarFormatosPresupuesto() {
  for (const formato of FORMATOS) {
    await pool.query(
      `INSERT INTO formatos (id, nombre, descripcion, campos, creado_por, es_referencia)
       VALUES ($1, $2, $3, $4::jsonb, 'Sistema', true)
       ON CONFLICT (id) DO NOTHING`,
      [formato.id, formato.nombre, formato.descripcion, JSON.stringify(formato.campos)],
    );
  }
}
