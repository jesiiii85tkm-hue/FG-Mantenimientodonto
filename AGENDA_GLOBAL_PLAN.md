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

- Definir cómo se gestionan cancelaciones, reprogramaciones, feriados y excepciones de agenda.
- Diseñar y revisar las reglas de Firestore para impedir dobles reservas incluso si dos clientes intentan confirmar el mismo bloque simultáneamente.
- Probar reservas, solicitudes sin disponibilidad, solicitudes programadas, asignaciones y cancelaciones.
- Revisar explícitamente cualquier cambio de reglas de Firebase antes de publicarlo.

## Estado técnico observado

El formulario actual guarda solicitudes con estado "Pendiente", pero todavía no implementa selección de fecha/hora ni bloqueo global de horarios. La colección "slots" existe en las reglas actuales, pero no está conectada a una lógica de reserva en app.js.

## Restricción de publicación

Todo desarrollo permanece en la rama fix/formulario-reservas. No fusionar con main, publicar GitHub Pages ni desplegar reglas de Firebase sin autorización explícita.
