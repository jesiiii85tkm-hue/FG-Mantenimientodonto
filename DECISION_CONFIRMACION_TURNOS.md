# Decisión técnica: confirmación segura de turnos puntuales

## Estado
Propuesta para la rama `fix/formulario-reservas`. No desplegada. No modifica Firebase activo ni los datos reales.

## Hallazgo de la prueba
El primer flujo de reglas intentaba validar tres escrituras relacionadas en una misma transacción:
- `bookings/{bookingId}`
- `slots/{slotId}`
- `availability/{slotId}`

La regla de `bookings` consultaba el turno y la disponibilidad mediante `getAfter()`. A su vez, las reglas de `slots` y `availability` consultaban la reserva mediante `getAfter()`. El emulador rechazó la transacción por esa dependencia circular. El error aparece al evaluar el acceso a `bookings/booking-1` desde la creación del slot. No es un fallo de Java, npm ni de instalación.

## Decisión
No se debe resolver quitando las validaciones ni permitiendo que cualquier usuario cree documentos de ocupación.

La confirmación de un turno puntual debe pasar a una función confiable del servidor (Cloud Functions callable o HTTPS autenticada), que:
1. Verifique que el usuario esté autenticado.
2. Lea el servicio y obtenga del servidor el precio y la modalidad; no confíe en precio ni modalidad enviados por el navegador.
3. Valide que la fecha no sea pasada y que el bloque sea uno de los tres horarios permitidos: 08:00–11:00, 11:00–14:00 o 14:00–17:00.
4. Use una transacción Firestore para comprobar que el slot no existe y crear reserva + slot + disponibilidad de forma atómica.
5. Genere los identificadores y campos de vínculo en el servidor.
6. Devuelva un resultado claro si el horario ya fue tomado.
7. Mantenga los datos internos de `slots` ocultos a clientes. La colección pública `availability` solo expone fecha, inicio, fin y estado de ocupación.

## Separación de solicitudes
- Turno puntual confirmado: solo la función del servidor crea la reserva, el slot y la disponibilidad.
- Solicitud puntual sin horario elegido: puede crear una solicitud pendiente de coordinación, sin ocupar horario.
- Trabajo programado: crea una solicitud pendiente de confirmación, sin ocupar horario.
- La asignación de técnico y los cambios operativos siguen siendo exclusivos de administración.

## Pruebas necesarias antes de producción
- Dos usuarios intentan reservar el mismo bloque simultáneamente: solo uno debe ganar.
- Usuario no autenticado no puede llamar la función.
- Usuario autenticado no puede crear directamente documentos en `slots` ni `availability`.
- El precio y la modalidad se toman del servicio almacenado, no del navegador.
- No se aceptan fechas pasadas, horarios fuera de rango ni bloques inventados.
- La reserva, el slot y la disponibilidad se crean juntos o no se crea ninguno.
- Las solicitudes programadas y de coordinación no crean ocupación.
- Cancelación y reprogramación solo por administración, en transacción segura, conservando historial.

## Cambios de datos pendientes
La app actual todavía consulta `slots` desde el cliente. No cambiar esa lectura a `availability` hasta que:
1. Se implemente la función del servidor.
2. Se pruebe con emulador y datos ficticios.
3. Se prepare y apruebe un plan de migración de los slots existentes.
4. Se aprueben expresamente los cambios de reglas y el despliegue.

## Dependencias y alertas
El primer CI instaló dependencias correctamente y ejecutó el emulador. Reportó 30 avisos de auditoría (18 moderados, 11 altos y 1 crítico) y varios paquetes obsoletos. No ejecutar `npm audit fix --force` a ciegas. El próximo paso es obtener el informe detallado, distinguir dependencias directas/transitivas y actualizar con pruebas.

## Seguridad
La API key web de Firebase incluida en el frontend identifica el proyecto, pero no es un secreto de servidor. La protección real depende de Authentication, reglas estrictas y funciones confiables. No incluir credenciales privadas ni secretos de servicio en el repositorio.
