# Pruebas de integración de reservas

Ejecutar en el entorno de desarrollo:

```bash
npm install
npm install --prefix functions
npm run test:all
```

Las pruebas usan exclusivamente el proyecto local de emulador `demo-fg-mantenimiento`. No deben apuntar a un proyecto Firebase real.

La suite completa aprobada en CI contiene 16 pruebas de contrato de interfaz, 12 pruebas de reglas de Firestore y 37 pruebas de integración de Cloud Functions (65 en total). La suite cubre:
- Creación atómica de booking, slot y availability.
- Dos clientes intentando reservar el mismo bloque simultáneamente.
- Rechazo de bloques horarios inválidos y usuarios no autenticados.
- Validación de modalidad de servicio.
- Solicitudes programadas y solicitudes de coordinación sin ocupar horarios.
- Cruces entre reservas puntuales y trabajos programados, incluidos intentos concurrentes.
- Disponibilidad pública que refleja locks programados sin revelar IDs internos.
- Reprogramación administrativa de reservas puntuales que respeta los bloqueos programados.
- Creación de excepciones con lecturas compatibles con el SDK web y visualización administrativa de bloqueos programados actuales y heredados.
- Límite horario inclusivo hasta las 18:00 y edición de precios desde administración.
- Reglas de Firestore que permiten administrar el catálogo solo a usuarios administradores y bloquean cambios de clientes.
- Precio y modalidad leídos desde Firestore, no confiados al navegador.

## Prueba visual local aislada

Para probar la interfaz completa sin tocar Firebase real:

1. `npm install && npm install --prefix functions`
2. `firebase emulators:start --only auth,firestore,functions --project demo-fg-mantenimiento`
3. En otra terminal: `npm run seed:emulator`
4. En otra terminal: `python3 -m http.server 5000`
5. Abrir `http://localhost:5000/?emulator=1`.

Usar `admin@fg.test` / `FgAdmin123!` para revisar el panel y `cliente@fg.test` / `FgCliente123!` para revisar la experiencia del consultorio. Los emuladores son locales y no deben reemplazarse por un proyecto real.

La ejecución de CI es la que determina el resultado; la existencia del test no equivale a una prueba aprobada.
