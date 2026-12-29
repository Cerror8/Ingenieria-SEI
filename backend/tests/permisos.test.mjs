import assert from "node:assert/strict";
import test from "node:test";
import { esAdministrativo, permisosDe, puede, ROLES } from "../dist/auth/permisos.js";

test("el contador tiene la contabilidad y la caja menor de todos los proyectos", () => {
  assert.equal(puede({ rol: "contador" }, "finanzas"), true);
  assert.equal(puede({ rol: "contador" }, "todos_los_proyectos"), true);
  assert.equal(puede({ rol: "contador" }, "usuarios"), false);
  assert.equal(esAdministrativo({ rol: "contador" }), false);
});

test("todos los roles internos manejan la contabilidad de obra; el externo no", () => {
  const conFinanzas = ROLES.filter((rol) => puede({ rol }, "finanzas"));
  assert.deepEqual(conFinanzas, ["admin", "licitador", "contador", "usuario"]);
});

test("la IA es para todos los roles", () => {
  assert.deepEqual(ROLES.filter((rol) => puede({ rol }, "ia")), [...ROLES]);
});

test("el licitador tiene los permisos del administrador", () => {
  assert.deepEqual([...permisosDe("licitador")], [...permisosDe("admin")]);
});

test("el externo solo tiene la IA", () => {
  assert.deepEqual([...permisosDe("externo")], ["ia"]);
  assert.equal(puede({ rol: "externo" }, "todos_los_proyectos"), false);
  assert.equal(puede(null, "finanzas"), false);
});
