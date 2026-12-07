# Disponibilidad y datos de agenda — FG Mantenimientos

**Estado: protección de lectura implementada en la rama de desarrollo. No se consultó, migró ni modificó la base Firebase real.**

## Arquitectura actual

- `bookings/{bookingId}`: reserva y datos de la solicitud. Lectura directa solo para administración.
- `slots/{slotId}`: vínculo interno entre bloque y reserva. Acceso directo solo para administración.
- `availability/{slotId}`: registro auxiliar de ocupación. Acceso directo solo para administración.
- `programmedLocks/{lockId}`: bloqueo determinista de fecha/hora de un trabajo programado. Lectura administrativa; creación y actualización mediante Cloud Functions.
- `scheduleExceptions/{exceptionId}`: cierres administrativos por día o bloque.

El cliente no lee directamente ninguna de estas colecciones. Consulta disponibilidad mediante `getPunctualAvailability`, que devuelve únicamente fecha, inicio, fin y estado de cada bloque. La función comprueba tanto `slots` como `availability`, además de las excepciones, por lo que los bloqueos existentes que estén solo en `slots` siguen considerándose ocupados.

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
- Las Cloud Functions usan Admin SDK y validan autenticación, servicio, horario y disponibilidad antes de modificar los datos.
- La suite aprobada previamente incluyó 11 pruebas de reglas y 25 pruebas de integración de funciones. Las nuevas pruebas de interfaz están en validación aparte.

## Activación futura

Antes de publicar:
1. Ejecutar auditoría en un proyecto de prueba con datos ficticios.
2. Verificar integridad de reservas y bloqueos en el entorno real mediante un respaldo y procedimiento de solo lectura, si se autoriza.
3. Desplegar primero las Cloud Functions actualizadas.
4. Publicar la web que consume las funciones callable.
5. Desplegar las reglas estrictas.
6. Probar los flujos completos con usuarios separados de cliente y administración.

**No se desplegó Firebase, no se migraron datos y no se publicó la aplicación.**
