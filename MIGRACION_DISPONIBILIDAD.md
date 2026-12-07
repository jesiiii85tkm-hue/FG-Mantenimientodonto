# Plan de migración de disponibilidad — FG Mantenimientos

**Estado: planificación únicamente. No modifica Firebase, no publica la aplicación y no cambia reglas activas.**

## Objetivo

Separar la disponibilidad que consulta un cliente de los datos internos que relacionan un bloqueo con una reserva y con el UID de su titular.

- `slots/{slotId}`: vínculo interno entre el bloque y la reserva. Debe quedar protegido para administración y operaciones validadas.
- `availability/{slotId}`: representación mínima para consultar si un bloque está ocupado. No debe contener UID, ID de reserva, nombre, teléfono, dirección, email ni técnico.

## Riesgo que evita este plan

No se debe cambiar el formulario para que lea solamente `availability` hasta haber copiado y verificado los bloqueos ya existentes. Si se cambia antes, los bloqueos históricos que solo estén en `slots` podrían aparecer como libres y permitir una doble reserva.

## Secuencia obligatoria

### 1. Preparación y respaldo

1. Mantener intacta la aplicación publicada y las reglas activas.
2. Antes de migrar, obtener un respaldo/exportación de las colecciones `bookings` y `slots`.
3. Contar los documentos de ambas colecciones.
4. Revisar cada documento de `slots`: que tenga fecha, inicio, fin, bookingId y bookingUser; comprobar que la reserva referenciada exista y que su slotId coincida.
5. Identificar bloqueos huérfanos, reservas con slotId sin bloqueo y duplicados. No corregir ni borrar automáticamente; registrar cada caso para revisión administrativa.

### 2. Preparar la colección mínima

Para cada bloqueo válido de `slots`, preparar un documento con el mismo ID determinístico en `availability`.

Campos permitidos propuestos:
- `date`: fecha del bloque.
- `start`: hora de inicio.
- `end`: hora de fin.
- `occupied`: true.

No copiar ningún dato de cliente, UID, bookingId, dirección, teléfono, email ni técnico.

La preparación debe poder repetirse sin crear duplicados y debe informar cuántos documentos creó, cuántos ya existían y cuáles no pudo procesar.

### 3. Verificación antes del cambio

No continuar hasta comprobar:
- Cada slot válido tiene exactamente un documento availability con el mismo ID.
- Ningún documento availability contiene campos privados.
- Los bloqueos con inconsistencias fueron resueltos manualmente o quedaron fuera de la activación hasta ser revisados.
- La cantidad de bloqueos válidos coincide entre ambas colecciones.
- La agenda administrativa sigue pudiendo relacionar slots con bookings.

### 4. Adaptación del código en la rama de prueba

Una vez preparada y verificada la migración:
- El formulario público consulta únicamente `availability`.
- La reserva puntual crea `bookings`, `slots` y `availability` en una sola transacción.
- La transacción comprueba que el bloque interno y el documento de disponibilidad no existan antes de reservar.
- La cancelación elimina `slots` y `availability` y actualiza `bookings` en una sola transacción.
- La agenda administrativa sigue leyendo `slots` y `bookings`; nunca necesita exponer esos datos al cliente.
- Las solicitudes programadas y las solicitudes pendientes de coordinación no crean documentos en ninguna de las dos colecciones de bloqueos.

### 5. Reglas y pruebas

La propuesta de reglas debe:
- Permitir a usuarios autenticados leer únicamente la disponibilidad mínima.
- Impedir que un cliente cree, modifique o elimine disponibilidad por separado.
- Exigir que la reserva puntual y sus documentos de bloqueo/disponibilidad coincidan en el estado posterior de la misma operación atómica mediante `getAfter()`.
- Proteger `slots`, `technicians` y `scheduleExceptions` para administración, con excepciones estrictas y justificadas para operaciones de reserva/cancelación validadas.
- Limitar la lectura de `bookings` al titular y a administradores.
- Validar los campos y estados permitidos, no solo el UID.

Pruebas necesarias en Firebase Emulator Suite:
1. Cliente reserva un bloque libre: se crean los tres documentos relacionados.
2. Dos clientes intentan reservar el mismo bloque: solo una operación tiene éxito.
3. Cliente intenta crear solo `slots` o solo `availability`: se rechaza.
4. Cliente intenta leer `slots` o reservas ajenas: se rechaza.
5. Cliente consulta disponibilidad: recibe únicamente los campos mínimos.
6. Cancelación autorizada elimina ambos bloqueos y actualiza la reserva de forma atómica.
7. Si una escritura falla, no queda ningún documento parcial.
8. Admin puede consultar la agenda y los técnicos; un cliente no puede hacerlo.

### 6. Activación y reversión

La activación en Firebase y la publicación son pasos separados y requieren autorización explícita.

Antes de activar:
- respaldar nuevamente los datos;
- verificar la equivalencia entre `slots` y `availability`;
- ejecutar las pruebas del emulador;
- revisar las reglas completas y los permisos efectivos.

Si se detecta un problema, detener nuevas reservas y volver al código/reglas previamente aprobados siguiendo un procedimiento revisado. No borrar `slots`, `availability` ni reservas como método de reversión.

## Límites actuales

- No se ha consultado ni modificado la base Firebase real.
- No se conoce todavía el volumen ni la consistencia de los documentos existentes.
- El repositorio ya contiene `firebase.json`, `package.json`, reglas aisladas de prueba y pruebas automatizadas para Firebase Emulator Suite.
- Se agregó `scripts/audit-availability.js`: auditoría de solo lectura que exige el emulador y compara `slots`, `bookings` y `availability`, detectando relaciones inconsistentes y campos privados. Se ejecuta con `npm run audit:availability`.
- La auditoría no migra, no crea ni modifica documentos. La migración real continúa pendiente de respaldo, inspección y autorización explícita.
- Este documento no autoriza despliegues, migraciones ni cambios en producción.
