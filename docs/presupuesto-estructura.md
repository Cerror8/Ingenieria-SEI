# Estructura inicial del presupuesto por proyecto

## Fuentes revisadas

- `PPTO_Ricaurte_Bomberos_contraste_INVIAS_v1.1.xlsx`: la hoja `PRESUPUESTO` contiene la EDT contractual y sus renglones (ítem, descripción, unidad, cantidad, valor unitario y total). Las columnas de referencia INVIAS y otras entidades son comparación técnica y deben guardarse como fuente de referencia, no sumarse al valor contractual. `PARETO` es análisis derivado; `FUENTES Y NOTAS` documenta criterios y limitaciones.
- Los cinco libros INVIAS 2026-I corresponden a las provincias Centro, Centro Occidente, Costa, Norte y Sur. Comparten estructura: `APU BASE`/hojas codificadas para los análisis y catálogos `EQUIPO`, `MATERIALES`, `MANO DE OBRA` y `TRANSPORTE`. Las cantidades son rendimientos por unidad de actividad; cada recurso aporta rendimiento × precio unitario al costo unitario del APU. Los precios dependen de la región y publicación elegidas.
- El formato ADM-DOC-012 aporta el libro de movimientos: fecha, clasificación, tercero, actividad, descripción, ingreso, egreso, deudas/saldo, factura y observaciones. El saldo debe poder sumar ingresos y restar egresos.

## Modelo de datos incorporado

- `proyecto_presupuesto_lineas`: árbol de actividades EDT, ítems, indirectos y otros. Guarda código, unidad, cantidad, precio, vínculo/código APU, región y fuente. Las categorías son texto para permitir nuevos rubros sin migraciones.
- `catalogo_apu` y `catalogo_apu_recursos`: catálogo regional/versionado que permite incorporar APUs gradualmente y mantener separados los precios de cada provincia y publicación.
- `proyecto_presupuesto_recursos`: recursos de cada análisis APU en equipo, mano de obra, materiales y transporte. Guarda código, unidad, rendimiento, precio y subtotal calculado.
- `proyecto_presupuesto_movimientos`: libro de ingresos y egresos inspirado en ADM, con clasificación abierta, proveedor/tercero, actividad, factura y observaciones. El monto se ingresa positivo y se calcula con signo según tipo.
- `backend/src/presupuesto/reglas.ts`: totales por tipo contractual y cierre semanal en domingo.

Los cinco catálogos regionales 2026-I ya se importaron en la base local. Para repetir la carga de forma idempotente, ubica los libros en `APU_NARIÑO INVIAS 2026-I` bajo `D:\Ingenieria SEI\Comienzo ING`, previsualiza con `node --expose-gc scripts/importar-apus-invias.mjs --dry-run` desde `frontend`, y ejecuta `npm run import:apus` desde `frontend`. La importación actual contiene 527 códigos por provincia y 4.374 recursos por libro; tres códigos por provincia carecen de precio/desglose en el Excel fuente y se muestran como pendientes.

Para Obra, el total contractual considera ítems APU, administración automática del 25% sobre el costo directo, indirectos y otros. Para Interventoría y Consultoría considera indirectos y otros; las actividades EDT organizan el alcance y no duplican el valor. Las categorías iniciales de indirectos son editables/extendibles.

## Tasa administrativa confirmada

La tasa administrativa acordada para iniciar la implementación es 25%, aplicada al costo directo APU en contratos de Obra. El PDF también conserva una mención textual al 23%, aunque su valor calculado corresponde al 25%; se mantiene registrada esta diferencia de origen. El archivo de contraste también señala diferencias de transcripción entre PDF y Excel, así que la carga debe conservar los valores fuente y marcarlos para revisión cuando no coincidan.

La curva S debe agregarse por semanas cerradas el domingo. La serie financiera real sale del libro de movimientos y el valor ganado físico debe asociarse al avance/cantidad ejecutada de cada ítem; la diferencia solicitada se calcula como valor ejecutado menos costo real.


## Seleccion de recursos APU por item

Cada item del presupuesto selecciona un APU y permite activar de uno a cuatro grupos de recursos: Equipo, Mano de obra, Material y Transporte. Con los cuatro grupos activos se conserva el precio unitario oficial del APU; al seleccionar solo algunos, el precio se calcula sumando los aportes de esos grupos. Al guardar, solo se copian al proyecto los recursos seleccionados. El formulario no solicita una actividad EDT adicional.

La carga de Excel se realiza desde el selector del APU, interpreta el libro localmente y agrega analisis a una publicacion Personalizado, sin reemplazar la fuente INVIAS 2026-I. Reconoce indices del formato regional INVIAS y tablas genericas en hojas cuyo nombre incluya APU con encabezados de codigo, descripcion, unidad y valor/precio unitario. Los recursos detallados se extraen del formato regional; el formato generico conserva el precio y la identificacion del APU, pero no ofrece desglose por grupos.

## Contabilidad de obra y exportacion ADM-DOC-012

La seccion Contabilidad de obra mantiene en la plataforma el registro por fecha, clasificacion, tercero/proveedor, actividad, descripcion, ingresos, egresos, deudas, factura y observaciones. El saldo de caja suma ingresos y resta egresos; las deudas se muestran por separado. Las clasificaciones iniciales se leen del catalogo Datos de la plantilla. Los registros de Mano de obra pueden incluir cargo, periodo, descripcion laboral, fechas de inicio/fin y pagos extra; un registro puede marcarse para la hoja Prestamos.

El Excel descargado parte de la plantilla ADM-DOC-012 distribuida con la aplicacion, conserva el formato y formulas de las hojas General, Mano de obra, Prestamos y Datos, limpia los movimientos de ejemplo y los completa con los datos del proyecto. La plantilla publicada se saneo para retirar nombres y cifras del archivo de ejemplo. Las formulas quedan configuradas para recalcular al abrir/guardar el libro en Excel. El libro exportado refleja los movimientos guardados al momento de descargarlo.
