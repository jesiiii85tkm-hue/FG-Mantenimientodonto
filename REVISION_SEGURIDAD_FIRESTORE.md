# Revisión de seguridad Firestore — FG Mantenimientos

**Estado: implementado en la rama de desarrollo y sometido a pruebas automatizadas. No se desplegó en Firebase ni se publicó la aplicación.**

## 1. Arquitectura actual de la rama

El cliente ya no necesita leer directamente las colecciones internas de reservas o agenda:

- `getPunctualAvailability`: devuelve solo los bloques horarios y su estado (`available`, `occupied`, `closed` o `elapsed`). No devuelve UID, ID de reserva, datos del consultorio ni motivos internos.
- `getMyBookings`: requiere autenticación y consulta únicamente las reservas cuyo `userId` coincide con el UID autenticado. Devuelve una lista permitida de campos para la pantalla “Mis solicitudes”.
- `reservePunctualSlot` y `createBookingRequest`: crean reservas desde Cloud Functions después de validar autenticación, servicio y datos.
- `confirmProgrammedBooking`: requiere que el usuario exista en la colección `admins`. Valida duración configurada (15–600 minutos, múltiplos de 15), inicio en intervalos de 15 minutos entre 08:00 y 17:45, fin máximo 18:00, cierres de agenda, cruces con otros trabajos programados y reservas puntuales que intersectan el intervalo. Crea un bloqueo determinista por cada tramo de 15 minutos dentro de una transacción. La reserva puntual también consulta los locks programados antes de crear sus slots. La duración se guarda en la reserva confirmada.

La pantalla “Mis solicitudes” consume `getMyBookings`; no lee directamente `bookings`. La respuesta no incluye `assignedTechnicianId`, `assignedTechnicianName`, teléfono ni correo. El nombre del técnico permanece interno de FG.

## 2. Reglas aplicadas en `firestore.rules`

- `admins`: cada usuario autenticado puede leer su propio documento; no puede crearlo ni modificarlo desde el cliente.
- `services`: lectura para usuarios autenticados; escritura solo administración.
- `technicians` y `scheduleExceptions`: acceso solo administración.
- `slots` y `availability`: acceso directo solo administración. El cliente consulta disponibilidad mediante la función callable.
- `programmedLocks`: cada documento representa un tramo de 15 minutos ocupado por un trabajo programado. Lectura administrativa; creación y modificación reservadas a Cloud Functions con Admin SDK; la eliminación directa administrativa solo se permite si la misma operación deja la reserva asociada cancelada.
- `bookings`: lectura directa solo administración; creación por cliente denegada; actualización solo administración y sin permitir cambios directos de `confirmedDate`, `confirmedTime` o `coordinatedAt`; eliminación denegada. Las funciones de servidor usan Admin SDK para las operaciones validadas.

## 3. Configuración y pruebas

- `firebase.json` apunta a `firestore.rules`, que es el archivo que se probará y que utilizará Firebase al desplegar reglas.
- `tests/firestore.rules.test.js` lee ese mismo archivo.
- `tests/functions.integration.test.js` comprueba las funciones de reservas y la respuesta filtrada de `getMyBookings`.
- GitHub Actions ejecuta comprobaciones de sintaxis y `npm run test:all` con Firebase Emulator Suite. La última ejecución aprobó **15 pruebas de interfaz, 11 pruebas de reglas y 36 pruebas de integración (62 en total, 0 fallos)**.
- Se retiraron los archivos de reglas duplicados/obsoletos para evitar que el emulador o un despliegue utilicen una política más permisiva.

## 4. Compatibilidad de operaciones administrativas

La agenda administrativa continúa leyendo reservas, técnicos, slots, disponibilidad y locks programados para representar correctamente los bloques ocupados. La creación de excepciones consulta candidatos previamente y los vuelve a verificar mediante lecturas de documentos dentro de la transacción del SDK web. Las actualizaciones de estado y asignación se permiten a administración. La cancelación puede actualizar la reserva y liberar su bloqueo en una transacción; las fechas confirmadas solo se modifican mediante `confirmProgrammedBooking`. La reprogramación de un turno puntual también consulta los bloqueos programados que intersectan el bloque de destino antes de confirmar el cambio.

## 5. Orden necesario para una futura publicación

Como las reglas nuevas bloquean la lectura directa de reservas por parte del cliente, no deben desplegarse antes de que estén disponibles la nueva función y la versión web que la utiliza. El orden previsto es:

1. Desplegar las Cloud Functions actualizadas, incluida `getMyBookings`.
2. Publicar la versión web que consulta “Mis solicitudes” mediante esa función.
3. Desplegar las reglas de `firestore.rules`.
4. Probar inicio de sesión, catálogo, disponibilidad, reserva puntual, solicitud coordinada, confirmación, asignación interna, cancelación y seguimiento del cliente.

**No se ejecutó ninguno de esos despliegues.** La rama `fix/formulario-reservas` sigue separada de `main`.

## 6. Pendientes antes de publicar

- Completar una prueba integral visual en navegador con cuentas separadas de cliente y administrador.
- Verificar la operación completa de reprogramación y cancelación en la agenda antes de publicar.
- Autorizar explícitamente cualquier despliegue o fusión a `main`.
