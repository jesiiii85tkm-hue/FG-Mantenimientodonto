# Decisión técnica: reservas y confirmación de turnos FG

**Estado actual: implementado y probado en la rama `fix/formulario-reservas`. No desplegado en Firebase.**

## Reserva puntual

La función callable `reservePunctualSlot`:
1. Requiere usuario autenticado.
2. Valida fecha y uno de los tres bloques permitidos: 08:00–11:00, 11:00–14:00 o 14:00–17:00.
3. Rechaza fechas pasadas, bloques que ya comenzaron y excepciones de agenda.
4. Lee el servicio, su modalidad y precio desde Firestore; no confía en el precio enviado por el navegador.
5. Crea reserva, slot y availability en una única transacción.
6. Impide que dos clientes ocupen el mismo bloque.

## Solicitudes sin reserva inmediata

- Servicio puntual sin bloque elegido: crea una solicitud pendiente de coordinación, sin ocupar horario.
- Servicio programado: guarda fecha y hora preferidas como pendiente de confirmación, sin ocupar horario.
- La solicitud programada solo ocupa agenda cuando FG confirma fecha y hora. Cada servicio debe tener duración configurada (15 a 600 minutos, múltiplos de 15). El inicio se confirma en intervalos de 15 minutos entre 08:00 y 17:45, y el trabajo debe terminar como máximo a las 18:00. La confirmación comprueba también los bloques puntuales reservados; las reservas puntuales consultan los locks programados para evitar cruces en ambos sentidos, incluso ante solicitudes concurrentes.

## Confirmación y reprogramación de trabajos programados

La función callable `confirmProgrammedBooking`:
- exige autenticación y pertenencia a la colección `admins`;
- valida fecha y hora en horario de Buenos Aires;
- crea o actualiza un bloqueo determinista;
- verifica que no exista otro trabajo confirmado en el mismo horario;
- al reprogramar, libera el bloqueo anterior en la misma transacción;
- no asigna ni revela técnicos al cliente.

## Disponibilidad y privacidad

- `getPunctualAvailability` devuelve únicamente los estados de los tres bloques. No devuelve UID, bookingId, datos de contacto ni motivos internos.
- `getMyBookings` devuelve al usuario autenticado solo sus solicitudes y una lista permitida de campos.
- La web no lee directamente reservas o disponibilidad desde la cuenta del cliente.
- Las reglas de `firestore.rules` bloquean lectura/escritura directa de clientes sobre colecciones internas.

## Reprogramación y cancelación de turnos puntuales

La interfaz administrativa utiliza transacciones para verificar la reserva original, comprobar disponibilidad y excepciones del destino, consultar todos los `programmedLocks` de 15 minutos que intersectan el bloque puntual completo de tres horas, crear el nuevo bloqueo y liberar el anterior. Rechaza el destino si se superpone con un trabajo programado. La cancelación actualiza la reserva y elimina únicamente los bloqueos cuya relación con esa reserva se verifica.

La validación también comprueba que un trabajo pueda finalizar exactamente a las 18:00, sin superar ese límite. La administración permite actualizar el precio de cada servicio sin recrearlo.

Estas operaciones administrativas deben volver a comprobarse en una prueba visual de punta a punta antes de publicar.

## Pruebas automatizadas

La última ejecución completa aprobó:
- 16 pruebas de contrato de interfaz.
- 11 pruebas de reglas de Firestore.
- 37 pruebas de integración de Cloud Functions.
- 64 pruebas en total, 0 fallos en la última ejecución aprobada (GitHub Actions run 47889946358).

## Despliegue

No se ha ejecutado ningún despliegue de Cloud Functions, Hosting, GitHub Pages ni reglas de Firestore. No se fusionó la rama con `main`. Todo despliegue o fusión requiere autorización expresa.
