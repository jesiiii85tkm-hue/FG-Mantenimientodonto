# Conectar la recepción de solicitudes de FG

Esta primera conexión usa Google Sheets y Google Apps Script. No requiere Firebase Blaze ni tarjeta. La hoja queda guardada en la cuenta Google que haga la configuración. La página pública solo puede agregar solicitudes; no puede leer la hoja.

## Preparación (una sola vez)

1. Desde tu celular, abrí Google Drive y creá una hoja de cálculo llamada **FG Mantenimientos - Solicitudes** (o entrá a una hoja nueva).
2. En la hoja, abrí el menú **Extensiones → Apps Script**. Si desde el celular no aparece, activá en Chrome **Sitio para computadoras**.
3. En el editor, borrá el código de ejemplo y pegá el contenido completo de `Code.gs` de esta carpeta.
4. Guardá el proyecto con el nombre **FG Solicitudes**.
5. En la lista de funciones, elegí `setup` y tocá **Ejecutar**. Aceptá los permisos de Google. El script crea una pestaña llamada **Solicitudes** con sus columnas. Si se creó una hoja nueva desde Apps Script, la URL aparece en el registro de ejecución.
6. Tocá **Implementar → Nueva implementación**.
7. Tipo: **Aplicación web**.
8. Ejecutar como: **Yo**.
9. Quién tiene acceso: **Cualquier persona**. Esto permite que los consultorios envíen el formulario sin iniciar sesión en Google.
10. Tocá **Implementar** y copiá la URL que termina en `/exec`.

## Conectar la página FG

La URL `/exec` es pública. En el siguiente paso se configura en la página como destino del formulario. No la publiques en redes ni la compartas como enlace de administración: es solo la dirección de recepción.

## Cómo administrás los pedidos

Abrí la hoja privada **FG Mantenimientos - Solicitudes** desde tu Google Drive. Cada envío aparece como una fila nueva con estado **Pendiente**. Vos podés actualizar ese estado y responder al cliente por teléfono o WhatsApp. La página no confirma turnos automáticamente.

## Importante

- No compartas la hoja de cálculo con los clientes.
- No pongas contraseñas, claves ni datos bancarios en el formulario.
- La URL de Apps Script es pública y puede recibir spam; el código incluye validaciones básicas y un campo trampa, pero no reemplaza un sistema avanzado de protección.
- Antes de anunciar la app, hacé una solicitud de prueba y verificá que aparezca en la hoja.
- Si Google muestra una advertencia de aplicación no verificada, solo autorizá el script que vos acabás de crear desde tu propia cuenta.
