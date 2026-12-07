# Disponibilidad y datos de agenda — FG Mantenimientos

**Estado: protección de lectura implementada en la rama de desarrollo. No se consultó, migró ni modificó la base Firebase real.**

## Arquitectura actual

- `bookings/{bookingId}`: reserva y datos de la solicitud. Lectura directa solo para administración.
- `slots/{slotId}`: vínculo interno entre bloque y reserva. Acceso directo solo para administración.
- `availability/{slotId}`: registro auxiliar de ocupación. Acceso directo solo para administración.
- `programmedLocks/{lockId}`: bloqueo determinista por cada tramo de 15 minutos del intervalo de un trabajo programado. El ID sigue el formato `YYYY-MM-DD_HHmm`; cada documento conserva el `bookingId`, fecha, hora inicial del trabajo y duración. Lectura administrativa; creación y actualización mediante Cloud Functions.
- `scheduleExceptions/{exceptionId}`: cierres administrativos por día o bloque.

La agenda administrativa consulta los locks y los trabajos confirmados heredados para marcar como ocupados los bloques afectados. Las operaciones de bloqueo usan lecturas de documentos dentro de las transacciones del SDK web, no consultas dentro de ellas.

El cliente no lee directamente ninguna de estas colecciones. Consulta disponibilidad mediante `getPunctualAvailability`, que devuelve únicamente fecha, inicio, fin y estado de cada bloque. La función comprueba `slots`, `availability`, excepciones y todos los `programmedLocks` de 15 minutos que intersectan cada bloque puntual. Así, un trabajo programado confirmado también aparece como ocupado en la disponibilidad pública, sin exponer su ID ni datos internos.

El cliente consulta sus propias solicitudes mediante `getMyBookings`, que filtra por el UID autenticado y devuelve una lista explícita de campos permitidos. No entrega nombre ni ID del técnico, email ni teléfono.

## ¿Hace falta migrar los slots para proteger la lectura?

No para el nuevo flujo de consulta: la lectura se trasladó a una función de servidor que revisa las colecciones internas y devuelve estados mínimos. No es necesario exponer `availability` al cliente ni copiar los datos para habilitar esa protección.

Sí sigue siendo recomendable auditar la consistencia entre `bookings`, `slots` y `availability` antes de publicar, para detectar:
- slots sin reserva asociada;
- reservas con `slotId` sin slot;
- diferencias entre `slots` y `availability`;
- documentos auxiliares huérfanos o inconsistentes.

## Auditoría disponible

El repositorio incluye `scripts/audit-availability.js`, que compara las colecciones en un entorno Firebase Emulator. Se ejecuta con:

```bash
npm run audit:availability
```

La auditoría es de solo lectura. No crea, modifica ni elimina documentos. No debe apuntarse a un proyecto Firebase real sin un procedimiento separado y autorización explícita.

## Reglas y pruebas

- `firestore.rules` es el archivo configurado en `firebase.json`.
- Los tests de reglas leen ese mismo archivo.
- Clientes no pueden leer ni escribir directamente reservas, slots, availability, técnicos, excepciones o programmedLocks.
- Las Cloud Functions usan Admin SDK y validan autenticación, servicio, duración (15–600 minutos en múltiplos de 15), horario (inicio 08:00–17:45, final máximo 18:00), cierres y superposición de intervalos antes de confirmar. Los bloqueos de todos los tramos se escriben en una sola transacción. La reserva puntual consulta esos locks y la confirmación programada consulta slots y availability de los bloques puntuales afectados, para impedir cruces en ambos sentidos y serializar operaciones concurrentes.
- La suite aprobada incluye 16 pruebas de interfaz, 11 pruebas de reglas y 37 pruebas de integración de funciones (64 en total, 0 fallos; GitHub Actions run 47889946358).

## Activación futura

Antes de publicar:
1. Ejecutar auditoría en un proyecto de prueba con datos ficticios.
2. Verificar integridad de reservas y bloqueos en el entorno real mediante un respaldo y procedimiento de solo lectura, si se autoriza.
3. Desplegar primero las Cloud Functions actualizadas.
4. Publicar la web que consume las funciones callable.
5. Desplegar las reglas estrictas.
6. Probar los flujos completos con usuarios separados de cliente y administración.

**No se desplegó Firebase, no se migraron datos y no se publicó la aplicación.**
