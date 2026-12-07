# Agenda global FG Mantenimientos — especificación de trabajo

Este documento registra las reglas acordadas para desarrollar la agenda en una rama de prueba. No activa funciones en producción ni modifica datos o reglas de Firebase.

## Reglas acordadas

- Zona horaria de operación: America/Argentina/Buenos_Aires.
- Disponibilidad general: todos los días, de 08:00 a 18:00.
- Trabajos puntuales: bloques globales de 3 horas, con inicios a las 08:00, 11:00 y 14:00. El tramo 17:00–18:00 queda como margen y no se ofrece como turno puntual.
- Trabajos programados: el cliente puede indicar fecha y hora solicitadas. La solicitud requiere revisión y confirmación de FG; no bloquea automáticamente un turno global.
- Si no hay un bloque puntual disponible, el cliente puede enviar la solicitud para coordinación. Debe quedar diferenciada como pendiente de coordinación y no ocupar un bloque ya reservado.
- La agenda es global: el cliente nunca ve ni selecciona técnicos.
- La administración FG gestiona el plantel de técnicos y asigna manualmente cada trabajo.

## Clasificación de servicios indicada por FG

**Programados**
- Instalación.
- Desinstalación.
- Modificación.
- Mudanza.

Estos trabajos permiten que el cliente indique fecha y hora solicitadas. FG revisa y confirma; la solicitud no bloquea automáticamente un bloque puntual de 3 horas.

**Puntuales**
- Los demás servicios, incluyendo pérdida de aire y cambio de mangueras, entre otros.
- Se reservan en bloques globales de 3 horas: 08:00–11:00, 11:00–14:00 o 14:00–17:00.

La clasificación de cada servicio del catálogo debe respetar esta separación. Si aparece un servicio que no encaja claramente, se consulta antes de asignarle modalidad.

## Pendientes antes de activar reservas

- Probar la reprogramación transaccional desde administración en el entorno de pruebas, incluidos conflictos y excepciones.
- Validar el módulo de excepciones de agenda implementado en desarrollo antes de habilitarlo en producción.
- Diseñar y revisar las reglas de Firestore para impedir dobles reservas y validar que la creación de slot y booking corresponda a la misma transacción.
- Probar reservas, solicitudes sin disponibilidad, solicitudes programadas, asignaciones, cambios de estado y cancelaciones.
- Revisar explícitamente cualquier cambio de reglas de Firebase antes de publicarlo.

## Estado técnico observado

- El formulario implementa selección de fecha y tres bloques puntuales globales, con creación transaccional de slot y solicitud.
- Los trabajos programados guardan fecha/hora solicitadas y quedan pendientes de confirmación.
- Las solicitudes sin bloque disponible quedan pendientes de coordinación y no crean slot.
- El panel administrativo muestra una vista de los próximos siete días con los tres bloques globales y los marca como disponibles u ocupados.
- El panel permite administrar técnicos, asignarlos a solicitudes y actualizar el estado operativo del trabajo.
- La vista semanal muestra cierres de día y de bloque. Administración puede crear bloqueos con motivo y quitarlos; la creación verifica que no existan reservas en el tramo.
- La reserva del lado del servidor comprueba excepciones de día y bloque antes de crear booking, slot y disponibilidad.
- La reprogramación de reservas puntuales se incorporó en la interfaz administrativa mediante una transacción que valida la reserva original, comprueba disponibilidad y excepciones del destino, crea el nuevo bloque y libera el anterior.
- Las pruebas CI de las excepciones de agenda finalizaron correctamente. La reprogramación nueva aún debe pasar la validación automática y pruebas de integración específicas.
- La colección technicians todavía necesita una regla de Firestore exclusiva para administradores; la propuesta separada no está desplegada.
- Las reglas activas actuales de slots requieren una revisión de seguridad antes de activar el flujo en producción.

## Restricción de publicación

Todo desarrollo permanece en la rama fix/formulario-reservas. No fusionar con main, publicar GitHub Pages ni desplegar reglas de Firebase sin autorización explícita.

## Diseño propuesto para excepciones y reprogramaciones

Esta sección define el comportamiento esperado; todavía no habilita controles ni escrituras en la aplicación.

### Calendario semanal y excepciones por fecha

- La disponibilidad ordinaria se calcula con el horario general acordado: todos los días, 08:00–18:00.
- Una excepción debe prevalecer sobre el horario ordinario únicamente en la fecha y el tramo indicados.
- Tipos previstos: cierre de día completo, cierre de uno o más bloques puntuales, y habilitación extraordinaria de un bloque en una fecha concreta.
- Cada excepción debe guardar fecha, tipo, tramo horario cuando corresponda, motivo, administrador que la registró y fecha de creación.
- Una excepción no debe borrar ni cancelar reservas existentes. Si el horario ya tiene una reserva, el sistema debe advertirlo y exigir que FG resuelva esa reserva antes de confirmar el cierre.
- Los trabajos programados siguen siendo solicitudes sujetas a confirmación; no deben bloquear bloques puntuales por el solo hecho de haber sido solicitados.
- Los pedidos pendientes de coordinación tampoco ocupan bloques.

### Reprogramación segura

- La reprogramación la realiza exclusivamente la administración FG.
- Antes de mover una reserva, se debe comprobar que el nuevo bloque sea válido, esté dentro del horario y no esté ocupado ni cerrado por una excepción.
- El cambio de reserva, la creación del nuevo bloqueo y la liberación del bloqueo anterior deben realizarse en una única transacción de Firestore.
- Si cualquiera de esas operaciones falla, la transacción completa debe cancelarse: la reserva conserva el horario anterior.
- No se debe permitir reactivar desde el selector de estado una reserva cancelada. Para recuperarla, FG deberá crear una nueva solicitud o usar un procedimiento administrativo explícito y auditado.
- Una reserva cancelada libera su bloque en la misma transacción que registra la cancelación.

### Seguridad y privacidad que deben resolverse antes de activar

- Las reglas actuales permiten que una persona autenticada cree un documento en `slots` con su propio UID, pero no verifican por sí solas que ese bloqueo corresponda a una reserva válida creada en la misma operación. Esto debe corregirse con reglas que validen la relación entre reserva y bloque mediante el estado posterior de la transacción (`getAfter()`) y comprobaciones de campos.
- La regla actual de lectura de `slots` permite a cualquier usuario autenticado leer todos sus documentos, incluidos identificadores internos y UID de clientes. Antes de producción debe separarse la disponibilidad pública de los datos internos de reservas, o limitarse estrictamente qué campos puede consultar cada usuario.
- La colección `technicians` debe quedar disponible únicamente para administradores.
- Las reglas deben contemplar expresamente las operaciones administrativas de reprogramación y excepciones, sin permitir que un cliente cree, mueva o elimine bloqueos de terceros.
- No alcanza con ocultar botones en la interfaz: toda restricción debe estar impuesta también por reglas de Firestore.

### Modelo de datos a evaluar (no creado en Firebase)

- `scheduleExceptions/{exceptionId}`: implementación inicial con ID determinista `{fecha}_ALL` o `{fecha}_{bloque}`, fecha, bloque, inicio/fin, motivo, activo, createdAt y createdBy. Acceso exclusivo de administración.
- Para disponibilidad consultable por clientes, evaluar una representación mínima separada que exponga solo fecha, bloque y disponibilidad, sin UID, nombre, teléfono, dirección ni ID de reserva.
- Mantener los datos completos de reservas y asignaciones en colecciones protegidas para administración y para el titular de cada solicitud.

### Criterios de aceptación antes de publicar

1. Dos clientes que intentan reservar el mismo bloque simultáneamente: solo uno puede confirmarlo.
2. Una solicitud sin disponibilidad no crea ni ocupa un bloque.
3. Un trabajo programado no ocupa un bloque hasta que FG lo confirme y asigne uno.
4. No se puede reservar un bloque cerrado por excepción.
5. No se puede cerrar un bloque que ya tenga reserva sin resolverla primero.
6. Si falla una reprogramación, el bloqueo anterior permanece intacto.
7. Cancelar libera el bloque una sola vez y deja la reserva cancelada.
8. Un cliente no puede leer datos personales de otros clientes ni administrar técnicos o excepciones.

