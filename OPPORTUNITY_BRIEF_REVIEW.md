# Opportunity Intelligence · revisión del brief 2.0

Contraste del 11-12-2026 con `AVERA-Opportunity-Intelligence-Full-Implementation-Brief-for-OpenCode.pdf` (10-12-2026, 72 páginas). Es un inventario de implementación, no una certificación de aceptación. Las páginas 39–72 son una referencia visual con datos simulados; sus números no son resultados del portal.

## 2.13 · Medición independiente · 13-12-2026

Para nuevas investigaciones `origination-2.13`, `pilot_gates` propone siete estados por concepto usando únicamente pasajes con comprobación favorable. El consentimiento es un hecho registrado, no una predicción. Se conserva `gateSnapshot` en el JSON privado de la investigación, eliminando el resto de datos de procesamiento al finalizar. Sin respuesta completa, válida y atribuible no se mide el acuerdo. Los controles generales iniciales de `analysis.ts` no se usan como predicciones. La hipótesis privada no puntúa, no decide y no se adjunta al informe del cliente.

1. El revisor asignado elige los estados en **Concepts** sin ver los propuestos. Los controles comparados comienzan vacíos si hay instantánea. El experto sí ve el resto de la investigación: la ocultación se limita a estas propuestas.
2. Al publicar, **Request → Private pilot measurements** compara siempre los estados de la versión 1 con la instantánea, incluidas coincidencias en estados pendientes. Revisar también las discrepancias y la prevalencia de pendientes antes de interpretar el porcentaje.
3. Registrar una sola vez minutos enteros positivos de investigación inicial manual y asistida observados para el mismo alcance, incluidos los controles. La API los conserva como evento privado `pilot_minutes` en orden asistido/manual. No se estiman a partir de la duración de la cola.
4. Asignar un número anónimo único y descargar el JSON de recuentos. Combinar las entradas `cases` y completar los otros indicadores mediante evaluación independiente sobre la misma edición antes de ejecutar `npm run opportunity:pilot -- <archivo.json>`. No incorporar simulaciones al piloto. Los dos indicadores siguen pendientes de observaciones reales.

## 2.12 · Verificación y panel §14.3 · 13-12-2026

Ejecutar `npm run opportunity:quality` sin red o `npm run opportunity:quality -- --public` para incluir el Banco Mundial y las fuentes de financiación. No requiere claves. El resultado es `simulation`, incluso con fuentes públicas. Los ejemplos se escogieron durante el desarrollo y no son una muestra ciega. La regresión usa un revisor simulado que siempre responde favorablemente. De 14 afirmaciones de rol se conservaron las tres válidas; de diez registros financieros se conservaron cuatro y se señalaron seis conflictos, ambigüedades o proyecciones. Los importes se cotejan como cadenas con métrica, moneda, periodo y fuente.

| Indicador | Umbral | Observación técnica |
|---|---:|---|
| Referencias válidas | 100 % | 7/7 (3 roles y 4 cifras) |
| Cita que respalda la afirmación | ≥95 % | 7/7 contra respuestas sintéticas esperadas |
| Roles incorrectos | <5 % | 0/3 conservados |
| Hechos críticos inventados | 0 | 0 en las 7 afirmaciones conservadas |
| Reproducibilidad | 100 % | 64/64 combinaciones de cobertura, con entradas reordenadas |
| Acuerdo con experto | ≥85 % | Pendiente |
| Comparables detectados | ≥80 % | 7/7 identificadores públicos preseleccionados en KE, VN y GH |
| Exclusiones geográficas | 100 % | 36/36 pares país-vía; cinco controles positivos |
| Ahorro de tiempo | ≥50 % | Pendiente |

Para el piloto, congelar las ediciones de expedientes autorizados y fijar de antemano comparables y exclusiones. Auditar independientemente todas las afirmaciones materiales, citas, roles y hechos críticos. `analysis.ts` inicializa los controles con `gateOptions`: no son predicciones de IA. Antes de medir acuerdo, registrar estados propuestos por concepto con evidencia y versión, y compararlos con una valoración independiente previa a la conciliación. Cronometrar la misma tarea y alcance manual y asistido, incluidos los tiempos de comprobación. Agregar observaciones anonimizadas con `npm run opportunity:pilot -- <archivo.json>`.

Financiación: 135/139 pasajes en la última consulta, con GIF y BII bloqueados (403). Nuevos controles de importe y moneda en NIB, plazo e impacto en EAAIF y salvaguardas y adicionalidad en DFC. En IKI, 22/22 pasajes localizados. Small: 8 enero 2027, 23:59 CET para la primera fase; solo por invitación hasta el 16 de marzo para la propuesta. Medium: 12 enero 2027, 11:59 CET. Large: 9 febrero 2027, 14:00 CET, únicamente fecha límite verificada. Las fechas reflejan la consulta, sin confirmar admisibilidad. Si cambia un pasaje requerido o se detecta una suspensión, la ventana queda sin verificar.

## Revisión del diseño y pendientes · 13-12-2026

Contraste local del texto del brief y del flujo implementado. Esta revisión prevalece sobre los inventarios históricos. Los ejemplos de la maqueta no son resultados reales ni mínimos de oportunidades que se deban generar.

| Bloque | Resultado de la revisión |
|---|---|
| §§3–4 · Datos y pasos | Campos de perfil editables y marcados; campos obligatorios contabilizados según el modo; ayudas, pasos fijos, foco y navegación móvil. Se indica qué archivos entran en la muestra, los límites y la ausencia de evidencia antes del consentimiento. Edición desde la confirmación. |
| §§5–7 · Investigación | Se pueden localizar vías por institución, instrumento, preselección, verificaciones pendientes, función complementaria y exclusión. Las 79 vías no representan 79 productos disponibles. Persisten los límites de cobertura y validación descritos en 2.11. |
| §§9–10 · Informes y expertos | Ficha clara de comité, navegación de revisión en ambos sentidos, contador de decisiones y notas pendientes, filtros en el catálogo, avisos de anexos y reconfirmación al cambiar el alcance. Imprimir desde el navegador aísla lo visible del informe; el PDF descargable sigue siendo la edición completa. |
| §12 · Diseño | DM Sans y DM Serif Display locales (Fontsource 5.3.1, OFL), controles y estados comunes en inglés técnico. Se conserva el espacio de trabajo oscuro; la superficie clara se usa en la ficha de comité y el PDF. Los avisos se muestran en contexto, no como notificaciones flotantes. |

Comprobado con el Worker aislado y Chrome: 360 px, apertura/cierre del menú, teclado y validación de la idea obligatoria, avance hasta confirmación y retorno al mercado con el valor conservado, búsqueda sin resultados y limpieza en My Opportunities, edición y eliminación de una vía filtrada sin publicar, impresión sin la cabecera de revisión, registro de políticas y navegación de experto. Formulario también a 1440 px. 84 pruebas superadas y axe-core sin infracciones en los estados muestreados; no es una certificación de accesibilidad ni de exactitud de la IA.

### Pendientes para aceptar el brief

1. **§§5–7 y 14.2.** Completar una ejecución real de principio a fin y otra con respaldo tras el límite de Groq, también en el Worker desplegado. Verificar documentos oficiales por país, convocatorias y productos concretos, especialmente GIF, BII, DEG y categorías nacionales/privadas. El orden de proveedores sigue la decisión posterior del proyecto.
2. **§§6–7 y 14.3.** Contrastar cifras, roles, citas, exclusiones, puntuaciones y estructuras financieras con expedientes autorizados, escaneos multilingües y evaluación independiente. Medir los nueve indicadores del piloto frente a la revisión humana. Los escenarios simulados no prueban estos umbrales.
3. **§§12–13.** Recorrer todos los estados con lector de pantalla y teclado, comprobar impresión en otros navegadores y caracteres poco frecuentes. Acordar conservación y borrado de documentos, instantáneas y auditorías; verificar límites de gasto y registros operativos en producción. La caducidad de anexos de revisión no es una política general de purga.
4. **§15 y entrega.** Piloto, comparación retrospectiva y precios pendientes. Renovar las capturas de las guías ilustradas tras estabilizar el diseño. Falta publicar y comprobar la versión desplegada con la ampliación del catálogo y estos cambios.

## Revisión de entrega · 12-12-2026

### 2.11 · Investigación de financiación (local)

El catálogo pasa de 55 a 79 vías y de 16 a 63 con consulta automática. Dos etapas del Worker consultan páginas oficiales predefinidas, hasta cinco simultáneas. La ficha conserva fecha, enlace, extractos y preguntas pendientes aunque la vía quede fuera de las diez comparadas. Se priorizan coincidencias geográficas, sectoriales y de instrumento sin convertirlas en elegibilidad. Los roles complementarios no admiten designación primaria ni alternativa. Las versiones personalizadas pueden importar las vías ausentes a un borrador. La interfaz técnica sigue en inglés.

Prueba pública sin proveedores de IA (KE sintético): 56 consultas, 129/133 pasajes localizados, 61/63 vías completas en cuanto a texto solicitado. GIF y BII bloquearon la consulta automática (403). Las 16 vías restantes del catálogo son categorías sin comprobación automática. El perfil de DEG es histórico (2019). Ni el mandato ni la coincidencia textual acreditan convocatorias vigentes, disponibilidad de capital o aprobación.

### Actualización 2.10 · prevalece sobre la matriz histórica

- Comité: ficha preliminar común para web y PDF, sin ordenar por intervalos. Separa decisión, puntuación, cobertura, confianza, madurez, vía principal y siguiente comprobación con responsable y plazo cuando constan. Dictamen PDF con orden del experto, obstáculos y condiciones.
- §§12.4 y 14: en Chrome a 360 px, axe-core 4.10.3 detectó contraste de 3,87:1 en selectores y navegación horizontal sin foco. Corregidos. Sin infracciones automáticas WCAG 2.0/2.1 A/AA detectadas en los estados examinados de intake, registro y diálogo de políticas, cola e informe de revisión. No equivale a certificar toda la aplicación ni a una prueba con lector de pantalla. §14.2: controles de puntuación, puertas, ausencia de capacidades, mercados KE/VN, exclusiones, instrucciones y cifras; nueva prueba de conflicto con fragmento de URL y variaciones del nombre de sección. Los nueve umbrales de §14.3 siguen pendientes de observaciones reales.
- Financiación: capital privado IFC y préstamo EBRD o EIB como alternativas independientes, condicionadas a instrumentos documentados y criterios de cada vía. OCR: hasta cuatro tablas por página, notas y dígitos arábigo-índicos. Chrome/Tesseract reprodujeron diez importes y tres notas en dos tablas rasterizadas sintéticas con años, alineaciones y monedas diferentes. 81 pruebas superadas con UI y axe.

- §§5–7 y 12: la hipótesis IFC + MIGA distingue inversión y cobertura de riesgo político. Requiere ambas vías vinculadas al mismo concepto, instrumento, exposición transfronteriza y riesgo coincidente con el documento. No suma el seguro al capital. Web y PDF muestran las comprobaciones pendientes. CSV/XLSX admiten columna de notas y unidades como `millones de EUR`. Cola de expertos con retorno de foco probado por teclado a 360 px. 79 pruebas con UI; la prueba de teclado es parcial, no una auditoría de accesibilidad completa.

- Simulación reproducible: `npm run opportunity:simulate` cubre seis escenarios desde la creación del expediente hasta las exportaciones PDF y JSON. Incluye recuperación de cuota, citas inventadas, política sin respaldo y selección editorial inválida. 77 pruebas totales con UI. Las respuestas externas son sintéticas y no cuentan para §14.3.

- §2: `External expert` se crea en User management. El superadmin lo selecciona por expediente. No ve solicitudes sin asignar, administración, taxonomía ni expedientes ajenos. El Worker comprueba sesión activa y asignación para abrir, auditar, descargar, guardar y publicar. Pruebas de revocación y de navegación con Chrome. No se requieren columnas nuevas.
- §5: catálogo base de 55 vías (las versiones ya publicadas siguen siendo independientes). Directorio y preguntas de diligencia, ámbitos regionales de AfDB, ADB e IDB y controles literales en 16 vías, incluidos IBRD, IDA, CIF, ADB y EIB. Se recuperaron 38 criterios en la consulta real para Vietnam antes del recorte a diez vías. Cobertura no exhaustiva: AfDB, IDB, FRLD y BII devolvieron 403; CAF y DEG no superaron la validación TLS local. Los enlaces orientativos no acreditan condiciones ni elegibilidad. Los programas nacionales y privados requieren una fuente específica de la operación.
- §§6–7: controles de atribución a terceros, cifras sin cita y capacidad de pago, encabezados de dos filas y etiquetas fragmentadas. Falta comparar con expedientes, escaneos y anotaciones independientes reales.
- Prueba optativa: `node --env-file=.dev.vars scripts/opportunity-live.mjs --resume` desde la raíz. Guarda resultados intermedios sintéticos en temporales durante una hora para reanudación; consume cuota real sin persistir en D1 ni R2. La fuente británica contrasta la ficha NAP3, la presentación al Parlamento y la medida de la página 36; la consulta automática se limita a años completos interiores al periodo anunciado. Una ejecución local verificó la medida, extrajo hallazgos y generó un concepto. La reanudación recuperó cuatro etapas. La verificación de citas no se completó; en distintos intentos se observaron respuestas inválidas, Groq 429 y Gemini 402. Vietnam recibió HTML en lugar del PDF de UNFCCC. La búsqueda alternativa de ubicaciones usa JSON estructurado con un máximo de 2.200 tokens, sin navegación autónoma. Los enlaces se verifican en origen.
- OCR local: Chrome y Tesseract reprodujeron los seis importes y los dos años de una tabla PDF rasterizada sintética. Las transcripciones siguen fuera de la puntuación y requieren revisión. Pasan 71 pruebas. Faltan validación real hasta el informe, respaldo exitoso, ejecución en Worker desplegado y pilotos de §14.3.

Manuales actualizados en inglés: [Applicant guide](docs/Avera-Opportunity-Intelligence-Applicant-EN.pdf) y [Administrator & expert guide](docs/Avera-Opportunity-Intelligence-Admin-Expert-EN.pdf). Incluyen la comparación visual de oportunidades, el detalle por URL, la nueva cabecera de revisiones y el registro lateral de fuentes.

Se volvió a contrastar el brief original de 72 páginas con la implementación, en especial §§9, 10, 13 y 14. Los PDF identifican la metodología y versiones en el pie, diferencian referencias y enlaces, y muestran las rutas principal y alternativa sin adjudicarlas en ausencia de respaldo. El dictamen presenta los cambios en tabla y los conceptos en orden de revisión. El alcance, la profundidad y el tiempo empleado se documentan en el texto del experto, no mediante cronometraje automático.

Guías ilustradas en español: [Solicitante](docs/Avera-Opportunity-Intelligence-Applicant-ES.pdf) y [Administración y revisión experta](docs/Avera-Opportunity-Intelligence-Admin-Experto-ES.pdf). Capturas del portal local con datos sintéticos. Se verificaron 63 pruebas con `OI_UI_TEST=1`, compilación y ambos typechecks. Siguen abiertos los puntos de aceptación final indicados abajo, en particular las comprobaciones reales de proveedores, catálogo y pilotos. Las referencias de despliegue y número de páginas anteriores son históricas.

## Alcance y decisiones

- Groq es el proveedor principal; Gemini solo se intenta tras HTTP 429 en tareas estructuradas. El registro manual de políticas es complementario.
- `My opportunities` es un acceso adicional de producto, no una de las ocho pantallas. Presenta conceptos de la última investigación completada por evaluación, también los que están en espera. Muestra si la entrada ha cambiado. No suma versiones ni convierte un resultado preliminar en recomendación. Las hipótesis, exclusiones y versiones anteriores permanecen en la evaluación.
- La asignación es individual a administradores internos o expertos externos restringidos.

## Actualización tras implementar el flujo de revisión

Estado del 12-12-2026, desplegado en el Worker `averacapital` (versión `6e5764a5-90a9-48ec-b4e7-5237b4df1865`). La matriz inicial, más abajo, queda como referencia histórica.

| Bloque | Resultado y verificación |
|---|---|
| §§1–4 | Ocho pasos: captura, confirmación, progreso, informe, vista previa y validación. Diez fases persistidas y ocho contadores. El cliente puede salir y volver. Probados los diez avances con un proveedor simulado. |
| §§5–7 | Catálogo versionado y editable, operaciones públicas y privadas separadas, ocho filtros, criterios públicos y extractos curados con caducidad. Hasta diez vías para la matriz y cinco combinaciones con análisis de evidencia. Desconocido si falta evidencia; no se fuerza un mínimo de resultados. La cobertura de mandatos de los bancos no es exhaustiva: varias entradas aún solo tienen nombre y tipo. |
| §6 | Confianza separada de cobertura y puntuación. Método inicial: hasta 60 puntos por proporción respaldada de anclajes y dimensiones, 25 por política vigente y capacidad documentada, 15/(1+lagunas críticas). Incluye las afirmaciones no cotejadas en el denominador. Hipótesis pendiente de calibración. Ocho controles por concepto y revisión de madurez. |
| §§7–9 | Cinco pestañas de concepto, registro de lagunas y cuatro tramos de preparación. PDF generado por el Worker, vista previa y exportación con historial. Estructura 0–15 y 0–11 para nuevas ediciones; las antiguas conservan los datos originales. |
| §7 A–D · 2.2 | Mandato y datos financieros documentales con moneda, periodo e importe; contexto literal de prioridades descubiertas; hipótesis de relevancia institucional, preguntas de contraste y exclusiones clasificadas. Se comprueba la correspondencia de las dimensiones institucional y nacional con sus respectivas fuentes. |
| §7 E–G · 2.2 | Filtro de madurez por concepto, estrategia por concepto con criterios, responsable y comprobaciones. Sin vías recomendadas cuando no hay condiciones verificadas. Cada laguna tiene identificador y bloque del plan de 90 días. |
| §7 E–F · 2.3 | Nueve vías fijas: se añaden IFC, MIGA, préstamos privados del BERD y principios IFC para combinar capital privado y concesional. Consulta real para Kenia: 26 comprobaciones recuperadas, incluida la presencia del país en la lista del BERD. El emparejamiento exige evidencia del mismo concepto y no infiere una oferta. PPF → SAP es una secuencia independiente. Portal a 360 px y escritorio comprobado con expediente sintético en D1 aislado. |
| §7 H · 2.2 | Siete secciones de hasta 250 palabras, almacenadas con el informe y compartidas por web, JSON y PDF. Edición extractiva por índices sobre frases con referencias, sin texto libre añadido por el editor. Si falla, se usa la selección determinista y se avisa al experto. No sustituye a los pasos previos de investigación. |
| §10 | Petición de 1–3 conceptos, preguntas, anexos privados, consentimiento, tarifa opcional, asignación, borrador, devolución y respuesta. Revisión de afirmaciones institucionales, cambios de concepto, vías y puntuación, cinco decisiones y diferencias frente al original. Historial e inbox internos. En navegador se verificó hasta publicación y descarga de un dictamen de prueba. Los expertos son cuentas internas con permisos de administración. |
| §§10.5–10.8 | Confirmar, rebajar o excluir cada vía es obligatorio para nuevas publicaciones. Se conservan las exclusiones y se bloquean las designaciones principales o alternativas sin criterios acreditados. El aviso enlaza ambos PDF y el historial compara original, dictamen y motivos. La API de auditoría desglosa los cambios de la instantánea inmutable por versión, vinculados al evento de publicación. Verificadas reasignación con pregunta pendiente, revocación del adjunto, conflictos de borrador y dos versiones en SQLite aislado. |
| §§11–13 | API por versión, acciones y exportaciones auditadas, desglose de tokens y tarifa opcional, minimización de texto y exclusión de instrucciones detectadas. Caducidad opcional de anexos de revisión. La contabilidad no incluye usos que el proveedor no comunica. Las instantáneas y eventos no tienen purga automática. |
| §§7–10 · 2.4 | Segunda lectura de rol, política, dimensiones y vías detalladas con citas literales. Registro por interpretación, retirada de puntuaciones y encajes sin respaldo y respuesta obligatoria del experto. En un caso sintético desde análisis, Groq distinguió gestión de deuda documentada de solvencia no demostrada. Verificado en portal y PDF. |
| §§7.3–7.4 · 2.5 | Normalización de importes documentales y objetivos de políticas vigentes en formatos explícitos. Las fuentes permanecen vinculadas. Se apartan cifras contradictorias o ambiguas y objetivos sin unidad, línea base o plazo. Portal, PDF y JSON distinguen niveles de cambios relativos. |
| §7.3 · 2.6 | Tablas de varios ejercicios en CSV y Excel con moneda explícita, escalas, negativos contables y etiquetas seleccionadas en siete idiomas. Referencias de celda o fila y columna en el informe. Pendientes encabezados compuestos, tablas PDF y ampliación del diccionario. |
| §§7.3 y 9–10 · 2.7 | Tablas de texto PDF por posición con identificación de página y tabla. Exportación con subconjuntos de glifos Noto y mapas Unicode. Comprobados renderizado y relectura en ruso, chino simplificado y árabe, y exportación multilingüe de dictamen. No incluye OCR ni tablas de varias cabeceras. |
| §7.3 · 2.8 | OCR opcional solo con consentimiento específico, cuatro páginas por investigación, versión de archivo comprobada y revisión manual. Cabeceras de moneda y años en filas contiguas. Pruebas de integración simuladas, pendientes escaneos representativos y comparación por celda con lectura visual. |
| §7.3 · 2.9 | Tesseract.js local en navegador con siete idiomas, cuota mensual de Vision y Gemini visual opcional tras fallback. PDF mixto sintético verificado en Chromium. API externas simuladas. |
| §§12.4 y 13 | Errores asociados al campo, progreso anunciado y selectores navegables con teclado. Chrome a 360 px con dos organizaciones: lista, apertura, documento, informes y acceso por enlace firmado. |
| §7 · Políticas | Búsqueda automática por país y actualización manual en Settings con resultados, referencias y consumo. UNFCCC y PDF de Vietnam recuperados en Node; acceso al registro inestable en Worker. Groq 429/Gemini 402: falta una extracción positiva real. |
| §§14–15 | 62 pruebas locales, incluida la calculadora de los nueve umbrales del piloto, la matriz de riesgos del PDF y la actualización de políticas con fuentes simuladas. UK r28 falló al reanudar por estructura de conceptos inválida tras los límites de Groq y Gemini. |
| Landing y demo | La landing pública explica Opportunity Intelligence en `#opportunity` («Define the project first. Then find the capital.») y el menú usa "Avera Opportunity Intelligence" en siete idiomas. La cuenta `demo` / `12345678` de producción contiene un expediente sintético de Kenia con tres conceptos, seis vías, PDF de 22 páginas y una solicitud de revisión sin asignar. Es una demostración reproducible con `scripts/opportunity-demo-seed.mjs`, no una ejecución real ni un caso de cliente. |

### Para la aceptación final

1. Repetir con cuota disponible la generación completa, incluido el respaldo Gemini, y confirmar descubrimiento positivo sin registro. La cuenta `demo` no cubre este punto: su informe se ensambló de forma determinista. Validar fuentes, instrumentos y condiciones para las entradas del catálogo pendientes de curación. Ampliar la lectura de cifras y objetivos a más idiomas, tablas y formatos contables, ampliar las combinaciones a otros instrumentos, calibrar la revisión semántica y comprobar los actores. El segundo análisis automatizado no certifica que un pasaje pruebe la interpretación.
2. Verificar contraste, lectores de pantalla y vistas restantes a 360 px, cobertura de diacríticos árabes y caracteres CJK poco frecuentes y política operativa de conservación de registros. La interfaz del módulo mantiene deliberadamente los textos técnicos en inglés; las etiquetas de navegación sí tienen siete idiomas.
3. Sprints 11–12: calibrar con expedientes reales autorizados, medir los umbrales de §14.3, ejecutar pilotos y confirmar precios. No hay resultados de pilotos en los datos sintéticos.

### Repetir las pruebas de portal y piloto

Tras `npx ng build`, ejecutar en PowerShell `$env:OI_UI_TEST='1'` y después `node --test scripts/opportunity-intake.test.mjs`. Requiere Chrome instalado (`OI_BROWSER=msedge` para Edge). Playwright intercepta las solicitudes y usa el Worker con SQLite y archivos sintéticos en memoria. Comprueba también el control inválido, selección con flechas y Enter, Escape, retorno del foco y ancho de pantalla.

Para §14.3, ejecutar `npm run opportunity:pilot -- <archivo.json>` con un archivo local fuera del repositorio. Ejemplo simulado:

```json
{"kind":"synthetic","cases":[{"id":"P-1","referencedClaims":[12,12],"supportedCitations":[19,20],"incorrectRoles":[1,21],"inventedCriticalFacts":[0,8],"reproducibleScores":[3,3],"matchingGates":[17,20],"detectedComparables":[4,5],"correctGeographicExclusions":[2,2],"researchMinutes":[30,60]}]}
```

Usar `kind: "pilot"` solo con observaciones autorizadas, revisadas independientemente y sin datos identificativos. Cada caso usa un código único `P-` y dígitos. Registrar `[cantidad, total revisado]`: afirmaciones materiales con referencia válida, citas que apoyan realmente lo afirmado, conceptos con rol incorrecto, hechos críticos inventados, puntuaciones reproducidas con entradas idénticas, coincidencias de puertas con el experto, comparables detectados del conjunto de referencia y financiadores geográficamente inaplicables correctamente identificados. Para tiempo, `[minutos asistidos, minutos manuales]` positivos para el mismo alcance.

Se suman recuentos, no porcentajes por caso. `[0,0]` indica que no hay observaciones aplicables (excepto tiempos); omitir un campo indica revisión pendiente. Sin denominador no se aprueba el criterio. La simulación no acredita un piloto. Códigos de salida: 0 simulación o umbrales alcanzados, 1 incumplimiento, 2 pendiente, 3 entrada inválida. El resultado no certifica que el tamaño o composición de la muestra sean suficientes.

## Matriz inicial de pendientes (antes de esta implementación)

| Brief | Comprobado en el código | Falta para aceptar |
|---|---|---|
| §§1–4, pp. 1–9 | Captura en cuatro pasos, perfil editable con origen, instantánea, selección, subida privada y consentimiento fechado. | Contrastar todos los mapeos del perfil y los valores por defecto con una organización real. Completar textos y etiquetas de evidencia de la confirmación. |
| Paso 5, p. 9 | Cola persistente, fase, reintentos y reapertura. | Diez etapas visibles, progreso y ocho contadores reales del servidor. No simular progreso con temporizadores. |
| Paso 6, pp. 9–10 | Consulta por institución, mercado, conceptos y financiación; justificaciones, citas, exclusiones, cobertura y rango. | Métricas completas y cinco vistas por concepto (decisión, oportunidad, vías, lagunas, registro). Las cuatro pestañas no son los pasos 5–8. |
| §§5–7, pp. 10–26 | Cotejo de políticas y capacidades, comparables del Banco Mundial, seis dimensiones, reglas de decisión, criterios públicos de cinco vías. | Taxonomía administrable, ocho filtros incluidas exclusiones del usuario, bancos regionales, financiación pública/privada y combinada, análisis en profundidad. Completar contratos de tareas A–H, riesgos, contradicciones, actores, indicadores, estrategias y acciones. |
| §6, pp. 12–13 | Las dimensiones desconocidas quedan en null. Cobertura parcial no genera clasificación final. | Calcular confianza independiente con procedencia, autoridad, vigencia, afirmaciones no verificadas y lagunas críticas. Conectar las ocho comprobaciones y la madurez a evidencia y revisión. No tomar cobertura como confianza. |
| §§7.9 y 9, pp. 24 y 29–30 | Lagunas y preguntas visibles, PDF preliminar y experto, versiones y citas. | Registro de lagunas con prioridad, responsable, método y decisión; plan de 90 días con cuatro tramos. Completar las 16 secciones preliminares y 12 expertas, vista previa imprimible, pie versionado, PDF en servidor y fuentes multiescritura. |
| Paso 8 y §10, pp. 31–33 | Panel admin de informes completados, dictámenes publicados con motivo, correcciones por dimensión y comprobaciones de vías. | Solicitud explícita del cliente (1–3 conceptos, preguntas, anexos, consentimiento y tarifa si aplica), asignación, seguimiento, devolución, avisos internos. Revisión por afirmación, alertas, edición de concepto, orden, condiciones y decisión final de cinco estados; diferencias automáticas e historial auditable. |
| §§8, 11–13, pp. 27–28 y 33–36 | API autenticada, aislamiento por creador y organización, R2 privado, consumo de tokens y límite diario de trabajos. | Completar ciclo de estados y contratos, versiones de metodología/taxonomía, auditoría por acción y exportación, retención, minimización, límites de coste por etapa. Validar accesibilidad, impresión y diseño a 360 px. |
| §§14–15, pp. 36–38 | Pruebas unitarias y recorrido local con datos sintéticos. | Automatizar aislamiento entre organizaciones (UI/API/archivos), escenarios de Kenia/Vietnam, exclusiones, conflictos e inyección con auditoría. Repetir desde cero con descubrimiento positivo y comprobar el respaldo tras 429 con saldo. Calibrar umbrales y pilotos autorizados antes de afirmar calidad. |

Los resultados actuales y las condiciones para la aceptación se recogen al principio del documento.
