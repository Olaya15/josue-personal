# Proyecto Ascenso

Agenda personal en español para móvil y escritorio. Sitio estático en GitHub Pages, autenticación y sincronización con Supabase. Zona horaria de Ciudad de México. El MVP funciona con los planes gratuitos y no requiere servicios de IA.

## Uso diario

1. Pulsa **Crear cuenta**, confirma tu correo e inicia sesión. Pulsa tu avatar para elegir el nombre del saludo.
2. En **Rutina**, añade una actividad, su horario y los días en que se repite. Puedes editar, archivar y reactivar. Las instancias ya registradas se conservan.
3. En **Hoy**, elige **La hice** o **No la hice**. Pulsa de nuevo para desmarcar. Cada toque actualiza la pantalla y guarda el cambio. Si falla, se revierte el indicador y se muestra un aviso. Pulsa **Actualizar** para consultar el servidor.
4. Abre **Semana** o toca una fecha de **Progreso** para consultar la agenda correspondiente. Las fechas futuras son una previsión.
5. En **Diario**, guarda tu nota antes de salir. Puedes cambiar de sección o fecha sin perder el borrador. **Exportar registros** descarga los registros de la cuenta en JSON, incluidas las metas y prácticas si están habilitadas, sin incluir borradores. Protege ese archivo.
6. En navegadores compatibles, usa **Añadir a pantalla de inicio**. Se necesita conexión para iniciar sesión, consultar y guardar registros.

## Metas y panorama anual

- El administrador ejecuta una vez [002_goals.sql](supabase/migrations/002_goals.sql) en el editor SQL de Supabase. Es independiente de la migración de rutina. Crea dos tablas con RLS por usuario y una clave compuesta que impide enlazar prácticas con metas ajenas. Si todavía faltan, se puede consultar el panorama de las rutinas existentes.
- Tras la migración 002, el administrador ejecuta una sola vez [003_goal_reviews.sql](supabase/migrations/003_goal_reviews.sql) y actualiza la página. Se conservan los registros anteriores. La tabla de revisiones tiene RLS y los enlaces de rutina y revisiones usan claves compuestas por usuario y meta. Si aún falta la 003, se conserva la creación con el horario y la estimación exigidos por la 002.
- En **Metas**, elige el área, describe qué quieres lograr, anota tu punto de partida y selecciona una fecha de revisión. Llegada la fecha, **Hoy** muestra un recordatorio hasta que registres tu avance. La meta permanece activa hasta que la cierres. Puedes guardar una reflexión editable por día, revisar los acumulados de cada fecha y editar la meta para fijar la siguiente revisión.
- En **Rutina**, vincula una o varias actividades a una meta activa. Cada actividad contribuye a una sola meta. En **Hoy**, marcarla como hecha suma el intervalo entre inicio y fin. Sin hora de fin se piden los minutos. Puedes corregirlos o desmarcar la actividad. Los intervalos solapados se suman por separado. Las actividades de metas anteriores conservan su horario en Rutina. Su nombre y horario históricos reflejan la configuración vigente, los minutos registrados se conservan.
- El reloj de **Hoy** muestra la actividad vigente, la próxima o la última pendiente de registrar. Sigue la hora de Ciudad de México y se actualiza al cambiar el minuto mientras la página está activa. Si hay superposición muestra la que comenzó más tarde. Una actividad sin fin aparece hasta el siguiente inicio o la medianoche. El reloj no envía avisos en segundo plano.
- Completar una meta conserva su historial. En **Próximas**, activa la siguiente y vincula las actividades que quieras mantener. El cambio de meta afecta a los pendientes de hoy y a días futuros. Los registros completados conservan su enlace original. Los días anteriores sin registros no generan minutos.
- En **Panorama anual** (**Año** en móvil) o **Evolución → Panorama anual**, cada fila muestra una actividad con registros o una práctica anterior. Puedes abrir una fecha para consultar o corregir el día. Los pendientes de la rutina de días anteriores y las faltas expresas cuentan como incumplidos. Los descansos y los días sin datos quedan fuera del porcentaje. Desde la migración 006 se utiliza el plan vigente en cada fecha.

## Recuperar la contraseña

En la pantalla de acceso, pulsa **¿Olvidaste tu contraseña?**, escribe el correo de tu cuenta y pulsa **Enviar enlace**. Abre el último correo de Supabase y elige una contraseña nueva de al menos ocho caracteres. Guarda el cambio y vuelve a iniciar sesión. No compartas el enlace de recuperación. Si venció o cerraste la pantalla antes de guardar, solicita otro.

En Supabase, revisa **Authentication → URL Configuration → Redirect URLs**. La lista debe incluir la dirección completa `https://olaya15.github.io/josue-personal/`, con la barra final. El enlace predeterminado del correo de recuperación usa `{{ .ConfirmationURL }}`. No hace falta habilitar el registro público. El flujo usa el SDK de Supabase con una sesión temporal en memoria, separada de la agenda.

## Desarrollo y pruebas

La raíz se sirve directamente. Para abrirla en un equipo con Python 3 usa `python3 -m http.server 3000 --bind 127.0.0.1`. El cliente empaquetado ya está en `vendor/`. El sitio se conecta al Supabase configurado en `client.js`. Usa cuentas de prueba autorizadas, pues iniciar sesión puede registrar actividades del día.

Para reconstruir el cliente y ejecutar las pruebas locales usa Node 22 o posterior, npm, Python 3, Playwright para Python y Chromium en `/usr/bin/chromium`. Con el servidor anterior en marcha, ejecuta desde la raíz en otra terminal.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run test:browser
python3 tests/goals_browser.py
python3 tests/recovery.py
python3 tests/pwa.py
```

- `npm test` ejecuta las pruebas de dominio y acceso a datos, además de la migración en PostgreSQL local con PGlite y políticas sintéticas.
- `tests/recovery.py` simula las respuestas de autenticación en Chromium. No envía correos, cambia cuentas reales ni comprueba la lista de redirecciones del proyecto.
- `tests/browser.py` usa Chromium, el cliente real y respuestas HTTP simuladas. Cubre errores, recarga, dos contextos, notas, exportación y vistas adaptables. `tests/pwa.py` revisa los recursos públicos y el arranque sin conexión. Ambas aceptan `BASE_URL` de un servidor de pruebas local.
- `python3 tests/public_access.py` es una comprobación **externa** de solo lectura. Usa la clave publicable para consultar el registro público y comprobar con HEAD si hay filas visibles sin sesión. Una respuesta bloqueada por la red no demuestra aislamiento.

## Decisiones y límites

- Se mantienen HTML y módulos ES sin servidor propio. `app.js` coordina sesión y navegación, `ui.js` y `stats.js` presentan datos, `domain.js` calcula fechas y resultados y `data.js` concentra las consultas. Esbuild empaqueta únicamente el SDK de Supabase. Si cambias versiones, actualiza el paquete y sus licencias.
- La rutina define la recurrencia. Al consultar el día actual se insertan las instancias pendientes que faltan en `activity_logs` con la clave única `(user_id, activity_id, day)`. En caso de conflicto se conserva la fila existente. Cada resultado guarda el estado, el tiempo vinculado y el motivo cuando corresponda. Las nuevas instancias usan `title_snapshot` y un objeto JSON identificado por `josue_snapshot: 1` en `activity_logs.notes` para fijar horas y pilares. Se respetan los textos previos y se dejan desconocidas las horas sin captura. El diario usa `daily_logs`, con clave única `(user_id, day)`.
- No existe un proceso en segundo plano que cree historial de días sin abrir la aplicación. Al consultar fechas pasadas se combinan registros y versiones del horario. El historial antiguo puede estar incompleto. El tiempo en agenda suma duraciones planificadas con hora final. No mide tiempo real.
- Avance = completadas / evaluables. Hoy es provisional. Se cuentan las completadas y las pendientes que ya debían empezar, incluidas las antiguas sin hora conocida. En el pasado cuentan todas las completadas y pendientes registradas. Se excluyen descansos y fechas futuras. Sin denominador se muestra un guion. Los periodos suman actividades, sin promediar porcentajes diarios ni duplicar actividades con varios pilares.
- La sincronización se realiza al consultar, volver a la pestaña sin borradores pendientes o actualizar. Ante ediciones simultáneas de un mismo registro prevalece la última escritura. Los borradores permanecen en memoria por fecha y se borran al terminar la sesión. El navegador puede omitir el aviso de cierre, especialmente en móvil.
- `sw.js` guarda únicamente recursos públicos de una lista cerrada. Prioriza la red y usa la copia local si falla. Incrementa la versión al publicar cambios, cierra las pestañas previas y vuelve a abrir para activar la actualización. No hay sincronización sin conexión. La sesión la conserva el SDK de Supabase en el origen web. No alojes aplicaciones de terceros en el mismo origen.

## Antes de publicar

1. En Supabase, revisa **Authentication → Sign In / Providers → Allow new users to sign up** y activa el registro público únicamente con **Confirm email** habilitado. Para enviar confirmaciones a usuarios externos configura SMTP propio en Authentication. El servicio predeterminado de Supabase restringe el envío a miembros del equipo. Comprueba la entrega antes de difundir el enlace. No incluyas secretos ni claves administrativas en el sitio.
2. Ejecuta [el informe de solo lectura](supabase/verify.sql) en el editor SQL. Comprueba columnas y tipos, índices únicos, RLS en las cinco tablas, roles y políticas de lectura y escritura por propietario con `auth.uid() = user_id`. Verifica también que un usuario no pueda enlazar sus registros con actividades ajenas. Los filtros del cliente son una protección adicional.
3. El esquema inicial admite el seguimiento diario. Solo si el informe confirma compatibilidad y se desea habilitar los nueve pilares y límites de vigencia, revisa y aplica la [migración opcional](supabase/migrations/001_routine_options.sql) en una transacción. Abre una sesión nueva para detectar las columnas. No se cambian permisos ni políticas. Se puede definir una ocurrencia única haciendo coincidir inicio, fin y día de la semana.
4. Ejecuta la comprobación pública. En un proyecto de prueba equivalente, verifica con dos cuentas independientes que cada una puede guardar y recargar su actividad y nota. Con el token de usuario gestionado por cada sesión, verifica por la API que leer o modificar filas de la otra devuelve cero filas o una denegación y que insertar a nombre de la otra falla. Confirma desde la cuenta propietaria que nada cambió. No uses datos personales para probar.
5. Tras validar, integra la rama revisada en `main`. Pages sirve la raíz con HTTPS. Comprueba el despliegue, el inicio de sesión, los registros existentes y el respaldo desde un móvil. La integración del código no ejecuta SQL.

RPG, frecuencia mensual, reprogramación entre fechas y reconciliación de cambios sin conexión quedan fuera de esta entrega.

## Revisiones y fotos

Las horas se registran desde las actividades de Hoy. En Metas se guarda una reflexión diaria y se puede programar la siguiente revisión. Para adjuntar una foto por revisión, ejecuta [004_review_photos.sql](supabase/migrations/004_review_photos.sql) después de 003. La foto se comprime a JPEG en el dispositivo y se guarda con los mismos permisos que la reflexión. Reemplaza la anterior del día. Las fotos se descargan junto con las revisiones e integran el respaldo JSON, por lo que conviene protegerlo y vigilar el espacio del plan gratuito.

En Rutina → Ver archivadas, las actividades de una meta lograda indican su origen. Reasignar cambia el vínculo de la rutina. Reutilizar crea una copia de una práctica antigua que estaba integrada en la propia meta. Reabrir la meta recupera su programación original, así que revisa posibles duplicados si creaste una copia.

## Evolución

Elige 7 días, 30 días o mes. SER muestra cumplimiento por día y hora programada de Ciudad de México, tendencia y entradas guardadas del diario. HACER agrupa tiempo por área, meta y actividad. TENER permite comparar revisiones, fotos e indicadores del periodo. Panorama anual conserva el historial por actividad.

Los cálculos usan solo registros disponibles. Los descansos, días futuros y pendientes de hoy cuya hora aún no llega quedan fuera. Los días activos cuentan al menos una actividad completada. Los cambios se comparan con el periodo anterior cuando ambos tienen actividad evaluable. Las observaciones sobre horarios requieren tres días por franja. La duración registrada puede proceder del horario o de una corrección manual. Las prácticas antiguas usan el horario vigente y el plan puede estar incompleto. El tiempo solapado se suma por actividad.

Solo para indicadores numéricos, ejecuta una vez [005_review_indicators.sql](supabase/migrations/005_review_indicators.sql) después del SQL 004. En Metas → Revisar avance escribe hasta ocho líneas como `Distancia (km) = 3,5`. Mantén el nombre y la unidad en la siguiente revisión para ver la comparación. Las fotos y los indicadores siguen las políticas de privacidad de la revisión.

## Intención diaria

En Hoy aparece una frase del ciclo de 31 mensajes que cambia según la fecha de Ciudad de México. Si hay metas activas, se muestra una por rotación diaria. La selección se calcula en el dispositivo. La creación de actividades se concentra en Rutina. Desde Metas, pulsa Ver rutina y elige la meta en el formulario de actividad.

## Descansos y días sin abrir

Ejecuta [006_schedule_history.sql](supabase/migrations/006_schedule_history.sql) una vez después de 005. Se guardan versiones del plan por cuenta al cambiar horarios o metas. Cuando hay varias ediciones en un día de Ciudad de México, se conserva la última. Los registros explícitos tienen prioridad. Desde la instalación, los días programados que pasan sin resultado se calculan como faltas y se pueden corregir desde el panorama. Los días sin programación semanal son descansos automáticos. Las fechas futuras permanecen como futuras. Antes de la instalación no se generan faltas nuevas.

**No la hice** suma una falta. Solo los días sin seleccionar en la rutina vigente son descansos. Para añadir un motivo usa **Editar resultado o motivo**. Aparece en el Diario de la fecha correspondiente, separado de tu nota. Al completar o quitar el resultado se elimina el motivo. Prueba de integración local con `python3 tests/schedule_browser.py`.

Ejecuta [007_scheduled_rest.sql](supabase/migrations/007_scheduled_rest.sql) una vez después de 006. Convierte los descansos manuales anteriores de todas las cuentas en faltas y bloquea nuevos descansos manuales. Conserva las filas y sus notas. Las rachas y los porcentajes pueden cambiar.

## Horarios y temporizador

Ejecuta [008_hours.sql](supabase/migrations/008_hours.sql) una vez después de 007 y actualiza la página. Hasta entonces la agenda conserva los controles anteriores. Las nuevas columnas usan las políticas existentes y la tabla de horarios tiene aislamiento por cuenta.

- Desde **Hoy**, **Reprogramar** cambia el orden por hora para un día o un intervalo inclusivo. Se respetan los días de descanso. Si se superponen ajustes gana el último aplicable. El cambio permanente desde hoy actualiza la rutina y reemplaza las excepciones futuras. El horario previsto comienza y termina el mismo día.
- **Iniciar** guarda la marca de tiempo en Supabase. Espera la confirmación antes de cerrar. **Finalizar** usa el reloj del dispositivo, redondea al minuto más cercano y guarda al menos un minuto. Requiere conexión para ambas acciones. Si pasan más de 24 horas, corrige manualmente. Se guarda una sesión por actividad y fecha de inicio.
- En **Horario real**, un fin anterior al inicio significa que terminó al día siguiente. Editar reemplaza los minutos que se suman a la meta. **La hice** usa la duración prevista para la meta sin inventar una hora real.
- **Evolución** compara inicios reales con los programados en horario de Ciudad de México. Iniciar antes o a tiempo cuenta como puntual. La dedicación con horario real excluye estimaciones. La puntualidad no reduce el cumplimiento.
- Prueba móvil local con Supabase simulado mediante `python3 tests/hours_browser.py`.
