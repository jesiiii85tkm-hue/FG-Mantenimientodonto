# Pruebas de integración de reservas

Ejecutar en el entorno de desarrollo:

```bash
npm install
npm install --prefix functions
npm run test:all
```

Las pruebas usan exclusivamente el proyecto local de emulador `demo-fg-mantenimiento`. No deben apuntar a un proyecto Firebase real.

La suite cubre:
- Creación atómica de booking, slot y availability.
- Dos clientes intentando reservar el mismo bloque simultáneamente.
- Rechazo de bloques horarios inválidos y usuarios no autenticados.
- Validación de modalidad de servicio.
- Solicitudes programadas y solicitudes de coordinación sin ocupar horarios.
- Precio y modalidad leídos desde Firestore, no confiados al navegador.

La ejecución de CI es la que determina el resultado; la existencia del test no equivale a una prueba aprobada.
