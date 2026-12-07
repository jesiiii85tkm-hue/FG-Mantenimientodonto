const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

initializeApp();
const db = getFirestore();

const BLOCKS = {
  "08:00": "11:00",
  "11:00": "14:00",
  "14:00": "17:00"
};

function todayInBuenosAires() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function requiredText(value, field, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new HttpsError("invalid-argument", "Dato inválido: " + field);
  }
  return value.trim();
}

exports.reservePunctualSlot = onCall(async request => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Iniciá sesión para reservar.");
  }

  const input = request.data || {};
  const date = requiredText(input.date, "fecha", 10);
  const start = requiredText(input.start, "horario", 5);
  const end = BLOCKS[start];

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayInBuenosAires()) {
    throw new HttpsError("invalid-argument", "La fecha debe ser válida y no puede estar en el pasado.");
  }
  if (!end || input.end !== end) {
    throw new HttpsError("invalid-argument", "El bloque horario no es válido.");
  }

  const clientName = requiredText(input.clientName, "nombre", 120);
  const clinicName = requiredText(input.clinicName, "consultorio", 160);
  const phone = requiredText(input.phone, "teléfono", 40);
  const province = requiredText(input.province, "zona", 40);
  const location = requiredText(input.location, "localidad", 120);
  const address = requiredText(input.address, "dirección", 200);
  const mapsLink = typeof input.mapsLink === "string" ? input.mapsLink.trim().slice(0, 500) : "";
  const details = typeof input.details === "string" ? input.details.trim().slice(0, 2000) : "";
  const serviceId = requiredText(input.serviceId, "servicio", 128);

  if (!["CABA", "Conurbano bonaerense"].includes(province)) {
    throw new HttpsError("invalid-argument", "La zona seleccionada no es válida.");
  }

  const serviceRef = db.collection("services").doc(serviceId);
  const bookingRef = db.collection("bookings").doc();
  const slotId = date + "_" + start.replace(":", "");
  const slotRef = db.collection("slots").doc(slotId);
  const availabilityRef = db.collection("availability").doc(slotId);

  await db.runTransaction(async transaction => {
    const serviceSnap = await transaction.get(serviceRef);
    const slotSnap = await transaction.get(slotRef);
    const availabilitySnap = await transaction.get(availabilityRef);

    if (!serviceSnap.exists || serviceSnap.data().active === false) {
      throw new HttpsError("not-found", "El servicio ya no está disponible.");
    }
    const service = serviceSnap.data();
    if ((service.scheduleType || "Puntual") !== "Puntual") {
      throw new HttpsError("failed-precondition", "Este trabajo requiere coordinación de fecha.");
    }
    if (slotSnap.exists || availabilitySnap.exists) {
      throw new HttpsError("already-exists", "Ese horario acaba de ser ocupado. Elegí otro bloque.");
    }

    const booking = {
      userId: request.auth.uid,
      email: request.auth.token.email || "",
      clientName,
      clinicName,
      phone,
      province,
      location,
      address,
      mapsLink,
      serviceId,
      serviceName: String(service.name || "Servicio técnico").slice(0, 160),
      price: Number(service.price) || 0,
      scheduleType: "Puntual",
      details,
      date,
      startTime: start,
      endTime: end,
      slotId,
      status: "Pendiente",
      requestState: "Confirmada",
      createdAt: FieldValue.serverTimestamp()
    };

    transaction.create(slotRef, {
      bookingUser: request.auth.uid,
      bookingId: bookingRef.id,
      date,
      start,
      end
    });
    transaction.create(availabilityRef, {
      date,
      start,
      end,
      occupied: true
    });
    transaction.create(bookingRef, booking);
  });

  return {
    bookingId: bookingRef.id,
    slotId,
    date,
    start,
    end,
    requestState: "Confirmada"
  };
});
