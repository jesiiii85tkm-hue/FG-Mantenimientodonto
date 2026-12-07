# Revisión de seguridad Firestore — FG Mantenimientos

**Estado: análisis y diseño. No desplegar estas reglas ni modificar Firebase desde este documento.**

## 1. Alcance revisado

Se inspeccionaron `app.js`, `index.html` y `firestore.rules.proposed` en la rama `fix/formulario-reservas`. El formulario actual escribe en `bookings`; para reservas puntuales escribe además en `slots` dentro de una transacción. Los pedidos programados y los pedidos sin bloque se guardan solamente en `bookings`. La administración lee reservas, bloqueos y técnicos; asigna técnicos y actualiza estados. La cancelación actualiza la reserva y elimina su bloqueo en una transacción.

## 2. Hallazgos confirmados

### A. Lectura de disponibilidad expone documentos internos

El formulario ejecuta `getDocs(collection(db, "slots"))`. La propuesta actual permite `read` a cualquier usuario autenticado sobre toda la colección. Los documentos incluyen `bookingUser` y `bookingId`. Aunque no incluyen nombre o teléfono, esos identificadores no son necesarios para que el cliente sepa si un horario está ocupado.

**Dirección de corrección:** separar la disponibilidad pública mínima de los datos internos. El cliente debe consultar únicamente identificadores de bloque/fecha/estado; el vínculo con la reserva y el UID deben quedar en una colección administrativa protegida. No basta con ocultar campos en la interfaz: Firestore entrega el documento completo cuando autoriza su lectura.

### B. Creación de bloqueo no está vinculada a una reserva válida

La regla propuesta permite crear un documento de `slots` cuando `bookingUser` coincide con el UID autenticado. No exige que exista una reserva correspondiente ni que ambos documentos se creen juntos. La interfaz sí intenta escribirlos en una transacción, pero las reglas también deben imponer esa relación.

**Dirección de corrección:** validar el estado posterior de ambos documentos con `getAfter()`. Al crear una reserva puntual con `slotId`, exigir que el documento de bloqueo posterior exista y coincida en UID, ID de reserva, fecha y horas. Al crear el bloqueo, exigir que la reserva posterior tenga el mismo `slotId`, UID, fecha y horas. Los pedidos programados y los pedidos sin bloque deben poder crear únicamente la reserva y nunca un bloqueo.

### C. Reprogramación administrativa requiere diseño de operación atómica

La regla actual de creación de `slots` no permite a un administrador crear un bloqueo con el UID del cliente, y la regla de actualización de `slots` está denegada. No debe agregarse un botón de reprogramación hasta que una regla específica permita el cambio completo y verifique la relación de la reserva con el nuevo bloqueo.

**Dirección de corrección:** una única transacción administrativa debe leer la reserva, el bloque nuevo y el bloque anterior; verificar que el nuevo esté libre; actualizar la reserva; crear el nuevo bloqueo y eliminar el anterior. Las reglas deben verificar el estado posterior de la reserva y del nuevo bloqueo, y que el bloqueo anterior se elimine solo si pertenecía a esa reserva. Si no se puede demostrar todo en reglas, mover esta operación a un backend confiable (Cloud Functions/servidor con Admin SDK) en vez de abrir permisos amplios al cliente.

### D. Excepciones de agenda aún no tienen colección ni permisos

No existe todavía una colección implementada para cierres/feriados. La futura colección administrativa de excepciones debe permitir escritura solo a administradores. La disponibilidad pública solo debe reflejar el resultado mínimo necesario y no exponer el motivo privado ni quién creó la excepción.

### E. Colección de técnicos

La propuesta ya restringe `technicians` a administradores. Esta regla debe conservarse y probarse; no está desplegada.

## 3. Diseño de datos recomendado para evaluar

- `bookings/{bookingId}`: datos personales y de servicio; lectura por administrador o titular; escritura de creación por el titular con validaciones de campos; actualización administrativa.
- `slots/{slotId}`: relación interna del bloqueo con reserva y UID; lectura y escritura administrativa únicamente, salvo las operaciones de creación transaccional expresamente validadas.
- `availability/{slotId}`: documento mínimo de consulta para usuarios autenticados, sin UID, ID de reserva, nombre, teléfono, dirección ni datos del técnico. Su actualización debe producirse atómicamente con el bloqueo interno y estar protegida para que ningún cliente pueda modificar disponibilidad arbitrariamente.
- `scheduleExceptions/{exceptionId}`: administración exclusiva; fecha, tramo, tipo, motivo, activo, creador y fecha de creación. El motivo/creador no deben exponerse al cliente.
- `technicians/{technicianId}`: administración exclusiva.

Este modelo requiere adaptar las lecturas y escrituras de `app.js`; no es compatible con el flujo actual sin cambios.

## 4. Reglas de validación que deberán cubrirse

1. Cliente autenticado crea una reserva puntual con bloqueo asociado en una misma transacción.
2. Cliente no puede crear bloqueo sin reserva asociada.
3. Cliente no puede crear reserva con `slotId` sin bloqueo coincidente.
4. Cliente no puede crear bloqueos para otro UID ni modificar/eliminar bloqueos existentes.
5. Reserva programada o pendiente de coordinación no genera bloqueo.
6. Administrador puede cancelar reserva y liberar exclusivamente su bloqueo asociado, en una transacción.
7. Administrador puede reprogramar solo a un bloque libre, sin dejar dos bloqueos ni perder la reserva si falla la operación.
8. Solo administradores leen/escriben técnicos, excepciones y datos internos de agenda.
9. Los clientes solo leen la disponibilidad mínima, nunca datos personales o identificadores internos de otras reservas.
10. Los permisos no dependen de que la interfaz oculte botones.

## 5. Plan de implementación seguro

1. Definir el modelo de disponibilidad mínima y cómo se mantiene sincronizado con `slots`.
2. Adaptar el formulario y la agenda administrativa a ese modelo.
3. Escribir una propuesta completa de reglas basada en los campos reales del código.
4. Probar reglas con Firebase Emulator Suite: usuario titular, otro usuario, administrador, concurrencia, cancelación y reprogramación.
5. Revisar resultados y errores de permisos antes de cualquier cambio en el proyecto real.
6. Solicitar autorización explícita antes de desplegar reglas o publicar la aplicación.

## 6. Referencias oficiales consultadas

- Firebase, condiciones de reglas y `getAfter()`: https://firebase.google.com/docs/firestore/security/rules-conditions
- Firebase, transacciones y escrituras atómicas: https://firebase.google.com/docs/firestore/manage-data/transactions

La documentación oficial indica que `getAfter()` permite validar el estado posterior de documentos escritos en una transacción/lote antes de confirmar, y que las transacciones son atómicas: todas las escrituras se aplican o ninguna. También establece límites de llamadas a documentos en reglas; deben considerarse al diseñar la validación.
