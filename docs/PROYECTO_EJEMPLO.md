# Proyecto de ejemplo: guía de uso, análisis y alcance

- **Fecha:** 2026-11-11
- **Versión del documento:** 1.0
- **Módulo:** Proyectos de SE Ingeniería SAS
- **Público:** administradores que crean el ejemplo y usuarios que lo consultan

Este documento explica cómo crear y recorrer el proyecto de ejemplo, qué muestra cada pestaña, qué se puede analizar hoy y qué falta implementar. La ficha del ejemplo queda con **todos los campos del proyecto diligenciados**; las pestañas que dependen de registros propios (EDT, Gantt, presupuesto, documentos e informes) arrancan vacías y se alimentan con el recorrido de la sección 4.

## 1. Qué es el proyecto de ejemplo

Es un registro guía de un contrato de interventoría, creado bajo demanda por un administrador. No es una semilla automática ni un dato demo: sólo existe si alguien pulsa el botón. Sirve para:

- Ver cómo se ve un proyecto con información completa en la lista, el resumen y el dashboard.
- Practicar el diligenciamiento del EDT por etapas, el cronograma, los movimientos financieros, los documentos y los informes.
- Comparar un proyecto real contra una estructura conocida.

El ejemplo se crea **sin registros vinculados**. Eso permite eliminarlo sin romper dependencias y evita llenar la base con información que nadie pidió.

## 2. Cómo crearlo

1. Inicia sesión con un usuario de rol **admin**.
2. Entra a **Proyectos → Ver proyectos**.
3. En el encabezado, pulsa **Proyecto de ejemplo** (icono de libro, a la izquierda de **Nuevo proyecto**).
4. El sistema responde con un aviso:
   - Si es la primera vez: `Proyecto de ejemplo INT-EJEMPLO-001 creado. Ábrelo, revisa sus pestañas y en EDT pulsa "Completar plantilla" para cargar las tres etapas.`
   - Si ya existía: `El proyecto de ejemplo INT-EJEMPLO-001 ya existe; puedes abrirlo para repasar el registro.`
5. Abre el proyecto con el icono del ojo (**Ver detalle**) o con el lápiz (**Editar**).

Notas de comportamiento:

- La creación es **idempotente**: pulsar varias veces no duplica el proyecto.
- Si el ejemplo ya existía pero no tenía líder asignado, el botón completa ese campo con el administrador que lo pulsa.
- El identificador es fijo: `INT-EJEMPLO-001`.
- El botón sólo lo ve un administrador; la API también exige rol admin.

## 3. Ficha completa del ejemplo

Todos los campos del proyecto quedan con valor. Las fechas se calculan respecto al día de creación; se muestra el resultado para una creación el **2026-11-11**.

| Campo | Valor del ejemplo | Dónde se ve |
|---|---|---|
| Identificador | `INT-EJEMPLO-001` | Lista de proyectos, encabezado del detalle |
| Nombre | Interventoría técnica, administrativa y financiera al contrato de obra 2026-045 | Lista y resumen |
| Nombre corto | `EJEMPLO-INT-045` | Lista, resumen, ficha de edición |
| N.º de contrato | `INT-2026-045` | Lista, resumen |
| Entidad contratante | Alcaldía Municipal de Pasto | Resumen |
| Entidad contratista | SE Ingeniería SAS | Resumen |
| Organizadores | SE Ingeniería SAS | Resumen |
| Línea / área | Interventoría de obra | Lista, resumen y filtros |
| Dependencia / área responsable | Dirección de Interventoría | Resumen |
| Responsable | Coordinación de Interventoría | Lista, resumen y filtros |
| Líder del proyecto | UUID del administrador que crea el ejemplo | Asignación y ficha de edición |
| Estado | En ejecución | Lista, badges y dashboard |
| Avance técnico | 38 % | Resumen, seguimiento y dashboard |
| Ejecución presupuestal | 32 % | Resumen, seguimiento, presupuesto y dashboard |
| Valor total del contrato | $480.000.000 COP | Lista, resumen y presupuesto |
| Presupuesto de negociación | $500.000.000 COP | Pestaña Presupuesto |
| Presupuesto de ejecución | $460.000.000 COP | Pestaña Presupuesto |
| Presupuesto de alerta | $440.000.000 COP | Pestaña Presupuesto |
| Fecha de asignación | 2026-07-04 (creación − 130 días) | Resumen |
| Fecha de inicio | 2026-07-14 (creación − 120 días) | Resumen y presupuesto |
| Fecha de fin | 2027-07-14 (creación + 245 días) | Resumen, lista y presupuesto |
| Días restantes | 245 (fijados al crear el ejemplo) | Dashboard global, tarjeta de próximos a finalizar |
| Estructura documental | Interventoría a consultoría (`interventoria-consultoria`) | Pestaña Documentos |
| Objetivo general | Ejemplo guía: registro completo de un contrato de interventoría con entidades, fechas, presupuestos y checklist EDT por etapas. | Resumen |
| Creado por | Nombre del administrador que crea el ejemplo | Resumen |
| Fecha de creación | Fecha y hora en que se crea el ejemplo | Resumen |

Lectura de los presupuestos: el valor negociado fue de $500.000.000, el contrato quedó en $480.000.000, la ejecución proyectada es de $460.000.000 y la alerta se dispara al superar $440.000.000. Con 32 % de ejecución, el valor ejecutado que muestra la pestaña Presupuesto es $153.600.000, todavía por debajo del umbral de alerta.

## 4. Recorrido guiado para usarlo

El orden recomendado es: Resumen → EDT → Gantt → Presupuesto → Documentos → Informes → Seguimiento → Auditoría.

### 4.1 Resumen

Muestra cuatro tarjetas (avance técnico, ejecución presupuestal, inicio y fin), la información contractual completa y el objetivo general. Con el ejemplo recién creado ya se ve todo diligenciado: no hay campos vacíos ni “Sin registro” salvo que se edite y se borre un valor.

### 4.2 EDT

1. Entra a la pestaña **EDT**.
2. Pulsa **Completar plantilla**. El sistema siembra las tres etapas del formato SAC-PI031.
3. La siembra es idempotente: si ya hay actividades, sólo agrega las que faltan y no duplica las existentes.
4. Cada etapa muestra su propio avance: total, completadas, vencidas y porcentaje. Una actividad vencida es la que tiene fecha de cumplimiento anterior a hoy y no está completada.

Contenido que carga la plantilla (20 actividades, 6 / 8 / 6):

| Etapa | Actividades principales y subproductos |
|---|---|
| 1. Preconstructiva (6) | Revisión de información básica, estudios y diseños (con “Consolidar observaciones y solicitudes de ajuste”); Acta de inicio y socialización del contrato; Planificación de la interventoría (con “Cronograma detallado y matriz de riesgos”); Informe preconstructivo inicial |
| 2. Constructiva (8) | Informe mensual preconstructivo (con “Llenar formato de planillas y resumen general”); Informe mensual constructivo 2; Informes semanales (con “Producto no. 5”); Actas de reunión (con Acta 15 y Acta 16) |
| 3. Cierre (6) | Informe final de interventoría; Acta de liquidación y recibo a satisfacción; Cierre documental y financiero (con “Entrega del expediente documental” y “Paz y salvo y garantías”); Lecciones aprendidas y retroalimentación |

Reglas que conviene probar con el ejemplo:

- Una actividad principal **no se puede completar** mientras tenga subproductos sin completar.
- Un subproducto **no puede tener subproductos propios**.
- El subproducto debe pertenecer a la misma etapa que su actividad principal.
- Si la actividad principal ya está completada, primero hay que reabrirla para cambiar el estado de un subproducto.

Para dejarlo “vivo”: asigna responsables y fechas a las actividades de la etapa 1, marca “Acta de inicio” como Completado y deja la etapa 2 en ejecución. La barra de avance por etapa se mueve de inmediato.

### 4.3 Gantt

El cronograma es CRUD real: **Nueva actividad**, editar y eliminar. Campos del formulario: actividad, responsable, mes de inicio, mes de fin, avance (%), estado (Completada, En curso, Pendiente, Retrasada) y marca de hito. El mes de fin no puede ser anterior al de inicio.

Actividades sugeridas para que el cronograma acompañe al ejemplo (los meses se interpretan en el año de inicio del proyecto; para una creación el 2026-11-11, ese año es 2026):

| Actividad | Responsable | Inicio | Fin | Avance | Estado | Hito |
|---|---|---|---|---|---|---|
| Acta de inicio y socialización | Coordinación de Interventoría | Julio | Julio | 100 % | Completada | Sí |
| Revisión y aprobación de diseños | Equipo técnico | Agosto | Septiembre | 100 % | Completada | No |
| Interventoría técnica de obra | Residente de interventoría | Septiembre | Diciembre | 65 % | En curso | No |
| Control financiero y actas parciales | Coordinación financiera | Julio | Diciembre | 50 % | En curso | No |
| Informe final y acta de liquidación | Coordinación de Interventoría | Diciembre | Diciembre | 0 % | Pendiente | Sí |

El Gantt usa un eje de doce meses etiquetado con el año de inicio. Si el contrato cruza de año, las actividades posteriores a diciembre se siguen dibujando en el mismo eje; el eje multianual está en la lista de pendientes de la sección 6.

### 4.4 Presupuesto

La pestaña muestra:

- Cuatro tarjetas: presupuesto de negociación, de ejecución, de alerta y valor total del contrato.
- Comparación **Presupuesto vs. tiempo y desarrollo**: porcentaje de tiempo transcurrido, avance técnico y ejecución presupuestal, con notas de advertencia cuando la ejecución supera el avance técnico en más de 10 puntos o cuando se supera el presupuesto de alerta.
- **Desembolsos y cobro de actas parciales**: total desembolsado, total de actas parciales y tabla de movimientos con fecha, clase, número de acta, concepto, valor y acciones.

Acciones disponibles:

- **Ajustar presupuestos**: edita negociación, ejecución y alerta. El valor total del contrato se cambia desde **Editar proyecto**.
- **Registrar movimiento**: crea un Desembolso o un Acta parcial; el número de acta sólo aplica a las actas parciales.
- Eliminar un movimiento con confirmación.

Movimientos sugeridos para que la tabla y los totales tengan datos (suman $153.600.000, equivalente al 32 % ejecutado):

| Fecha | Clase | N.º de acta | Concepto | Valor |
|---|---|---|---|---|
| 2026-07-20 | Desembolso | No aplica | Anticipo contractual (20 %) | $96.000.000 |
| 2026-09-15 | Acta parcial | 1 | Acta parcial de avance 1 | $33.600.000 |
| 2026-10-30 | Acta parcial | 2 | Acta parcial de avance 2 | $24.000.000 |

Cómo ver la alerta roja: el valor ejecutado se obtiene de multiplicar el valor total por el porcentaje de ejecución. Con 32 % son $153.600.000, por debajo de los $440.000.000 de alerta. Para probar el estado crítico:

- Baja el **presupuesto de alerta** por debajo de $153.600.000 con **Ajustar presupuestos** (por ejemplo, $150.000.000), o
- Sube **Ejecución presupuestal (%)** a 95 en **Editar proyecto**; el ejecutado sería $456.000.000 y superaría la alerta.

Importante: hoy el porcentaje de ejecución es un dato del proyecto y los movimientos son un registro aparte. La conciliación automática entre ambos está pendiente (sección 6).

### 4.5 Documentos

La estructura asignada es **Interventoría a consultoría**, con carpetas de administración, finanzas, documentación contractual, ejecución, comunicaciones, calidad e informes. Acciones:

- **Cargar documento**: sube un archivo y lo clasifica por tipo, carpeta, versión, fecha y número de documento.
- **Actualizar desde ZIP**: carga un paquete de carpetas y archivos; el sistema informa cuántos se reemplazaron, crearon, quedaron sin cambios u omitieron.
- **Descargar ZIP**: descarga el repositorio del proyecto.
- Dentro de la pestaña se pueden crear carpetas y mover documentos; cada documento conserva versiones e histórico.

Sugerencia: sube un acta de inicio, un informe mensual y un acta parcial en sus carpetas correspondientes para ver el checklist documental y el ZIP con contenido.

### 4.6 Informes

El flujo es jerárquico:

1. **Semanal**: es el único que se crea manualmente. Se elige proyecto, período (desde/hasta) y se describe la actividad de la semana.
2. **Mensual**: se consolida a partir de los informes semanales cuya fecha de inicio cae en el mes elegido.
3. **Trimestral**: se consolida a partir de los informes mensuales del trimestre elegido.

El consolidado se puede regenerar; si ya existe para el mismo período, se actualiza en lugar de duplicarse. Si no hay informes de origen, el consolidado se crea con la nota “Sin informes … registrados”, sin bloquear la operación.

Para probar con el ejemplo, crea tres informes semanales (por ejemplo, 2026-08-03 a 2026-08-07, 2026-08-10 a 2026-08-14 y 2026-09-07 a 2026-09-11), consolida **Mensual** de agosto de 2026 y luego **Trimestral** del trimestre 3 de 2026.

### 4.7 Seguimiento

Muestra cuatro tarjetas con barra y cifra: avance técnico, avance presupuestal, actividades del cronograma y entregables aprobados. El avance técnico se actualiza con un control deslizante y el botón **Actualizar avance**; el valor se guarda en el proyecto y alimenta el dashboard y la comparación presupuestal. La lista de actividades sale del Gantt y permite saltar a **Gestionar en Gantt**.

La tarjeta **Curva S** compara el avance acumulado programado con el real, en dos gráficos: técnico y ejecución presupuestal. La línea programada se calcula en vivo (ponderada por la duración de las actividades del Gantt, o lineal entre las fechas del contrato si no hay actividades); la real sale de los cortes diarios que la API guarda cada vez que cambia el avance o la ejecución. El indicador superior resume si el proyecto está adelantado o atrasado y por cuántos días equivalentes. Con el ejemplo recién creado la curva ya se dibuja: la parte programada es completa y la real arranca en el corte del día.

El control manual sólo aparece cuando el proyecto no tiene actividades. Si existen actividades del EDT o del Gantt, el porcentaje se calcula solo con sus estados y la tarjeta muestra únicamente la cifra y la barra con la etiqueta «Automático desde EDT» o «Automático desde Gantt».

### 4.8 Auditoría

Registra las acciones del proyecto. El ejemplo deja al menos el evento de creación con usuario, fecha y detalle. El botón **Exportar** aún no tiene acción asociada.

## 5. Qué se puede ver en análisis

| Vista | Qué analiza | Con el ejemplo recién creado | Después de diligenciarlo |
|---|---|---|---|
| Dashboard global | 7 KPIs (total, activos, finalizados, retrasados, avance promedio, ejecución promedio, líneas activas), filtros por año, línea, estado, responsable y período; dona por estado; avance de activos; ejecución presupuestal por proyecto; proyectos por línea; próximos a finalizar; alertas de indicadores | El ejemplo suma en total, activos, avance promedio, ejecución promedio y línea; aparece en “Próximos a finalizar” con 245 días | Los promedios y gráficos se mueven con cada avance y presupuesto; las alertas requieren indicadores |
| Dashboard del proyecto | Resumen con avance técnico, ejecución presupuestal, fechas y datos del contrato | 38 % técnico, 32 % financiero y la ficha completa | Las barras y los datos cambian con cada actualización del proyecto |
| Seguimiento | Cuatro tarjetas: avance técnico, presupuestal, actividades y entregables; curva S técnica y presupuestal; tabla del cronograma | Actividades y entregables en cero; la curva programada ya se dibuja y la real arranca en el corte del día | Refleja el Gantt, los documentos y el avance guardado; la curva real gana puntos con cada actualización |
| EDT | Avance por etapa, actividades completadas, vencidas y porcentaje | Vacío hasta cargar la plantilla | Muestra 6/8/6 y el avance de cada etapa; las vencidas se resaltan |
| Gantt | Línea de tiempo por meses, hitos, estados y avance por actividad | Vacío | Visualiza el cronograma y los hitos |
| Presupuesto | Negociación vs. ejecución vs. alerta; tiempo vs. avance técnico vs. ejecución; advertencias; desembolsos y actas | Cuatro tarjetas y comparación con 32 %; movimientos en cero | Totales de desembolsos y actas, y alerta roja si se supera el umbral |
| Formatos | Valores de referencia y análisis de tablas de archivos Excel/CSV (materiales, instrumentos y otras tablas) | Independiente del proyecto; disponible si hay valores cargados | Permite analizar tablas y prellenar registros, pero aún no se integra al presupuesto del proyecto |
| Informes | Semanal, mensual y trimestral; consolidación jerárquica | Sin informes | Se ven los consolidados y su contenido |
| Auditoría | Eventos por proyecto | Evento de creación | Suma cada edición, carga y movimiento |

Análisis que **sí** se pueden hacer hoy con el ejemplo:

- Comparar tiempo consumido contra avance técnico y ejecución presupuestal.
- Detectar desviaciones: ejecución por encima del avance técnico o superación del presupuesto de alerta.
- Ver el peso del proyecto dentro del portafolio (estado, línea, avance y ejecución).
- Revisar el cumplimiento del checklist EDT por etapa y las actividades vencidas.
- Ver la evolución de los informes semanales a mensuales y trimestrales.

## 6. Qué falta implementar

| # | Funcionalidad | Estado actual | Qué falta | Prioridad |
|---|---|---|---|---|
| 1 | Seguimiento automático | El avance técnico se captura con un control manual; el porcentaje de ejecución también es un dato manual | Calcular avance desde tareas, EDT y cronograma; recalcular ejecución desde movimientos | Alta |
| 2 | Valores de referencia en el proyecto | Formatos permite analizar tablas Excel/CSV, pero no llevarlas al proyecto | Convertir materiales e instrumentos en ítems “Otros” del proyecto y sumarlos al presupuesto | Alta |
| 3 | Análisis financiero ampliado | Hay tarjetas, comparación y movimientos, sin conciliación | Pagos por entidad contratante, ingresos vs. gastos, informe de déficit rojo/verde y contrapartidas | Alta |
| 4 | Antecedentes del proyecto | Módulo en pausa: oculto del menú y de las pestañas (`ANTECEDENTES_VISIBLE`), con la vista y la API conservadas | Reactivar la asociación de antecedentes desde el detalle sin duplicar documentos | Baja |
| 5 | Exportar auditoría | El botón existe sin acción | Exportar el listado a Excel/CSV/PDF | Media |
| 6 | Validación documental | El checklist EDT controla actividades, no documentos | Marcar documentos obligatorios por carpeta y alertar faltantes | Media |
| 7 | Gantt multianual | Eje de doce meses con el año de inicio | Eje que cruce años y fechas completas en lugar de sólo mes | Media |
| 8 | Días restantes | Se fijan al crear el proyecto | Recalcular desde la fecha de fin en cada consulta o con tarea programada | Baja |
| 9 | Presupuesto por rubros | El presupuesto es global | Ítems/rubros con valores unitarios y totales | Baja |

Aclaraciones de alcance:

- La ficha **FR-019** fue retirada del flujo y no debe reincorporarse.
- El proyecto de ejemplo no crea documentos, informes ni desembolsos; esas pestañas se alimentan con el recorrido de la sección 4. Al crearlo (o al crear cualquier proyecto) sí se siembran las fases y el checklist EDT según el tipo de contrato.
- La conciliación automática entre porcentaje de ejecución y movimientos es parte del punto 1/3, no un comportamiento esperado hoy.

## 7. Borrado y reinicio

- El ejemplo recién creado **se puede eliminar**: menú de tres puntos → **Eliminar proyecto** (sólo admin), confirmando el código exacto `INT-EJEMPLO-001`.
- Si hay registros vinculados, el diálogo muestra el conteo por tipo (documentos, indicadores, actividades del Gantt, actividades del EDT, tareas de tablero e informes) y bloquea el botón. Para continuar hay que marcar **«Entiendo que esta acción borra también los registros relacionados»**; entonces el botón cambia a **Eliminar con cascada** y vuelve a exigir el código exacto.
- La cascada borra en una sola transacción: documentos (sus archivos físicos quedan en el almacenamiento), informes vinculados por código o por nombre, indicadores, actividades del Gantt, actividades y fases del EDT, tableros y sus tareas.
- No bloquean ni se pierden en silencio: las **tareas personales** de los usuarios se conservan y quedan sin proyecto asociado. Los **desembolsos, ítems de presupuesto y cortes de la curva S** se eliminan con el proyecto.
- La auditoría guarda el proyecto y los conteos previos y marca el borrado como `— (cascada)` cuando se usó este modo.
- Para reiniciar la práctica: elimina el ejemplo, vuelve a pulsarlo y repite el recorrido. Si sólo se quiere limpiar el checklist EDT, se pueden borrar las actividades desde la pestaña EDT.

## 8. Publicación en Vercel

- El código del botón, el endpoint y este documento se publican con **commit + push**; Vercel reconstruye frontend y backend.
- El **proyecto de ejemplo no viaja con el despliegue**: es un registro de la base de datos. En producción hay que entrar como admin y pulsar **Proyecto de ejemplo** una vez.
- No se requieren variables de entorno nuevas ni cambios de credenciales para esta funcionalidad.
- El endpoint exige sesión de administrador; si el botón no aparece, revisa el rol del usuario. Si aparece y falla, revisa que el backend desplegado incluya la ruta `/proyectos/ejemplo`.

## 9. Checklist rápido

- [ ] Crear el ejemplo como admin.
- [ ] Revisar que la ficha del Resumen no tenga campos vacíos.
- [ ] Cargar la plantilla EDT y comprobar 6 / 8 / 6.
- [ ] Completar una actividad principal con subproductos pendientes y ver el bloqueo.
- [ ] Crear las cinco actividades sugeridas del Gantt.
- [ ] Registrar los tres movimientos sugeridos del presupuesto.
- [ ] Subir al menos un documento a una carpeta.
- [ ] Crear tres informes semanales y consolidar mensual y trimestral.
- [ ] Mover el avance técnico y ver el cambio en el dashboard.
- [ ] Probar la alerta roja bajando el presupuesto de alerta o subiendo la ejecución.
- [ ] Revisar la auditoría del proyecto.
- [ ] Opcional: eliminar el ejemplo y volver a crearlo.

## 10. Documentos relacionados

- `docs/CHECKLIST_EDT.md`: alcance y estado de los checklists EDT por tipo de contrato.
- `docs/TABLEROS_EDT.md`: fases como tableros, tablero general, Mi tablero, sincronización y urgencias.
- `docs/BASE_DE_DATOS.md`: esquema y tablas del sistema.
- `docs/AUTENTICACION.md`: sesión, roles y permisos.
- `docs/WHATSAPP.md`: canal opcional de notificaciones (no implementado).
