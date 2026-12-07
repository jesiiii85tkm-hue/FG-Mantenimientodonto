import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, functions, firebaseConfig, serviceWorker, seedScript] = await Promise.all([
  readFile(new URL("../index.html", import.meta.url), "utf8"),
  readFile(new URL("../app.js", import.meta.url), "utf8"),
  readFile(new URL("../functions/index.js", import.meta.url), "utf8"),
  readFile(new URL("../firebase.json", import.meta.url), "utf8"),
  readFile(new URL("../sw.js", import.meta.url), "utf8"),
  readFile(new URL("../scripts/seed-emulator.js", import.meta.url), "utf8")
]);
const firebaseJson = JSON.parse(firebaseConfig);

function matches(source, expression) {
  return [...source.matchAll(expression)].map(match => match[1]);
}

test("todos los elementos HTML utilizados por la aplicación existen y no hay IDs duplicados", () => {
  const htmlIds = matches(html, /\bid=["']([^"']+)["']/g);
  const appIds = matches(app, /\$\(["']([^"']+)["']\)/g);
  const duplicates = htmlIds.filter((id, index) => htmlIds.indexOf(id) !== index);
  const missing = [...new Set(appIds.filter(id => !htmlIds.includes(id)))];

  assert.deepEqual(duplicates, [], "Hay IDs HTML duplicados");
  assert.deepEqual(missing, [], "La aplicación referencia IDs que no existen en index.html");
});

test("cada pestaña apunta a una sección existente", () => {
  const htmlIds = new Set(matches(html, /\bid=["']([^"']+)["']/g));
  const tabIds = [...new Set(matches(html, /data-tab=["']([^"']+)["']/g))];
  const missing = tabIds.filter(id => !htmlIds.has(id));

  assert.deepEqual(missing, [], "Hay pestañas sin sección correspondiente");
  assert.match(html, /id="navCatalog"/);
  assert.match(html, /getElementById\('navCatalog'\)\?\.addEventListener\('click'/);
});

test("todas las funciones callable usadas por la web están exportadas por Cloud Functions", () => {
  const called = [...new Set(matches(app, /httpsCallable\(functions,\s*["']([^"']+)["']\)/g))];
  const missing = called.filter(name => !new RegExp("exports\\." + name + "\\s*=").test(functions));

  assert.deepEqual(missing, [], "La web llama funciones que no están exportadas");
});

test("el seguimiento del cliente usa la respuesta filtrada del servidor", () => {
  const start = app.indexOf("async function loadMyRequests()");
  const end = app.indexOf("\nasync function loadServices()", start);
  assert.notEqual(start, -1, "No se encontró loadMyRequests");
  assert.notEqual(end, -1, "No se encontró el final de loadMyRequests");
  const source = app.slice(start, end);

  assert.match(source, /await getMyBookings\(\)/);
  assert.doesNotMatch(source, /getDocs\s*\(|collection\(db,\s*["']bookings["']\)/);
});

test("la disponibilidad de cliente se consulta por la función pública y no por lectura directa", () => {
  const start = app.indexOf("async function loadAvailableSlots()");
  const end = app.indexOf("\n// ENVÍO DE SOLICITUDES", start);
  assert.notEqual(start, -1, "No se encontró loadAvailableSlots");
  assert.notEqual(end, -1, "No se encontró el final de loadAvailableSlots");
  const source = app.slice(start, end);

  assert.match(source, /getPunctualAvailability/);
  assert.doesNotMatch(source, /getDocs\s*\(|collection\(db,\s*["']availability["']\)/);
});


test("el envío de reservas bloquea el doble clic y siempre recupera el botón", () => {
  assert.match(app, /if \(bookingSubmitting\) return;/);
  assert.match(app, /bookingSubmitting = true;\s*\$\("bookBtn"\)\.disabled = true;/);
  assert.match(app, /finally\s*\{\s*bookingSubmitting = false;\s*\$\("bookBtn"\)\.disabled = false;\s*\$\("bookBtn"\)\.textContent = "Enviar solicitud de turno";/);
});

test("el seguimiento del cliente no contiene ni renderiza datos del técnico", () => {
  const start = functions.indexOf("exports.getMyBookings =");
  assert.notEqual(start, -1, "No se encontró getMyBookings");
  const source = functions.slice(start);
  assert.doesNotMatch(source, /assignedTechnician|technicianId|technicianName/);
  const viewStart = app.indexOf("async function loadMyRequests()");
  const viewEnd = app.indexOf("\nasync function loadServices()", viewStart);
  assert.notEqual(viewStart, -1);
  assert.notEqual(viewEnd, -1);
  const customerView = app.slice(viewStart, viewEnd);
  assert.doesNotMatch(customerView, /booking\.(?:assignedTechnicianId|technicianId|technicianName|technicianEmail|technicianPhone)/i);
});

test("la disponibilidad pública devuelve solo fecha, bloque y estado", () => {
  const start = functions.indexOf("exports.getPunctualAvailability =");
  const end = functions.indexOf("exports.confirmProgrammedBooking =", start);
  assert.notEqual(start, -1, "No se encontró getPunctualAvailability");
  assert.notEqual(end, -1, "No se encontró el final de getPunctualAvailability");
  const source = functions.slice(start, end);
  assert.match(source, /return \{\s*start,\s*end: BLOCKS\[start\],\s*status:/);
  assert.doesNotMatch(source, /bookingId|userId|clientName|clinicName|phone|email|reason/);
});


test("la administración permite actualizar precios y configurar duración para cada servicio programado", () => {
  assert.match(html, /id="programDurationField"/);
  assert.match(html, /id="newDuration"[^>]*step="15"/);
  assert.match(app, /durationMinutes/);
  assert.match(app, /Guardar duración/);
  assert.match(app, /programmedLockIds/);
  assert.match(app, /priceInput\.type = "number"/);
  assert.match(app, /Number\.isInteger\(price\)/);
  assert.match(app, /updateDoc\(doc\(db, "services", d\.id\), \{ price \}\)/);
});

test("la agenda impide crear bloqueos de FG sobre trabajos programados", () => {
  assert.match(app, /const lockRefs = ranges\.flatMap/);
  assert.match(app, /overlapsProgrammed/);
});

test("la confirmación programada bloquea el intervalo completo en tramos de 15 minutos", () => {
  assert.match(functions, /function programmedInterval/);
  assert.match(functions, /durationMinutes/);
  assert.match(functions, /intervalo se superpone/);
  assert.match(functions, /confirmedEndTime/);
});


test("el cliente ve el horario completo de su trabajo programado confirmado", () => {
  assert.match(functions, /confirmedEndTime: booking\.confirmedEndTime/);
  assert.match(app, /booking\.confirmedEndTime \? " a " \+ booking\.confirmedEndTime/);
});

test("la reprogramación administrativa de turnos puntuales respeta bloqueos programados", () => {
  const start = app.indexOf('const reschedule = document.createElement("div")');
  const end = app.indexOf('if (b.scheduleType === "Programado"', start);
  assert.notEqual(start, -1, "No se encontró el control de reprogramación puntual");
  assert.notEqual(end, -1, "No se encontró el final del control de reprogramación puntual");
  const source = app.slice(start, end);
  assert.match(source, /programmedLockIds\(newDate, newStart, 180\)/);
  assert.match(source, /transaction\.get\(lockRef\)/);
  assert.match(source, /programmedLockSnaps\.some\(lockSnap => lockSnap\.exists\(\)\)/);
});

test("los bloqueos administrativos respetan trabajos programados heredados sin locks", () => {
  const start = app.indexOf('$("addException").onclick');
  const end = app.indexOf("// EQUIPO TÉCNICO", start);
  assert.notEqual(start, -1, "No se encontró el control de bloqueos administrativos");
  assert.notEqual(end, -1, "No se encontró el final del control de bloqueos administrativos");
  const source = app.slice(start, end);
  assert.match(source, /where\("confirmedDate", "==", date\)/);
  assert.match(source, /booking\.scheduleType === "Programado"/);
  assert.match(source, /overlapsLegacyProgrammed/);
  assert.match(source, /booking\.durationMinutes/);
});

test("la creación de bloqueos no usa consultas dentro de transacciones del SDK web", () => {
  const start = app.indexOf('$("addException").onclick');
  const end = app.indexOf("// EQUIPO TÉCNICO", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const source = app.slice(start, end);
  assert.match(source, /programmedBookingsCandidateSnap = await getDocs\(programmedBookingsQuery\)/);
  assert.match(source, /candidateBookingRefs/);
  assert.match(source, /transaction\.get\(ref\)/);
  assert.match(source, /transaction\.get\(doc\(db, "services"/);
  assert.doesNotMatch(source, /transaction\.get\(\s*query\(/);
});

test("la agenda administrativa refleja los bloqueos de trabajos programados y la zona horaria de Buenos Aires", () => {
  const start = app.indexOf("async function loadAdmin()");
  const end = app.indexOf('$("adminBookings").innerHTML', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const source = app.slice(start, end);
  assert.match(source, /getDocs\(collection\(db, "programmedLocks"\)\)/);
  assert.match(source, /programmedLockIdsSet\.has/);
  assert.match(source, /legacyProgrammed/);
  assert.match(source, /timeZone: "America\/Argentina\/Buenos_Aires"/);
  assert.match(source, /day\.setUTCDate/);
});

test("la solicitud programada valida el mismo rango y los mismos intervalos de 15 minutos que el servidor", () => {
  assert.match(app, /requestedTime > "17:45"/);
  assert.match(app, /requestedMinutes % 15 !== 0/);
  assert.match(app, /entre las 08:00 y las 17:45, en intervalos de 15 minutos/);
  assert.match(html, /id="requestedTime" type="time" min="08:00" max="17:45" step="900"/);
  assert.match(functions, /requestedTime < "08:00" \|\| requestedTime > "17:45"/);
  assert.match(functions, /Number\(requestedTime\.slice\(3\)\) % 15 !== 0/);
});

test("el modo de prueba conecta Auth, Firestore y Functions solo desde localhost", () => {
  assert.match(app, /\["localhost", "127\.0\.0\.1"\]\.includes\(location\.hostname\)/);
  assert.match(app, /new URLSearchParams\(location\.search\)\.get\("emulator"\) === "1"/);\n  assert.match(app, /projectId: "demo-fg-mantenimiento"/);
  assert.match(app, /connectAuthEmulator\(auth, "http:\/\/127\.0\.0\.1:9099"/);
  assert.match(app, /connectFirestoreEmulator\(db, "127\.0\.0\.1", 8080\)/);
  assert.match(app, /connectFunctionsEmulator\(functions, "127\.0\.0\.1", 5001\)/);
  assert.match(app, /"serviceWorker" in navigator && !useEmulators/);
  assert.equal(firebaseJson.emulators.auth.port, 9099);
  assert.equal(firebaseJson.emulators.firestore.port, 8080);
  assert.equal(firebaseJson.emulators.functions.port, 5001);
});

test("el service worker renueva la caché y prioriza la versión actual cuando hay conexión", () => {
  assert.match(serviceWorker, /CACHE_NAME = "fg-pwa-v2"/);
  assert.match(serviceWorker, /self\.skipWaiting\(\)/);
  assert.match(serviceWorker, /self\.clients\.claim\(\)/);
  assert.match(serviceWorker, /key\.startsWith\("fg-pwa-"\)/);
  assert.match(serviceWorker, /const response = await fetch\(request\)/);
  assert.match(serviceWorker, /cache\.put\(request, response\.clone\(\)\)/);
});

test("el script de datos de prueba exige emuladores y solo crea cuentas ficticias", () => {
  assert.match(seedScript, /!process\.env\.FIRESTORE_EMULATOR_HOST/);
  assert.match(seedScript, /!process\.env\.FIREBASE_AUTH_EMULATOR_HOST/);
  assert.match(seedScript, /demo-fg-mantenimiento/);
  assert.match(seedScript, /admin@fg\.test/);
  assert.match(seedScript, /cliente@fg\.test/);
  assert.match(seedScript, /createdForEmulator: true/);
});

test("el acceso permite solicitar recuperación de contraseña por correo", () => {
  assert.match(html, /id="resetPassword"/);
  assert.match(app, /sendPasswordResetEmail\(auth, email\)/);
  assert.match(app, /Si ese correo tiene una cuenta, vas a recibir un enlace/);
});

test("la administración impide crear bloqueos redundantes que se superponen", () => {
  const start = app.indexOf('$("addException").onclick');
  const end = app.indexOf("// EQUIPO TÉCNICO", start);
  const source = app.slice(start, end);
  assert.match(source, /coveringExceptionRefs/);
  assert.match(source, /block === "ALL"/);
  assert.match(source, /scheduleExceptions", date \+ "_ALL"/);
  assert.match(source, /Ya existe otro bloqueo que cubre ese horario/);
});
