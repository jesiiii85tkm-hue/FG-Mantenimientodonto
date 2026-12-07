# FG Mantenimientos — aplicación de servicios odontológicos

Aplicación web para que consultorios odontológicos consulten el catálogo de FG Mantenimientos y envíen solicitudes de servicio. Incluye un panel privado para que FG gestione solicitudes, agenda global, técnicos y catálogo.

## Funciones incluidas

### Área del cliente
- Registro e inicio de sesión con correo y contraseña.
- Catálogo de servicios, modalidades y precios.
- Solicitud de turnos puntuales en bloques globales de 3 horas.
- Solicitud de trabajos programados con fecha y hora preferidas, sujetas a confirmación de FG.
- Solicitudes de coordinación cuando no se elige un bloque libre.
- Pestaña “Mis solicitudes” con seguimiento del estado.
- El cliente no ve ni elige técnicos.

### Administración FG
- Gestión del catálogo, precios y fotografías, con edición de precios desde administración.
- Gestión de técnicos y asignación interna de trabajos.
- Agenda global de siete días, todos los días de la semana.
- Bloqueos por fecha completa o por bloque horario, con verificación de reservas puntuales y trabajos programados actuales o heredados.
- Agenda administrativa que muestra como ocupados los bloques afectados por trabajos programados.
- Confirmación y reprogramación de trabajos programados con duración configurable y bloqueo integral por tramos de 15 minutos, coordinado con reservas puntuales para impedir superposiciones.
- Reprogramación y cancelación de reservas puntuales.
- Estados operativos separados del estado de solicitud.

## Agenda
- Zona horaria: Buenos Aires.
- Disponibilidad ordinaria: 08:00 a 18:00.
- Bloques puntuales: 08:00–11:00, 11:00–14:00 y 14:00–17:00.
- El tramo 17:00–18:00 queda como margen.
- Instalación, desinstalación, modificación y mudanza se configuran como trabajos programados.
- Los trabajos programados no ocupan agenda hasta que FG confirma fecha y hora. Cada servicio programado tiene duración configurable (15–600 minutos); el sistema impide superposiciones entre trabajos programados y turnos puntuales, y permite turnos contiguos.
- La agenda es global; el técnico se asigna internamente.

## Prueba visual aislada

La aplicación incluye un modo de prueba que solo se activa en `localhost` con `?emulator=1`; conecta Authentication, Firestore y Cloud Functions a emuladores locales y evita registrar el service worker en ese modo. No se conecta al proyecto Firebase real.

1. Instalar dependencias: `npm install` y `npm install --prefix functions`.
2. Iniciar emuladores: `firebase emulators:start --only auth,firestore,functions --project demo-fg-mantenimiento`.
3. En otra terminal, cargar datos: `npm run seed:emulator`.
4. En otra terminal, servir la carpeta: `python3 -m http.server 5000`.
5. Abrir `http://localhost:5000/?emulator=1`.

Cuentas de prueba: `admin@fg.test` / `FgAdmin123!` y `cliente@fg.test` / `FgCliente123!`. Son credenciales ficticias, solo para el emulador local. No usarlas en Firebase real.

## Arquitectura y seguridad
- Firebase Authentication gestiona el acceso.
- Cloud Functions valida servicios, precios, fechas, horarios y disponibilidad.
- Las reservas puntuales se crean mediante transacciones del servidor.
- Las funciones de disponibilidad y seguimiento devuelven únicamente campos permitidos.
- Los clientes no leen directamente las colecciones internas de reservas, agenda, técnicos ni bloqueos.
- Las reglas configuradas en `firebase.json` apuntan a `firestore.rules`.
- La cuenta administradora se habilita creando manualmente un documento en `admins` cuyo ID sea el UID autorizado. Las reglas impiden crear o modificar ese documento desde el cliente.

## Pruebas
Ejecutar en un entorno local:

```bash
npm install
npm install --prefix functions
npm run test:all
```

La suite usa Firebase Emulator Suite y contiene:
- 16 pruebas de contrato de interfaz.
- 12 pruebas de reglas de Firestore.
- 37 pruebas de integración de Cloud Functions.

Última ejecución aprobada: 65 pruebas, 0 fallos (16 de interfaz, 12 de reglas y 37 de funciones). [Ver ejecución aprobada en GitHub Actions](https://github.com/jesiiii85tkm-hue/FG-Mantenimientodonto/actions/runs/47891129688).

Auditoría de consistencia de agenda en emulador:

```bash
npm run audit:availability
```

La auditoría es de solo lectura y no debe apuntarse a Firebase real sin procedimiento y autorización específicos.

## Estado de publicación
El desarrollo está en la rama `fix/formulario-reservas`. No se fusionó con `main`, no se publicaron páginas y no se desplegaron reglas ni funciones en Firebase.

Antes de operar con clientes reales todavía debe realizarse una prueba visual de punta a punta en un proyecto de prueba, verificar la configuración de Firebase de destino y autorizar expresamente el despliegue.
