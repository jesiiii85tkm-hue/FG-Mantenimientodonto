
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, onAuthStateChanged, signOut, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, runTransaction, query, where, orderBy, serverTimestamp, connectFirestoreEmulator } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getFunctions, httpsCallable, connectFunctionsEmulator } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";

const firebaseConfig = {
  apiKey: "AIzaSyAMVLTMMVD3oV1jkbrf31w8zL5Hrgexbsc",
  authDomain: "fg-mantenimiento-odonto.firebaseapp.com",
  projectId: "fg-mantenimiento-odonto",
  storageBucket: "fg-mantenimiento-odonto.firebasestorage.app",
  messagingSenderId: "312006828969",
  appId: "1:312006828969:web:1d67706e3317878fe71ab8"
};

// El modo emulador solo se activa en localhost y nunca apunta al proyecto real.
const useEmulators = ["localhost", "127.0.0.1"].includes(location.hostname)
  && new URLSearchParams(location.search).get("emulator") === "1";
const app = initializeApp(useEmulators
  ? { ...firebaseConfig, projectId: "demo-fg-mantenimiento" }
  : firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app);

if (useEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
}

const reservePunctualSlot = httpsCallable(functions, "reservePunctualSlot");
const createBookingRequest = httpsCallable(functions, "createBookingRequest");
const confirmProgrammedBooking = httpsCallable(functions, "confirmProgrammedBooking");
const getMyBookings = httpsCallable(functions, "getMyBookings");
const $ = id => document.getElementById(id);

let currentUser = null;
let isAdmin = false;
let servicesCache = [];
let techniciansCache = [];

function message(id, value) {
  $(id).textContent = value;
}

function money(value) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0
  }).format(Number(value) || 0);
}

function programmedLockIds(date, time, durationMinutes) {
  const [hour, minute] = time.split(":").map(Number);
  const start = hour * 60 + minute;
  const duration = Number(durationMinutes) || 15;
  const ids = [date + "_" + time.replace(":", "")];
  for (let value = start; value < start + duration; value += 15) {
    const hh = String(Math.floor(value / 60)).padStart(2, "0");
    const mm = String(value % 60).padStart(2, "0");
    ids.push(date + "_" + hh + mm);
  }
  return [...new Set(ids)];
}

function showTab(name) {
  document.querySelectorAll(".tabpane").forEach(x => x.classList.add("hidden"));
  $(name).classList.remove("hidden");
  document.querySelectorAll(".tab").forEach(b =>
    b.classList.toggle("active", b.dataset.tab === name)
  );
  if (name === "admin") loadAdmin();
  if (name === "myRequests") loadMyRequests();
}

document.querySelectorAll(".tab").forEach(b =>
  b.addEventListener("click", () => showTab(b.dataset.tab))
);

$("signup").onclick = async () => {
  try {
    await createUserWithEmailAndPassword(
      auth,
      $("email").value.trim(),
      $("password").value
    );
    message("authMsg", "Cuenta creada. ¡Ya podés ingresar!");
  } catch (e) {
    message("authMsg", friendly(e));
  }
};

$("login").onclick = async () => {
  try {
    await signInWithEmailAndPassword(
      auth,
      $("email").value.trim(),
      $("password").value
    );
    message("authMsg", "");
  } catch (e) {
    message("authMsg", friendly(e));
  }
};

$("logout").onclick = () => signOut(auth);

$("resetPassword").onclick = async () => {
  const email = $("email").value.trim();
  if (!email) {
    message("authMsg", "Ingresá tu correo electrónico para recibir el enlace de recuperación.");
    $("email").focus();
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    message("authMsg", "Si ese correo tiene una cuenta, vas a recibir un enlace para recuperar la contraseña.");
  } catch (e) {
    message("authMsg", e.code === "auth/invalid-email"
      ? "Ingresá un correo electrónico válido."
      : "No se pudo enviar el enlace. Revisá el correo e intentá nuevamente.");
  }
};

function friendly(e) {
  return e.code === "auth/weak-password"
    ? "La contraseña debe tener al menos 6 caracteres."
    : e.code === "auth/email-already-in-use"
    ? "Ese correo ya tiene una cuenta."
    : e.code === "auth/invalid-credential"
    ? "Correo o contraseña incorrectos."
    : e.message || "Ocurrió un error.";
}

onAuthStateChanged(auth, async user => {
  currentUser = user;
  $("auth").classList.toggle("hidden", !!user);
  $("app").classList.toggle("hidden", !user);
  $("logout").classList.toggle("hidden", !user);

  if (user) {
    const adminSnap = await getDoc(doc(db, "admins", user.uid));
    isAdmin = adminSnap.exists();
    $("adminTab").classList.toggle("hidden", !isAdmin);
    await loadServices();
  }
});

// VISTA DEL CLIENTE: consulta únicamente sus propias solicitudes.
// No se muestran nombres de técnicos ni estados internos de asignación.
function customerBookingStatus(booking) {
  if (booking.status === "Cancelada" || booking.requestState === "Cancelada" || booking.operationalStatus === "Cancelado") {
    return "Solicitud cancelada";
  }
  if (booking.operationalStatus === "Finalizado") return "Trabajo finalizado";
  if (booking.operationalStatus === "En curso") return "Trabajo en curso";
  if (booking.requestState === "Pendiente de confirmación") return "Esperando confirmación de fecha y horario";
  if (booking.requestState === "Pendiente de coordinación") return "FG se comunicará para coordinar una fecha";
  if (booking.requestState === "Confirmada") return "Turno confirmado";
  return "Solicitud recibida · FG la está revisando";
}

async function loadMyRequests() {
  const area = $("myRequestsList");
  if (!currentUser) {
    area.textContent = "Iniciá sesión para consultar tus solicitudes.";
    return;
  }
  area.textContent = "Cargando tus solicitudes…";
  try {
    const response = await getMyBookings();
    const bookings = response.data?.bookings || [];

    area.innerHTML = "";
    if (!bookings.length) {
      area.textContent = "Todavía no tenés solicitudes. Cuando envíes un pedido, vas a poder seguirlo desde acá.";
      return;
    }

    bookings.forEach(booking => {
      const card = document.createElement("article");
      card.className = "booking";

      const title = document.createElement("strong");
      title.textContent = booking.serviceName || "Servicio técnico";

      const price = document.createElement("p");
      price.className = "muted";
      price.textContent = "Precio informado: " + money(booking.price);

      const status = document.createElement("p");
      status.className = "status";
      status.textContent = customerBookingStatus(booking);

      const date = document.createElement("p");
      date.className = "muted small";
      if (booking.confirmedDate && booking.confirmedTime) {
        date.textContent = "Fecha confirmada: " + booking.confirmedDate + " · " + booking.confirmedTime + (booking.confirmedEndTime ? " a " + booking.confirmedEndTime : "");
      } else if (booking.requestedDate && booking.requestedTime) {
        date.textContent = "Fecha solicitada: " + booking.requestedDate + " · " + booking.requestedTime + " (a confirmar)";
      } else if (booking.date && booking.startTime && booking.endTime) {
        date.textContent = "Turno reservado: " + booking.date + " · " + booking.startTime + " a " + booking.endTime;
      } else {
        date.textContent = "Fecha y horario: a coordinar con FG";
      }

      const clinic = document.createElement("p");
      clinic.className = "muted small";
      clinic.textContent = "Consultorio: " + (booking.clinicName || "No informado");

      card.append(title, price, status, date, clinic);
      area.append(card);
    });
  } catch (error) {
    area.textContent = "No se pudieron cargar tus solicitudes. Intentá nuevamente en unos instantes.";
  }
}

async function loadServices() {
  const snap = await getDocs(
    query(collection(db, "services"), orderBy("name"))
  );

  servicesCache = snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(s => s.active !== false);

  $("services").innerHTML = "";
  $("serviceSelect").innerHTML =
    '<option value="">Elegí un servicio</option>';

  servicesCache.forEach(s => {
    const card = document.createElement("article");
    card.className = "service";

    if (s.imageUrl) {
      const img = document.createElement("img");
      img.className = "service-image";
      img.src = s.imageUrl;
      img.alt = s.name;
      card.append(img);
    }

    const name = document.createElement("b");
    name.textContent = s.name;

    const description = document.createElement("p");
    description.className = "muted";
    description.textContent =
      s.description || "Servicio técnico odontológico";

    const modality = document.createElement("small");
    modality.className = "muted";
    modality.textContent = s.scheduleType === "Programado" ? "Trabajo programado · fecha a confirmar" : "Trabajo puntual · bloque de 3 horas";

    const price = document.createElement("div");
    price.className = "price";
    price.textContent = money(s.price);

    const button = document.createElement("button");
    button.textContent = "Elegir servicio";
    button.onclick = () => {
      $("serviceSelect").value = s.id;
      $("serviceSelect").dispatchEvent(new Event("change"));
      showTab("booking");
    };

    card.append(name, description, modality, price, button);
    $("services").append(card);

    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = `${s.name} — ${money(s.price)}`;
    $("serviceSelect").append(opt);
  });

  if (!servicesCache.length) {
    $("services").textContent =
      "Todavía no hay servicios publicados.";
  }
}

// AGENDA GLOBAL
const punctualBlocks = [
  { start: "08:00", end: "11:00", label: "08:00 a 11:00" },
  { start: "11:00", end: "14:00", label: "11:00 a 14:00" },
  { start: "14:00", end: "17:00", label: "14:00 a 17:00" }
];
let selectedSlot = null;
let availabilityRequestId = 0;
const buenosAiresDateTime = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    date: values.year + "-" + values.month + "-" + values.day,
    time: values.hour + ":" + values.minute
  };
};
const todayLocal = () => buenosAiresDateTime().date;
$("bookingDate").min = todayLocal();
$("requestedDate").min = todayLocal();

$("serviceSelect").addEventListener("change", () => {
  const service = servicesCache.find(s => s.id === $("serviceSelect").value);
  const programmed = service?.scheduleType === "Programado";
  $("punctualSchedule").classList.toggle("hidden", programmed);
  $("programmedSchedule").classList.toggle("hidden", !programmed);
  selectedSlot = null;
  if (!programmed && $("bookingDate").value) loadAvailableSlots();
});

$("bookingDate").addEventListener("change", loadAvailableSlots);

async function loadAvailableSlots() {
  const requestId = ++availabilityRequestId;
  selectedSlot = null;
  const date = $("bookingDate").value;
  const area = $("availableSlots");
  area.innerHTML = "";
  if (!date) {
    area.textContent = "Elegí una fecha para consultar los horarios.";
    return;
  }
  if (date < todayLocal()) {
    area.textContent = "Elegí una fecha desde hoy.";
    return;
  }
  area.textContent = "Consultando disponibilidad…";
  try {
    const result = await httpsCallable(functions, "getPunctualAvailability")({ date });
    if (requestId !== availabilityRequestId || date !== $("bookingDate").value) return;
    area.innerHTML = "";
    result.data.blocks.forEach((publicBlock, index) => {
      const block = punctualBlocks[index];
      const id = date + "_" + block.start.replace(":", "");
      const closed = publicBlock.status === "closed";
      const occupied = publicBlock.status === "occupied";
      const elapsed = publicBlock.status === "elapsed";
      const unavailable = closed || occupied || elapsed;
      const button = document.createElement("button");
      button.type = "button";
      button.className = unavailable ? "secondary slot-button unavailable" : "slot-button";
      button.textContent = elapsed ? block.label + " · Horario vencido" : closed ? block.label + " · No disponible" : occupied ? block.label + " · Ocupado" : block.label;
      button.disabled = unavailable;
      button.onclick = () => {
        selectedSlot = { id, date, ...block };
        area.querySelectorAll("button").forEach(b => b.classList.remove("selected"));
        button.classList.add("selected");
      };
      area.append(button);
    });
  } catch (e) {
    if (requestId !== availabilityRequestId || date !== $("bookingDate").value) return;
    area.textContent = "No se pudo consultar la agenda. Podés enviar una solicitud para coordinación.";
  }
}

// ENVÍO DE SOLICITUDES
let bookingSubmitting = false;
$("bookBtn").onclick = async () => {
  if (bookingSubmitting) return;
  const service = servicesCache.find(s => s.id === $("serviceSelect").value);
  const clientName = $("clientName").value.trim();
  const clinicName = $("clinicName").value.trim();
  const phone = $("phone").value.trim();
  const province = $("province").value;
  const location = $("location").value.trim();
  const address = $("address").value.trim();
  const mapsLink = $("mapsLink").value.trim();
  const details = $("details").value.trim();

  if (!service || !clientName || !clinicName || !phone || !province || !location || !address) {
    message("bookingMsg", "Completá todos los datos obligatorios.");
    return;
  }

  const programmed = service.scheduleType === "Programado";
  if (programmed && (!$("requestedDate").value || !$("requestedTime").value)) {
    message("bookingMsg", "Indicá la fecha y hora que preferís para el trabajo programado.");
    return;
  }
  if (programmed) {
    const requestedDate = $("requestedDate").value;
    const requestedTime = $("requestedTime").value;
    if (requestedDate < todayLocal()) {
      message("bookingMsg", "La fecha solicitada no puede ser anterior a hoy.");
      return;
    }
    const requestedMinutes = Number(requestedTime.slice(0, 2)) * 60 + Number(requestedTime.slice(3));
    if (requestedTime < "08:00" || requestedTime > "17:45" || requestedMinutes % 15 !== 0) {
      message("bookingMsg", "Los trabajos programados se solicitan entre las 08:00 y las 17:45, en intervalos de 15 minutos.");
      return;
    }
    if (requestedDate === todayLocal()) {
      const currentTime = buenosAiresDateTime().time;
      if (requestedTime <= currentTime) {
        message("bookingMsg", "Elegí un horario posterior a la hora actual.");
        return;
      }
    }
  }
  // Si no se eligió un bloque libre, permitir enviar una solicitud de coordinación
  // incluso cuando el cliente ya había consultado una fecha sin disponibilidad.

  bookingSubmitting = true;
  $("bookBtn").disabled = true;
  $("bookBtn").textContent = "Enviando solicitud…";

  try {
    if (programmed) {
      await createBookingRequest({
        serviceId: service.id,
        clientName, clinicName, phone, province, location, address, mapsLink, details,
        requestedDate: $("requestedDate").value,
        requestedTime: $("requestedTime").value
      });
      message("bookingMsg", "Solicitud enviada. FG revisará la fecha y el horario y se comunicará para confirmarlos.");
    } else if (selectedSlot) {
      await reservePunctualSlot({
        date: selectedSlot.date,
        start: selectedSlot.start,
        end: selectedSlot.end,
        serviceId: service.id,
        clientName,
        clinicName,
        phone,
        province,
        location,
        address,
        mapsLink,
        details
      });
      message("bookingMsg", "¡Turno reservado! El bloque quedó ocupado en la agenda global. FG te contactará para coordinar el técnico.");
    } else {
      await createBookingRequest({
        serviceId: service.id,
        clientName, clinicName, phone, province, location, address, mapsLink, details
      });
      message("bookingMsg", "Solicitud recibida. FG coordinará una fecha y te asignará un técnico a la brevedad.");
    }

    $("details").value = "";
    $("mapsLink").value = "";
    $("bookingDate").value = "";
    $("requestedDate").value = "";
    $("requestedTime").value = "";
    selectedSlot = null;
    $("availableSlots").textContent = "Elegí una fecha para consultar los horarios.";
  } catch (e) {
    message("bookingMsg", "No se pudo completar la solicitud: " + e.message);
    if (selectedSlot) await loadAvailableSlots();
  } finally {
    bookingSubmitting = false;
    $("bookBtn").disabled = false;
    $("bookBtn").textContent = "Enviar solicitud de turno";
  }
};

$("newScheduleType").addEventListener("change", () => {
  $("programDurationField").classList.toggle("hidden", $("newScheduleType").value !== "Programado");
});

// AGREGAR SERVICIOS
$("addService").onclick = async () => {
  if (!isAdmin) return;

  const name = $("newName").value.trim();
  const price = Number($("newPrice").value);
  const scheduleType = $("newScheduleType").value || "Puntual";
  const durationMinutes = Number($("newDuration").value);
  const imageFile = $("newImage").files[0];

  if (!name || !Number.isFinite(price) || price < 0) {
    alert("Ingresá nombre y precio válido.");
    return;
  }
  if (scheduleType === "Programado"
    && (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 600 || durationMinutes % 15 !== 0)) {
    alert("Configurá una duración entre 15 minutos y 10 horas, en múltiplos de 15 minutos.");
    return;
  }

  try {
    let imageUrl = "";

    if (imageFile) {
      if (!imageFile.type.startsWith("image/")) {
        alert("Seleccioná un archivo de imagen válido.");
        return;
      }

      const formData = new FormData();
      formData.append("file", imageFile);
      formData.append("upload_preset", "fg-servicios");

      const response = await fetch(
        "https://api.cloudinary.com/v1_1/kae2grow/image/upload",
        { method: "POST", body: formData }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error?.message || "No se pudo subir la imagen."
        );
      }

      imageUrl = result.secure_url;
    }

    await addDoc(collection(db, "services"), {
      name,
      description: $("newDesc").value.trim(),
      price,
      imageUrl,
      active: true,
      scheduleType,
      ...(scheduleType === "Programado" ? { durationMinutes } : {}),
      createdAt: serverTimestamp()
    });

    $("newName").value = "";
    $("newDesc").value = "";
    $("newPrice").value = "";
    $("newScheduleType").value = "Puntual";
    $("newDuration").value = "";
    $("programDurationField").classList.add("hidden");
    $("newImage").value = "";

    await loadServices();
    await loadAdmin();

    alert("Servicio agregado correctamente.");

  } catch (e) {
    alert("Error al agregar el servicio: " + e.message);
  }
};


$("addException").onclick = async () => {
  if (!isAdmin) return;
  const date = $("exceptionDate").value;
  const block = $("exceptionBlock").value;
  const reason = $("exceptionReason").value.trim();
  if (!date || date < todayLocal()) {
    message("exceptionMsg", "Elegí una fecha válida desde hoy.");
    return;
  }
  if (!reason) {
    message("exceptionMsg", "Indicá el motivo del bloqueo.");
    return;
  }
  const ranges = block === "ALL"
    ? [["0800", "08:00", "11:00"], ["1100", "11:00", "14:00"], ["1400", "14:00", "17:00"]]
    : [["0800", "08:00", "11:00"], ["1100", "11:00", "14:00"], ["1400", "14:00", "17:00"]].filter(x => x[0] === block);
  const ids = ranges.map(x => date + "_" + x[0]);
  try {
    // Firestore Web Transaction.get solo admite referencias a documentos, no consultas.
    // Se obtiene la lista candidata antes de la transacción y luego se vuelven a leer
    // los documentos individualmente dentro de ella para conservar el control de concurrencia.
    const programmedBookingsQuery = query(
      collection(db, "bookings"),
      where("confirmedDate", "==", date)
    );
    const programmedBookingsCandidateSnap = await getDocs(programmedBookingsQuery);
    const candidateBookingRefs = programmedBookingsCandidateSnap.docs.map(item => item.ref);
    const lockRefs = ranges.flatMap(range => {
      const startMinute = Number(range[1].slice(0, 2)) * 60 + Number(range[1].slice(3));
      const endMinute = Number(range[2].slice(0, 2)) * 60 + Number(range[2].slice(3));
      const refs = [];
      for (let minute = startMinute; minute < endMinute; minute += 15) {
        const hh = String(Math.floor(minute / 60)).padStart(2, "0");
        const mm = String(minute % 60).padStart(2, "0");
        refs.push(doc(db, "programmedLocks", date + "_" + hh + mm));
      }
      return refs;
    });

    await runTransaction(db, async transaction => {
      const exceptionRef = doc(db, "scheduleExceptions", date + "_" + block);
      const existingException = await transaction.get(exceptionRef);
      if (existingException.exists()) throw new Error("Ese bloqueo ya existe.");
      const coveringExceptionRefs = block === "ALL"
        ? ids.map(id => doc(db, "scheduleExceptions", id))
        : [doc(db, "scheduleExceptions", date + "_ALL")];
      const coveringExceptionSnaps = await Promise.all(
        coveringExceptionRefs.map(ref => transaction.get(ref))
      );
      if (coveringExceptionSnaps.some(snap => snap.exists())) {
        throw new Error("Ya existe otro bloqueo que cubre ese horario.");
      }
      const slotRefs = ids.map(id => doc(db, "slots", id));
      const availabilityRefs = ids.map(id => doc(db, "availability", id));
      const slotSnaps = [];
      const availabilitySnaps = [];
      const programmedLockSnaps = [];
      const programmedBookingSnaps = [];
      for (const ref of slotRefs) slotSnaps.push(await transaction.get(ref));
      for (const ref of availabilityRefs) availabilitySnaps.push(await transaction.get(ref));
      for (const ref of lockRefs) programmedLockSnaps.push(await transaction.get(ref));
      for (const ref of candidateBookingRefs) programmedBookingSnaps.push(await transaction.get(ref));

      const overlapsProgrammed = programmedLockSnaps.some(lockSnap => lockSnap.exists());
      const legacyBookings = programmedBookingSnaps
        .filter(bookingSnap => bookingSnap.exists())
        .map(bookingSnap => ({ id: bookingSnap.id, ...bookingSnap.data() }))
        .filter(booking => booking.status !== "Cancelada"
          && booking.scheduleType === "Programado" && booking.confirmedTime);
      const legacyServiceIds = [...new Set(legacyBookings
        .filter(booking => !Number(booking.durationMinutes) && booking.serviceId)
        .map(booking => booking.serviceId))];
      const legacyServiceSnaps = [];
      for (const serviceId of legacyServiceIds) {
        legacyServiceSnaps.push(await transaction.get(doc(db, "services", serviceId)));
      }
      const legacyServiceDurations = new Map(legacyServiceIds.map((serviceId, index) => [
        serviceId,
        Number(legacyServiceSnaps[index].data()?.durationMinutes) || 15
      ]));
      const overlapsLegacyProgrammed = legacyBookings.some(booking => {
        const [hour, minute] = booking.confirmedTime.split(":").map(Number);
        const startMinute = hour * 60 + minute;
        const duration = Number(booking.durationMinutes)
          || legacyServiceDurations.get(booking.serviceId) || 15;
        const endMinute = startMinute + duration;
        return ranges.some(range => startMinute < Number(range[2].slice(0, 2)) * 60
          + Number(range[2].slice(3)) && endMinute > Number(range[1].slice(0, 2)) * 60
          + Number(range[1].slice(3)));
      });

      if (slotSnaps.some(s => s.exists()) || availabilitySnaps.some(s => s.exists())
        || overlapsProgrammed || overlapsLegacyProgrammed) {
        throw new Error("Hay una reserva o un trabajo programado que se superpone con ese horario. Reprogramalo o cancelalo antes de bloquearlo.");
      }
      const range = ranges[0];
      transaction.create(exceptionRef, {
        date, block,
        start: block === "ALL" ? "08:00" : range[1],
        end: block === "ALL" ? "17:00" : range[2],
        reason,
        active: true,
        createdBy: currentUser.uid,
        createdAt: serverTimestamp()
      });
    });
    $("exceptionReason").value = "";
    message("exceptionMsg", "Bloqueo guardado. No se aceptarán reservas en ese horario.");
    await loadAdmin();
  } catch (e) {
    message("exceptionMsg", "No se pudo crear el bloqueo: " + e.message);
  }
};

// EQUIPO TÉCNICO (SOLO ADMINISTRACIÓN)
$("addTechnician").onclick = async () => {
  if (!isAdmin) return;
  const name = $("newTechnicianName").value.trim();
  if (!name) { message("technicianMsg", "Ingresá el nombre del técnico."); return; }
  try {
    await addDoc(collection(db, "technicians"), { name, active: true, createdAt: serverTimestamp() });
    $("newTechnicianName").value = "";
    message("technicianMsg", "Técnico agregado.");
    await loadTechnicians();
    await loadAdmin();
  } catch (e) { message("technicianMsg", "No se pudo agregar. Revisá las reglas de Firebase: " + e.message); }
};

async function loadTechnicians() {
  if (!isAdmin) return;
  const area = $("adminTechnicians");
  area.textContent = "Cargando técnicos…";
  try {
    const snap = await getDocs(collection(db, "technicians"));
    techniciansCache = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "es"));
    area.innerHTML = "";
    if (!techniciansCache.length) { area.textContent = "Todavía no hay técnicos cargados."; return; }
    techniciansCache.forEach(t => {
      const row = document.createElement("div");
      row.className = "booking";
      const label = document.createElement("b");
      label.textContent = t.name + (t.active === false ? " · Inactivo" : " · Activo");
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "secondary";
      toggle.textContent = t.active === false ? "Reactivar" : "Desactivar";
      toggle.onclick = async () => {
        try {
          await updateDoc(doc(db, "technicians", t.id), { active: t.active === false });
          await loadTechnicians();
          await loadAdmin();
        } catch (e) { message("technicianMsg", "No se pudo actualizar: " + e.message); }
      };
      row.append(label, toggle);
      area.append(row);
    });
  } catch (e) {
    area.textContent = "No se pudo leer el equipo técnico. Falta habilitar reglas exclusivas para administradores.";
  }
}

// PANEL DE ADMINISTRACIÓN
async function loadAdmin() {
  if (!isAdmin) return;
  await loadTechnicians();

  const snap = await getDocs(
    query(collection(db, "bookings"), orderBy("createdAt", "desc"))
  );

  const agendaArea = $("adminAgenda");
  agendaArea.innerHTML = "";
  try {
    const [slotsSnap, programmedLocksSnap, exceptionsSnap] = await Promise.all([
      getDocs(collection(db, "slots")),
      getDocs(collection(db, "programmedLocks")),
      getDocs(collection(db, "scheduleExceptions"))
    ]);
    const slotsById = new Map(slotsSnap.docs.map(slotDoc => [slotDoc.id, slotDoc.data()]));
    const programmedLockIdsSet = new Set(programmedLocksSnap.docs.map(lockDoc => lockDoc.id));
    const bookingsById = new Map(snap.docs.map(bookingDoc => [bookingDoc.id, bookingDoc.data()]));
    const today = new Date(todayLocal() + "T12:00:00Z");
    const exceptionsById = new Map(exceptionsSnap.docs.map(x => [x.id, x.data()]));
    const exceptionsArea = $("adminExceptions");
    exceptionsArea.innerHTML = "";
    exceptionsSnap.docs
      .sort((x, y) => (x.data().date || "").localeCompare(y.data().date || ""))
      .forEach(exceptionDoc => {
        const ex = exceptionDoc.data();
        const row = document.createElement("div");
        row.className = "agenda-slot occupied";
        const label = document.createElement("span");
        label.textContent = (ex.date || "") + " · " + (ex.block === "ALL" ? "Día completo" : ex.start + "–" + ex.end) + " · " + (ex.reason || "Sin motivo");
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "secondary";
        remove.textContent = "Quitar bloqueo";
        remove.onclick = async () => {
          remove.disabled = true;
          try {
            await deleteDoc(doc(db, "scheduleExceptions", exceptionDoc.id));
            await loadAdmin();
          } catch (e) {
            message("exceptionMsg", "No se pudo quitar el bloqueo: " + e.message);
            remove.disabled = false;
          }
        };
        row.append(label, remove);
        exceptionsArea.append(row);
      });
    for (let offset = 0; offset < 7; offset++) {
      const day = new Date(today);
      day.setUTCDate(today.getUTCDate() + offset);
      const dateKey = day.toISOString().slice(0, 10);
      const dayBox = document.createElement("div");
      dayBox.className = "agenda-day";
      const heading = document.createElement("strong");
      heading.textContent = new Intl.DateTimeFormat("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
        weekday: "long", day: "2-digit", month: "2-digit"
      }).format(day);
      dayBox.append(heading);
      const programmedForDay = snap.docs
        .map(bookingDoc => ({ id: bookingDoc.id, ...bookingDoc.data() }))
        .filter(booking =>
          booking.scheduleType === "Programado" &&
          booking.status !== "Cancelada" &&
          booking.confirmedDate === dateKey &&
          booking.confirmedTime
        )
        .sort((a, b) => a.confirmedTime.localeCompare(b.confirmedTime));
      [["0800","08:00","11:00"],["1100","11:00","14:00"],["1400","14:00","17:00"]].forEach(([key,start,end]) => {
        const slotId = dateKey + "_" + key;
        const slot = slotsById.get(slotId);
        const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
        const endMinute = Number(end.slice(0, 2)) * 60 + Number(end.slice(3));
        const lockOccupied = Array.from({ length: (endMinute - startMinute) / 15 }, (_, index) => {
          const minute = startMinute + index * 15;
          const hh = String(Math.floor(minute / 60)).padStart(2, "0");
          const mm = String(minute % 60).padStart(2, "0");
          return programmedLockIdsSet.has(dateKey + "_" + hh + mm);
        }).some(Boolean);
        const legacyProgrammed = programmedForDay.find(booking => {
          const [hour, minute] = booking.confirmedTime.split(":").map(Number);
          const bookingStart = hour * 60 + minute;
          const service = servicesCache.find(item => item.id === booking.serviceId);
          const duration = Number(booking.durationMinutes) || Number(service?.durationMinutes) || 15;
          return bookingStart < endMinute && bookingStart + duration > startMinute;
        });
        const programmedOccupied = lockOccupied || !!legacyProgrammed;
        const closed = exceptionsById.has(dateKey + "_ALL") || exceptionsById.has(slotId);
        const line = document.createElement("div");
        line.className = "agenda-slot " + (slot || closed || programmedOccupied ? "occupied" : "free");
        const time = document.createElement("b");
        time.textContent = start + "–" + end;
        const state = document.createElement("span");
        if (slot) {
          const booking = bookingsById.get(slot.bookingId);
          state.textContent = booking ? "Reservado · " + (booking.clientName || booking.clinicName || "Cliente") : "Ocupado";
          if (booking && booking.assignedTechnicianName) state.textContent += " · " + booking.assignedTechnicianName;
        } else if (closed) {
          state.textContent = "Bloqueado por FG";
        } else if (programmedOccupied) {
          state.textContent = "Trabajo programado · " + (legacyProgrammed?.clinicName || legacyProgrammed?.clientName || "Ocupado");
        } else {
          state.textContent = "Disponible";
        }
        line.append(time, state);
        dayBox.append(line);
      });

      if (programmedForDay.length) {
        const programmedHeading = document.createElement("strong");
        programmedHeading.textContent = "Trabajos programados confirmados";
        programmedHeading.className = "muted";
        dayBox.append(programmedHeading);
        programmedForDay.forEach(booking => {
          const programmedLine = document.createElement("div");
          programmedLine.className = "agenda-slot occupied";
          const programmedTime = document.createElement("b");
          programmedTime.textContent = booking.confirmedTime + "–" + (booking.confirmedEndTime || "fin pendiente") + " · " + (booking.durationMinutes || "sin duración") + " min";
          const programmedInfo = document.createElement("span");
          programmedInfo.textContent =
            (booking.clinicName || booking.clientName || "Consultorio") +
            (booking.assignedTechnicianName ? " · " + booking.assignedTechnicianName : " · Sin técnico asignado");
          programmedLine.append(programmedTime, programmedInfo);
          dayBox.append(programmedLine);
        });
      }

      agendaArea.append(dayBox);
    }
  } catch (e) {
    agendaArea.textContent = "No se pudo cargar la agenda. Revisá los permisos de lectura de la colección slots.";
  }

  $("adminBookings").innerHTML = "";

  snap.docs.forEach(d => {
    const b = d.data();
    const el = document.createElement("div");
    el.className = "booking";

    const title = document.createElement("strong");
    title.textContent = `${b.serviceName} — ${money(b.price)}`;

    const info = document.createElement("p");
    info.textContent =
      `Cliente: ${b.clientName || "Sin nombre"} · ` +
      `Consultorio: ${b.clinicName || "Sin nombre"} · ` +
      `Teléfono: ${b.phone || ""} · ` +
      `Zona: ${b.province || ""} · ` +
      `Localidad: ${b.location || ""} · ` +
      `Dirección: ${b.address || ""} · ` +
      `Email: ${b.email || ""}`;

    const status = document.createElement("span");
    status.className = "status";
    status.textContent = `Solicitud: ${b.requestState || b.status}`;

    const workflow = document.createElement("div");
    workflow.className = "assignment";
    const workflowLabel = document.createElement("label");
    workflowLabel.textContent = "Estado del trabajo";
    const workflowSelect = document.createElement("select");
    [
      ["Pendiente", "Pendiente"],
      ["Confirmado", "Confirmado"],
      ["Asignado", "Asignado"],
      ["En curso", "En curso"],
      ["Finalizado", "Finalizado"],
      ["Cancelado", "Cancelado"]
    ].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      workflowSelect.append(option);
    });
    workflowSelect.value = b.operationalStatus || (b.status === "Cancelada" ? "Cancelado" : (b.assignedTechnicianId ? "Asignado" : "Pendiente"));
    workflowSelect.disabled = b.status === "Cancelada";
    workflowSelect.onchange = async () => {
      workflowSelect.disabled = true;
      try {
        if (workflowSelect.value === "Cancelado") {
          await runTransaction(db, async transaction => {
            const bookingRef = doc(db, "bookings", d.id);
            const bookingSnap = await transaction.get(bookingRef);
            if (!bookingSnap.exists()) throw new Error("La solicitud ya no existe.");
            const latest = bookingSnap.data();
            let slotRef = null;
            let slotSnap = null;
            let availabilityRef = null;
            let availabilitySnap = null;
            const programmedLockRefs = latest.scheduleType === "Programado" && latest.confirmedDate && latest.confirmedTime
              ? programmedLockIds(latest.confirmedDate, latest.confirmedTime, latest.durationMinutes).map(id => doc(db, "programmedLocks", id))
              : [];
            const programmedLockSnaps = [];
            for (const lockRef of programmedLockRefs) programmedLockSnaps.push(await transaction.get(lockRef));
            if (latest.slotId) {
              slotRef = doc(db, "slots", latest.slotId);
              availabilityRef = doc(db, "availability", latest.slotId);
              slotSnap = await transaction.get(slotRef);
              availabilitySnap = await transaction.get(availabilityRef);
            }
            transaction.update(bookingRef, {
              status: "Cancelada",
              operationalStatus: "Cancelado",
              requestState: "Cancelada"
            });
            programmedLockSnaps.forEach((lockSnap, index) => {
              if (lockSnap.exists() && lockSnap.data().bookingId === d.id) {
                transaction.delete(programmedLockRefs[index]);
              }
            });
            if (slotSnap?.exists() && slotSnap.data().bookingId === d.id) {
              transaction.delete(slotRef);
              if (availabilitySnap?.exists()) transaction.delete(availabilityRef);
            }
            // Si no se verifica la propiedad del slot o del lock, no se libera:

            // así se evita liberar accidentalmente un bloque que podría ser ajeno.
          });
        } else {
          await updateDoc(doc(db, "bookings", d.id), { operationalStatus: workflowSelect.value });
        }
        message("technicianMsg", "Estado actualizado.");
        await loadAdmin();
      } catch (e) {
        message("technicianMsg", "No se pudo actualizar el estado: " + e.message);
        workflowSelect.value = b.operationalStatus || (b.status === "Cancelada" ? "Cancelado" : "Pendiente");
        workflowSelect.disabled = b.status === "Cancelada";
      }
    };
    workflowLabel.append(workflowSelect);
    workflow.append(workflowLabel);

    const assignment = document.createElement("div");
    assignment.className = "assignment";
    const assignedLabel = document.createElement("label");
    assignedLabel.textContent = "Técnico asignado";
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Asignar técnico a " + (b.clientName || "solicitud"));
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = "Sin asignar";
    select.append(empty);
    techniciansCache.filter(t => t.active !== false || t.id === b.assignedTechnicianId).forEach(t => {
      const option = document.createElement("option");
      option.value = t.id;
      option.textContent = t.name + (t.active === false ? " (inactivo)" : "");
      select.append(option);
    });
    select.value = b.assignedTechnicianId || "";
    select.disabled = b.status === "Cancelada";
    select.onchange = async () => {
      const tech = techniciansCache.find(t => t.id === select.value);
      select.disabled = true;
      try {
        await runTransaction(db, async transaction => {
          const bookingRef = doc(db, "bookings", d.id);
          const bookingSnap = await transaction.get(bookingRef);
          if (!bookingSnap.exists()) throw new Error("La solicitud ya no existe.");
          const latest = bookingSnap.data();
          if (latest.status === "Cancelada") {
            throw new Error("No se puede asignar un técnico a una solicitud cancelada.");
          }
          if (tech && !tech.active) {
            throw new Error("El técnico seleccionado está inactivo.");
          }
          const assignmentChanges = {
            assignedTechnicianId: tech ? tech.id : "",
            assignedTechnicianName: tech ? tech.name : ""
          };
          if (tech && !latest.operationalStatus) assignmentChanges.operationalStatus = "Asignado";
          transaction.update(bookingRef, assignmentChanges);
        });
        message("technicianMsg", tech ? "Trabajo asignado a " + tech.name + "." : "Asignación quitada.");
        await loadAdmin();
      } catch (e) {
        message("technicianMsg", "No se pudo guardar la asignación: " + e.message);
        select.value = b.assignedTechnicianId || "";
        select.disabled = b.status === "Cancelada";
      }
    };
    assignedLabel.append(select);
    assignment.append(assignedLabel);
    el.append(title, info, status, workflow, assignment);

    const schedule = document.createElement("p");
    schedule.className = "muted small";
    if (b.scheduleType === "Programado") {
      schedule.textContent = "Trabajo programado · Fecha solicitada: " + (b.requestedDate || "Sin indicar") + " · Hora solicitada: " + (b.requestedTime || "Sin indicar")
        + (b.confirmedDate && b.confirmedTime ? " · CONFIRMADO: " + b.confirmedDate + " de " + b.confirmedTime + " a " + (b.confirmedEndTime || "fin pendiente") + " (" + (b.durationMinutes || "duración pendiente") + " min)" : "");
    } else if (b.date) {
      schedule.textContent = "Trabajo puntual · " + b.date + " · " + (b.startTime || "") + " a " + (b.endTime || "");
    } else {
      schedule.textContent = "Trabajo puntual · Pendiente de coordinación de fecha";
    }
    el.append(schedule);

    if (b.slotId && b.status !== "Cancelada" && b.operationalStatus !== "Finalizado") {
      const reschedule = document.createElement("div");
      reschedule.className = "assignment";
      const dateLabel = document.createElement("label");
      dateLabel.textContent = "Nueva fecha";
      const dateInput = document.createElement("input");
      dateInput.type = "date";
      dateInput.min = todayLocal();
      dateInput.value = b.date || todayLocal();
      dateLabel.append(dateInput);
      const blockLabel = document.createElement("label");
      blockLabel.textContent = "Nuevo bloque";
      const blockSelect = document.createElement("select");
      punctualBlocks.forEach(block => {
        const option = document.createElement("option");
        option.value = block.start;
        option.textContent = block.label;
        blockSelect.append(option);
      });
      blockLabel.append(blockSelect);
      const moveButton = document.createElement("button");
      moveButton.type = "button";
      moveButton.className = "secondary";
      moveButton.textContent = "Reprogramar reserva";
      const moveMessage = document.createElement("p");
      moveMessage.className = "msg";
      moveButton.onclick = async () => {
        const newDate = dateInput.value;
        const newStart = blockSelect.value;
        const targetBlock = punctualBlocks.find(x => x.start === newStart);
        if (newDate === todayLocal() && targetBlock) {
          const currentTime = buenosAiresDateTime().time;
          if (targetBlock.start <= currentTime) {
            moveMessage.textContent = "No se puede reprogramar para un bloque que ya comenzó o pasó hoy.";
            return;
          }
        }
        if (!newDate || newDate < todayLocal() || !targetBlock) {
          moveMessage.textContent = "Elegí una fecha válida y uno de los bloques disponibles.";
          return;
        }
        const newSlotId = newDate + "_" + newStart.replace(":", "");
        if (newSlotId === b.slotId) {
          moveMessage.textContent = "La reserva ya está en ese bloque.";
          return;
        }
        moveButton.disabled = true;
        moveMessage.textContent = "Verificando disponibilidad…";
        try {
          await runTransaction(db, async transaction => {
            const bookingRef = doc(db, "bookings", d.id);
            const bookingSnap = await transaction.get(bookingRef);
            if (!bookingSnap.exists()) throw new Error("La reserva ya no existe.");
            const latest = bookingSnap.data();
            if (latest.status === "Cancelada" || latest.slotId !== b.slotId) {
              throw new Error("La reserva cambió o fue cancelada. Actualizá la agenda.");
            }
            const oldSlotRef = doc(db, "slots", latest.slotId);
            const oldAvailabilityRef = doc(db, "availability", latest.slotId);
            const newSlotRef = doc(db, "slots", newSlotId);
            const newAvailabilityRef = doc(db, "availability", newSlotId);
            const dayExceptionRef = doc(db, "scheduleExceptions", newDate + "_ALL");
            const blockExceptionRef = doc(db, "scheduleExceptions", newSlotId);
            const programmedLockRefs = programmedLockIds(newDate, newStart, 180)
              .map(id => doc(db, "programmedLocks", id));
            const [oldSlotSnap, oldAvailabilitySnap, newSlotSnap, newAvailabilitySnap, dayExceptionSnap, blockExceptionSnap] = await Promise.all([
              transaction.get(oldSlotRef),
              transaction.get(oldAvailabilityRef),
              transaction.get(newSlotRef),
              transaction.get(newAvailabilityRef),
              transaction.get(dayExceptionRef),
              transaction.get(blockExceptionRef)
            ]);
            const programmedLockSnaps = [];
            for (const lockRef of programmedLockRefs) programmedLockSnaps.push(await transaction.get(lockRef));
            if (!oldSlotSnap.exists() || oldSlotSnap.data().bookingId !== d.id) {
              throw new Error("No se pudo verificar el bloque original. No se modificó la reserva.");
            }
            if (newSlotSnap.exists() || newAvailabilitySnap.exists()) {
              throw new Error("El nuevo bloque ya está ocupado. Elegí otro.");
            }
            if (dayExceptionSnap.exists() || blockExceptionSnap.exists()) {
              throw new Error("El nuevo bloque está cerrado por FG.");
            }
            if (programmedLockSnaps.some(lockSnap => lockSnap.exists())) {
              throw new Error("El nuevo bloque se superpone con un trabajo programado. Elegí otro horario.");
            }
            transaction.create(newSlotRef, {
              bookingUser: latest.userId,
              bookingId: d.id,
              date: newDate,
              start: targetBlock.start,
              end: targetBlock.end
            });
            transaction.create(newAvailabilityRef, {
              date: newDate,
              start: targetBlock.start,
              end: targetBlock.end,
              occupied: true
            });
            transaction.delete(oldSlotRef);
            if (oldAvailabilitySnap.exists()) transaction.delete(oldAvailabilityRef);
            transaction.update(bookingRef, {
              date: newDate,
              startTime: targetBlock.start,
              endTime: targetBlock.end,
              slotId: newSlotId
            });
          });
          moveMessage.textContent = "Reserva reprogramada correctamente.";
          await loadAdmin();
        } catch (e) {
          moveMessage.textContent = "No se pudo reprogramar: " + e.message;
          moveButton.disabled = false;
        }
      };
      reschedule.append(dateLabel, blockLabel, moveButton, moveMessage);
      el.append(reschedule);
    }

    if (b.scheduleType === "Programado" && b.status !== "Cancelada") {
      const coordination = document.createElement("div");
      coordination.className = "assignment";
      const dateLabel = document.createElement("label");
      dateLabel.textContent = "Fecha acordada";
      const dateInput = document.createElement("input");
      dateInput.type = "date";
      dateInput.min = todayLocal();
      dateInput.value = b.confirmedDate || b.requestedDate || "";
      dateLabel.append(dateInput);
      const timeLabel = document.createElement("label");
      timeLabel.textContent = "Hora acordada";
      const timeInput = document.createElement("input");
      timeInput.type = "time";
      timeInput.min = "08:00";
      timeInput.max = "17:45";
      timeInput.step = "900";
      timeInput.value = b.confirmedTime || b.requestedTime || "";
      timeLabel.append(timeInput);
      const confirmButton = document.createElement("button");
      confirmButton.type = "button";
      confirmButton.textContent = b.requestState === "Confirmada" ? "Actualizar coordinación" : "Confirmar fecha y hora";
      confirmButton.onclick = async () => {
        const confirmedDate = dateInput.value;
        const confirmedTime = timeInput.value;
        if (!confirmedDate || !confirmedTime) {
          message("technicianMsg", "Indicá la fecha y hora acordadas.");
          return;
        }
        if (confirmedDate < todayLocal()) {
          message("technicianMsg", "La fecha acordada no puede estar en el pasado.");
          return;
        }
        if (confirmedTime < "08:00" || confirmedTime > "17:45" || Number(confirmedTime.slice(3)) % 15 !== 0) {
          message("technicianMsg", "La hora acordada debe estar entre las 08:00 y las 17:45, en intervalos de 15 minutos.");
          return;
        }
        if (confirmedDate === todayLocal() && confirmedTime <= buenosAiresDateTime().time) {
          message("technicianMsg", "Para hoy, elegí un horario posterior a la hora actual de Buenos Aires.");
          return;
        }
        confirmButton.disabled = true;
        try {
          await confirmProgrammedBooking({
            bookingId: d.id,
            confirmedDate,
            confirmedTime
          });
          message("technicianMsg", "Fecha, hora y duración confirmadas. El intervalo completo quedó bloqueado en la agenda global.");
          await loadAdmin();
        } catch (e) {
          message("technicianMsg", "No se pudo confirmar la coordinación: " + e.message);
          confirmButton.disabled = false;
        }
      };
      coordination.append(dateLabel, timeLabel, confirmButton);
      el.append(coordination);
    }

    if (b.mapsLink) {
      const maps = document.createElement("a");
      maps.href = b.mapsLink;
      maps.target = "_blank";
      maps.rel = "noopener noreferrer";
      maps.textContent = "Abrir ubicación en Google Maps";
      el.append(maps);
    }

    if (b.details) {
      const det = document.createElement("p");
      det.textContent = b.details;
      el.append(det);
    }

    if (b.status !== "Cancelada") {
      const cancel = document.createElement("button");
      cancel.className = "secondary";
      cancel.textContent = "Cancelar solicitud";

      cancel.onclick = async () => {
        cancel.disabled = true;
        cancel.textContent = "Cancelando…";
        try {
          await runTransaction(db, async transaction => {
            const bookingRef = doc(db, "bookings", d.id);
            const bookingSnap = await transaction.get(bookingRef);
            if (!bookingSnap.exists()) throw new Error("La solicitud ya no existe.");
            const latest = bookingSnap.data();
            if (latest.status === "Cancelada") return;
            let slotRef = null;
            let slotSnap = null;
            let availabilityRef = null;
            let availabilitySnap = null;
            const programmedLockRefs = latest.scheduleType === "Programado" && latest.confirmedDate && latest.confirmedTime
              ? programmedLockIds(latest.confirmedDate, latest.confirmedTime, latest.durationMinutes).map(id => doc(db, "programmedLocks", id))
              : [];
            const programmedLockSnaps = [];
            for (const lockRef of programmedLockRefs) programmedLockSnaps.push(await transaction.get(lockRef));
            if (latest.slotId) {
              slotRef = doc(db, "slots", latest.slotId);
              availabilityRef = doc(db, "availability", latest.slotId);
              slotSnap = await transaction.get(slotRef);
              availabilitySnap = await transaction.get(availabilityRef);
            }
            transaction.update(bookingRef, {
              status: "Cancelada",
              operationalStatus: "Cancelado",
              requestState: "Cancelada"
            });
            programmedLockSnaps.forEach((lockSnap, index) => {
              if (lockSnap.exists() && lockSnap.data().bookingId === d.id) {
                transaction.delete(programmedLockRefs[index]);
              }
            });
            if (slotSnap?.exists() && slotSnap.data().bookingId === d.id) {
              transaction.delete(slotRef);
              if (availabilitySnap?.exists()) transaction.delete(availabilityRef);
            }
            // Si no se verifica la propiedad del slot, no se elimina availability:
            // así se evita liberar accidentalmente un bloque que podría ser ajeno.
          });
          message("technicianMsg", "Solicitud cancelada y bloque liberado si tenía reserva.");
          await loadAdmin();
        } catch (e) {
          message("technicianMsg", "No se pudo cancelar: " + e.message);
          cancel.disabled = false;
          cancel.textContent = "Cancelar solicitud";
        }
      };

      el.append(cancel);
    }

    $("adminBookings").append(el);
  });

  if (!snap.docs.length) {
    $("adminBookings").textContent = "Todavía no hay solicitudes.";
  }

  $("adminServices").innerHTML = "";

  const ss = await getDocs(collection(db, "services"));

  ss.docs.forEach(d => {
    const s = d.data();
    const row = document.createElement("div");
    row.className = "booking";
    const name = document.createElement("b");
    name.textContent = `${s.name} · ${s.scheduleType === "Programado" ? "Programado" : "Puntual"}`;

    const priceLabel = document.createElement("label");
    priceLabel.textContent = "Precio (ARS)";
    const priceInput = document.createElement("input");
    priceInput.type = "number";
    priceInput.min = "0";
    priceInput.step = "1";
    priceInput.value = String(Number(s.price) || 0);
    const savePrice = document.createElement("button");
    savePrice.type = "button";
    savePrice.textContent = "Guardar precio";
    savePrice.onclick = async () => {
      const price = Number(priceInput.value);
      if (!Number.isInteger(price) || price < 0) {
        message("technicianMsg", "Ingresá un precio válido, sin valores negativos.");
        return;
      }
      savePrice.disabled = true;
      try {
        await updateDoc(doc(db, "services", d.id), { price });
        message("technicianMsg", "Precio actualizado para " + s.name + ".");
        await loadServices();
        await loadAdmin();
      } catch (e) {
        message("technicianMsg", "No se pudo actualizar el precio: " + e.message);
        savePrice.disabled = false;
      }
    };
    priceLabel.append(priceInput);

    if (s.scheduleType === "Programado") {
      const durationLabel = document.createElement("label");
      durationLabel.textContent = "Duración del trabajo (minutos)";
      const durationInput = document.createElement("input");
      durationInput.type = "number";
      durationInput.min = "15";
      durationInput.max = "600";
      durationInput.step = "15";
      durationInput.value = String(s.durationMinutes || "");
      durationInput.placeholder = "Ej. 180";
      const saveDuration = document.createElement("button");
      saveDuration.type = "button";
      saveDuration.textContent = "Guardar duración";
      saveDuration.onclick = async () => {
        const durationMinutes = Number(durationInput.value);
        if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 600 || durationMinutes % 15 !== 0) {
          message("technicianMsg", "La duración debe ser de 15 a 600 minutos, en múltiplos de 15.");
          return;
        }
        saveDuration.disabled = true;
        try {
          await updateDoc(doc(db, "services", d.id), { durationMinutes });
          message("technicianMsg", "Duración guardada para " + s.name + ".");
          await loadAdmin();
        } catch (e) {
          message("technicianMsg", "No se pudo guardar la duración: " + e.message);
          saveDuration.disabled = false;
        }
      };
      durationLabel.append(durationInput);
      row.append(name, priceLabel, savePrice, durationLabel, saveDuration);
    } else {
      row.append(name, priceLabel, savePrice);
    }

    const del = document.createElement("button");
    del.className = "secondary";
    del.textContent = s.active === false ? "Reactivar" : "Ocultar";
    del.onclick = async () => {
      await updateDoc(doc(db, "services", d.id), { active: s.active === false });
      await loadServices();
      await loadAdmin();
    };
    row.append(del);
    $("adminServices").append(row);
  });
}

if ("serviceWorker" in navigator && !useEmulators) {
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("./sw.js").catch(() => {})
  );
}