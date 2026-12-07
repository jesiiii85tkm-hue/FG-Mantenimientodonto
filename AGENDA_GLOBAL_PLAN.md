# Agenda global FG Mantenimientos

## Reglas acordadas

- Zona horaria: `America/Argentina/Buenos_Aires`.
- Disponibilidad ordinaria: todos los días, de 08:00 a 18:00.
- Trabajos puntuales: bloques globales de 3 horas, con inicios a las 08:00, 11:00 y 14:00. El tramo 17:00–18:00 queda como margen y no se ofrece como turno puntual.
- Trabajos programados: el cliente propone fecha y hora; FG confirma. El inicio debe estar entre 08:00 y 17:45, en intervalos de 15 minutos, y la duración del servicio se configura desde administración.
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
- Cada servicio programado tiene una duración configurable en minutos (15 a 600, múltiplos de 15). La confirmación server-side valida el rol administrativo, la duración y que el trabajo termine como máximo a las 18:00.
- La confirmación crea bloqueos deterministas por cada tramo de 15 minutos del intervalo completo; impide cruces aunque los trabajos tengan horas de inicio diferentes y permite horarios contiguos.
- La agenda cruza ambos tipos de trabajo: una reserva puntual no puede ocupar tramos con locks programados, y un trabajo programado no puede invadir un bloque puntual ya reservado. Las dos operaciones consultan los documentos compartidos dentro de transacciones para resolver carreras concurrentes.
- Se validan los cierres de FG por día o por bloque contra el intervalo completo. La duración queda guardada en la reserva confirmada.
- La reprogramación de un trabajo programado mueve el bloqueo en una transacción y libera el anterior.
- La reprogramación administrativa de reservas puntuales valida el bloque anterior, el destino, las excepciones y todos los locks programados de 15 minutos que intersectan el bloque completo de tres horas antes de mover el bloqueo en una transacción. Rechaza destinos que se superponen con trabajos programados.
- La reprogramación y cancelación liberan todos los tramos anteriores cuando se verifica que pertenecen a esa reserva. Las reservas antiguas sin duración guardada usan la duración configurada en su servicio para detectar cruces.
- La administración puede gestionar excepciones por día completo o por bloque; no se permite cerrar un tramo ya ocupado.
- La agenda administrativa refleja los locks programados y detecta también trabajos confirmados antiguos sin locks, para no mostrar como libre un bloque ocupado.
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
- 16 pruebas de contrato de interfaz.
- 11 pruebas de reglas de Firestore.
- 37 pruebas de integración de funciones.
- 64 pruebas en total, sin fallos en la ejecución aprobada de GitHub Actions (run 47889946358).

## Pendientes antes de publicar

2. Hacer una prueba visual de punta a punta con cuentas de cliente y administración separadas en un entorno de prueba.
3. Verificar registro, inicio de sesión, catálogo, disponibilidad, reserva puntual, coordinación, confirmación programada, asignación, reprogramación, cancelación y seguimiento.
4. Auditar los datos existentes de `bookings`, `slots` y `availability` antes de operar con reservas reales.
5. Revisar permisos y configuración del proyecto Firebase de destino.
6. Preparar el orden de despliegue: funciones, web y reglas, con verificación entre etapas.

## Restricción de publicación

Todo el trabajo permanece en `fix/formulario-reservas`. No fusionar con `main`, publicar GitHub Pages ni desplegar funciones o reglas de Firebase sin autorización explícita.
