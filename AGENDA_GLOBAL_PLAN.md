# Agenda global FG Mantenimientos

## Reglas acordadas

- Zona horaria: `America/Argentina/Buenos_Aires`.
- Disponibilidad ordinaria: todos los días, de 08:00 a 18:00.
- Trabajos puntuales: bloques globales de 3 horas, con inicios a las 08:00, 11:00 y 14:00. El tramo 17:00–18:00 queda como margen y no se ofrece como turno puntual.
- Trabajos programados: el cliente puede indicar fecha y hora preferidas entre 08:00 y 18:00. FG debe confirmarlas; la solicitud inicial no ocupa un bloque puntual.
- Si no hay bloque puntual disponible, el cliente puede enviar una solicitud para coordinación, sin ocupar un horario.
- La agenda es global. El cliente no elige ni ve técnicos.
- FG administra el equipo y asigna manualmente cada trabajo.

## Clasificación de servicios

**Programados**
- Instalación.
- Desinstalación.
- Modificación.
- Mudanza.

**Puntuales**
- Los demás trabajos del catálogo, por ejemplo pérdida de aire y cambio de mangueras.

La modalidad se configura individualmente en cada servicio. Si un servicio no encaja claramente, se consulta antes de publicarlo.

## Estado implementado en la rama `fix/formulario-reservas`

- La reserva puntual se crea en servidor con una transacción que valida servicio, precio, fecha, bloque, excepciones y ocupación.
- La función de disponibilidad devuelve solo los tres bloques y su estado: disponible, ocupado, cerrado o vencido. No expone reservas ni motivos internos.
- Las solicitudes programadas y las solicitudes pendientes de coordinación no ocupan bloques puntuales.
- La confirmación de trabajos programados se ejecuta en Cloud Functions, valida el rol administrativo y crea un bloqueo determinista para impedir duplicados.
- La reprogramación de un trabajo programado mueve el bloqueo en una transacción y libera el anterior.
- La reprogramación de reservas puntuales valida el bloque anterior, el destino y las excepciones antes de mover el bloqueo en una transacción administrativa.
- La cancelación registra el estado y libera el bloqueo asociado cuando se verifica que pertenece a esa reserva.
- La administración puede gestionar excepciones por día completo o por bloque; no se permite cerrar un tramo ya ocupado.
- La asignación de técnicos y los estados operativos son internos de FG.
- “Mis solicitudes” usa una función callable que devuelve campos permitidos y omite identificadores/nombres de técnicos y datos de contacto.

## Seguridad aplicada en el repositorio

- `firestore.rules` restringe reservas, slots, disponibilidad, técnicos y excepciones a administración.
- Los clientes no pueden crear ni modificar reservas o bloqueos directamente.
- `firebase.json` y las pruebas apuntan al mismo archivo `firestore.rules`.
- Los cambios de fecha/hora de trabajos programados se hacen mediante función de servidor.
- Las pruebas de reglas e integración se ejecutan con Firebase Emulator Suite.

## Pruebas aprobadas

La última ejecución completa de reservas y seguridad aprobó:
- 11 pruebas de reglas de Firestore.
- 25 pruebas de integración de funciones.
- 36 pruebas en total, sin fallos.

Se añadieron además pruebas de contrato de interfaz para comprobar IDs HTML, pestañas, funciones callable y uso de endpoints filtrados. Esas nuevas pruebas deben completar su primera ejecución de CI antes de considerarlas aprobadas.

## Pendientes antes de publicar

1. Completar CI con las pruebas de contrato de interfaz.
2. Hacer una prueba visual de punta a punta con cuentas de cliente y administración separadas en un entorno de prueba.
3. Verificar registro, inicio de sesión, catálogo, disponibilidad, reserva puntual, coordinación, confirmación programada, asignación, reprogramación, cancelación y seguimiento.
4. Auditar los datos existentes de `bookings`, `slots` y `availability` antes de operar con reservas reales.
5. Revisar permisos y configuración del proyecto Firebase de destino.
6. Preparar el orden de despliegue: funciones, web y reglas, con verificación entre etapas.

## Restricción de publicación

Todo el trabajo permanece en `fix/formulario-reservas`. No fusionar con `main`, publicar GitHub Pages ni desplegar funciones o reglas de Firebase sin autorización explícita.
