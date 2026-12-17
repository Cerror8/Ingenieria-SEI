import assert from "node:assert/strict";
import test from "node:test";
import {
  fechaCorteDomingo,
  saldoPorCorteDomingo,
  TASA_ADMINISTRACION_OBRA,
  totalContractual,
} from "../dist/presupuesto/reglas.js";

test("Obra suma ítems APU, indirectos y otros, sin contar filas EDT", () => {
  const lineas = [
    { clase: "Actividad EDT", cantidad: 1, valorUnitario: 9999 },
    { clase: "Item", cantidad: 2, valorUnitario: 100 },
    { clase: "Indirecto", cantidad: 1, valorUnitario: 20 },
    { clase: "Otro", cantidad: 1, valorUnitario: 5 },
  ];
  assert.equal(TASA_ADMINISTRACION_OBRA, 25);
  assert.equal(totalContractual("Obra", lineas), 275);
});

test("Interventoría y Consultoría suman indirectos y otros, no ítems APU", () => {
  const lineas = [
    { clase: "Item", cantidad: 5, valorUnitario: 100 },
    { clase: "Indirecto", cantidad: 2, valorUnitario: 30 },
    { clase: "Otro", cantidad: 1, valorUnitario: 10 },
  ];
  assert.equal(totalContractual("Interventoría", lineas), 70);
  assert.equal(totalContractual("Consultoría", lineas), 70);
});

test("fecha de corte cierra el domingo de la semana", () => {
  assert.equal(fechaCorteDomingo("2026-12-14"), "2026-12-20");
  assert.equal(fechaCorteDomingo("2026-12-20"), "2026-12-20");
});

test("movimientos agrupan ingresos y egresos por domingo y acumulan saldo", () => {
  const cortes = saldoPorCorteDomingo([
    { fecha: "2026-12-14", tipo: "Ingreso", valor: 1000 },
    { fecha: "2026-12-18", tipo: "Egreso", valor: 250 },
    { fecha: "2026-12-21", tipo: "Egreso", valor: 100 },
  ]);
  assert.deepEqual(cortes, [
    { fechaCorte: "2026-12-20", ingresos: 1000, egresos: 250, saldo: 750, saldoAcumulado: 750 },
    { fechaCorte: "2026-12-27", ingresos: 0, egresos: 100, saldo: -100, saldoAcumulado: 650 },
  ]);
});
