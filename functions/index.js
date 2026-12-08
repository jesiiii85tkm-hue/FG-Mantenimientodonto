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

function timeInBuenosAires() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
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

  if (!validDate(date) || date < todayInBuenosAires()) {
    throw new HttpsError("invalid-argument", "La fecha debe ser válida y no puede estar en el pasado.");
  }
  if (!end || input.end !== end) {
    throw new HttpsError("invalid-argument", "El bloque horario no es válido.");
  }
  if (date === todayInBuenosAires() && start <= timeInBuenosAires()) {
    throw new HttpsError("failed-precondition", "Ese bloque ya comenzó o pasó hoy. Elegí un horario posterior.");
  }

  const clientName = requiredText(input.clientName, "nombre", 120);
  const clinicName = requiredText(input.clinicName, "consultorio", 160);
  const phone = requiredText(input.phone, "teléfono", 40);
  const province = requiredText(input.province, "zona", 40);
  const location = requiredText(input.location, "localidad", 120);
  const address = requiredText(input.address, "dirección", 200);
  const mapsLink = typeof input.mapsLink === "string" ? input.mapsLink.trim().slice(0, 500) : "";
  if (mapsLink && !/^https?:\/\//i.test(mapsLink)) {
    throw new HttpsError("invalid-argument", "El enlace de ubicación no es válido.");
  }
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
  const dayExceptionRef = db.collection("scheduleExceptions").doc(date + "_ALL");
  const blockExceptionRef = db.collection("scheduleExceptions").doc(slotId);
  const blockStartMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
  const blockEndMinute = Number(end.slice(0, 2)) * 60 + Number(end.slice(3));
  const programmedLockRefs = [];
  for (let minute = blockStartMinute; minute < blockEndMinute; minute += 15) {
    const hh = String(Math.floor(minute / 60)).padStart(2, "0");
    const mm = String(minute % 60).padStart(2, "0");
    programmedLockRefs.push(db.collection("programmedLocks").doc(date + "_" + hh + mm));
  }

  await db.runTransaction(async transaction => {
    const serviceSnap = await transaction.get(serviceRef);
    const slotSnap = await transaction.get(slotRef);
    const availabilitySnap = await transaction.get(availabilityRef);
    const dayExceptionSnap = await transaction.get(dayExceptionRef);
    const blockExceptionSnap = await transaction.get(blockExceptionRef);
    const programmedLockSnaps = await Promise.all(programmedLockRefs.map(ref => transaction.get(ref)));

    if (!serviceSnap.exists || serviceSnap.data().active === false) {
      throw new HttpsError("not-found", "El servicio ya no está disponible.");
    }
    const service = serviceSnap.data();
    if ((service.scheduleType || "Puntual") !== "Puntual") {
      throw new HttpsError("failed-precondition", "Este trabajo requiere coordinación de fecha.");
    }
    if (dayExceptionSnap.exists || blockExceptionSnap.exists) {
      throw new HttpsError("failed-precondition", "Ese horario está bloqueado por FG. Elegí otro bloque.");
    }
    if (slotSnap.exists || availabilitySnap.exists) {
      throw new HttpsError("already-exists", "Ese horario acaba de ser ocupado. Elegí otro bloque.");
    }
    if (programmedLockSnaps.some(snap => snap.exists)) {
      throw new HttpsError("already-exists", "Ese bloque se superpone con un trabajo programado. Elegí otro horario.");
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

function validDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day;
}

exports.createBookingRequest = onCall(async request => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Iniciá sesión para enviar la solicitud.");
  }

  const input = request.data || {};
  const serviceId = requiredText(input.serviceId, "servicio", 128);
  const clientName = requiredText(input.clientName, "nombre", 120);
  const clinicName = requiredText(input.clinicName, "consultorio", 160);
  const phone = requiredText(input.phone, "teléfono", 40);
  const province = requiredText(input.province, "zona", 40);
  const location = requiredText(input.location, "localidad", 120);
  const address = requiredText(input.address, "dirección", 200);
  const mapsLink = typeof input.mapsLink === "string" ? input.mapsLink.trim().slice(0, 500) : "";
  const details = typeof input.details === "string" ? input.details.trim().slice(0, 2000) : "";

  if (!["CABA", "Conurbano bonaerense"].includes(province)) {
    throw new HttpsError("invalid-argument", "La zona seleccionada no es válida.");
  }
  if (mapsLink && !/^https?:\/\//i.test(mapsLink)) {
    throw new HttpsError("invalid-argument", "El enlace de ubicación no es válido.");
  }

  const serviceSnap = await db.collection("services").doc(serviceId).get();
  if (!serviceSnap.exists || serviceSnap.data().active === false) {
    throw new HttpsError("not-found", "El servicio ya no está disponible.");
  }

  const service = serviceSnap.data();
  const scheduleType = service.scheduleType || "Puntual";
  const bookingRef = db.collection("bookings").doc();
  const baseBooking = {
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
    scheduleType,
    details,
    status: "Pendiente",
    createdAt: FieldValue.serverTimestamp()
  };

  if (scheduleType === "Programado") {
    const requestedDate = requiredText(input.requestedDate, "fecha solicitada", 10);
    const requestedTime = requiredText(input.requestedTime, "hora solicitada", 5);
    if (!validDate(requestedDate) || requestedDate < todayInBuenosAires()) {
      throw new HttpsError("invalid-argument", "La fecha solicitada debe ser válida y no puede estar en el pasado.");
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(requestedTime)
      || requestedTime < "08:00" || requestedTime > "17:45"
      || Number(requestedTime.slice(3)) % 15 !== 0) {
      throw new HttpsError("invalid-argument", "La hora solicitada debe estar entre las 08:00 y las 17:45, en intervalos de 15 minutos.");
    }
    if (requestedDate === todayInBuenosAires()) {
      const now = new Intl.DateTimeFormat("en-GB", {
        timeZone: "America/Argentina/Buenos_Aires",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).format(new Date());
      if (requestedTime <= now) {
        throw new HttpsError("invalid-argument", "Elegí una hora posterior a la actual.");
      }
    }
    await bookingRef.create({
      ...baseBooking,
      requestedDate,
      requestedTime,
      requestState: "Pendiente de confirmación"
    });
  } else if (scheduleType === "Puntual") {
    await bookingRef.create({
      ...baseBooking,
      requestState: "Pendiente de coordinación"
    });
  } else {
    throw new HttpsError("failed-precondition", "La modalidad de este servicio no está configurada.");
  }

  return {
    bookingId: bookingRef.id,
    requestState: scheduleType === "Programado"
      ? "Pendiente de confirmación"
      : "Pendiente de coordinación"
  };
});


// Devuelve solo estados públicos de los tres bloques; no expone reservas ni motivos internos.
exports.getPunctualAvailability = onCall(async request => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Iniciá sesión para consultar horarios.");
  }
  const date = requiredText(request.data?.date, "fecha", 10);
  if (!validDate(date) || date < todayInBuenosAires()) {
    throw new HttpsError("invalid-argument", "La fecha debe ser válida y no puede estar en el pasado.");
  }
  const starts = Object.keys(BLOCKS);
  const ids = starts.map(start => date + "_" + start.replace(":", ""));
  const lockRefsByBlock = starts.map(start => {
    const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
    const end = BLOCKS[start];
    const endMinute = Number(end.slice(0, 2)) * 60 + Number(end.slice(3));
    const refs = [];
    for (let minute = startMinute; minute < endMinute; minute += 15) {
      const hh = String(Math.floor(minute / 60)).padStart(2, "0");
      const mm = String(minute % 60).padStart(2, "0");
      refs.push(db.collection("programmedLocks").doc(date + "_" + hh + mm));
    }
    return refs;
  });
  const refs = [
    db.collection("scheduleExceptions").doc(date + "_ALL"),
    ...ids.map(id => db.collection("scheduleExceptions").doc(id)),
    ...ids.map(id => db.collection("slots").doc(id)),
    ...ids.map(id => db.collection("availability").doc(id)),
    ...lockRefsByBlock.flat()
  ];
  const snapshots = await db.getAll(...refs);
  const dayClosed = snapshots[0].exists;
  const blockExceptions = snapshots.slice(1, 4);
  const slots = snapshots.slice(4, 7);
  const availability = snapshots.slice(7, 10);
  let lockCursor = 10;
  const programmedLocks = lockRefsByBlock.map(blockRefs => {
    const blockSnaps = snapshots.slice(lockCursor, lockCursor + blockRefs.length);
    lockCursor += blockRefs.length;
    return blockSnaps;
  });
  return {
    date,
    blocks: starts.map((start, index) => {
      const elapsed = date === todayInBuenosAires() && start <= timeInBuenosAires();
      const closed = dayClosed || blockExceptions[index].exists;
      const occupied = slots[index].exists || availability[index].exists || programmedLocks[index].some(snap => snap.exists);
      return {
        start,
        end: BLOCKS[start],
        status: elapsed ? "elapsed" : closed ? "closed" : occupied ? "occupied" : "available"
      };
    })
  };
});


// La confirmación de trabajos programados se realiza en servidor para que
// ninguna versión antigua del navegador pueda omitir el bloqueo horario.
function programmedInterval(date, time, durationMinutes) {
  const [hour, minute] = time.split(":").map(Number);
  const startMinute = hour * 60 + minute;
  const endMinute = startMinute + durationMinutes;
  if (startMinute < 480 || startMinute >= 1080 || startMinute % 15 !== 0
    || durationMinutes < 15 || durationMinutes > 600 || durationMinutes % 15 !== 0
    || endMinute > 1080) {
    throw new HttpsError("invalid-argument", "La duración debe estar configurada en bloques de 15 minutos y el trabajo debe finalizar como máximo a las 18:00.");
  }
  const ids = [];
  for (let minuteOfDay = startMinute; minuteOfDay < endMinute; minuteOfDay += 15) {
    const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
    const mm = String(minuteOfDay % 60).padStart(2, "0");
    ids.push(date + "_" + hh + mm);
  }
  const endTime = String(Math.floor(endMinute / 60)).padStart(2, "0") + ":" + String(endMinute % 60).padStart(2, "0");
  return { ids, endTime, startMinute, endMinute };
}

exports.confirmProgrammedBooking = onCall(async request => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Iniciá sesión para coordinar trabajos.");
  }
  const adminSnap = await db.collection("admins").doc(request.auth.uid).get();
  if (!adminSnap.exists) {
    throw new HttpsError("permission-denied", "Solo administración puede confirmar trabajos.");
  }

  const bookingId = requiredText(request.data?.bookingId, "solicitud", 128);
  const confirmedDate = requiredText(request.data?.confirmedDate, "fecha acordada", 10);
  const confirmedTime = requiredText(request.data?.confirmedTime, "hora acordada", 5);
  if (!validDate(confirmedDate) || confirmedDate < todayInBuenosAires()) {
    throw new HttpsError("invalid-argument", "La fecha acordada debe ser válida y no puede estar en el pasado.");
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(confirmedTime)) {
    throw new HttpsError("invalid-argument", "La hora acordada no tiene un formato válido.");
  }
  if (confirmedDate === todayInBuenosAires() && confirmedTime <= timeInBuenosAires()) {
    throw new HttpsError("invalid-argument", "Elegí una hora posterior a la hora actual de Buenos Aires.");
  }

  const bookingRef = db.collection("bookings").doc(bookingId);
  await db.runTransaction(async transaction => {
    const bookingSnap = await transaction.get(bookingRef);
    if (!bookingSnap.exists) throw new HttpsError("not-found", "La solicitud ya no existe.");
    const booking = bookingSnap.data();
    if (booking.status === "Cancelada" || booking.scheduleType !== "Programado") {
      throw new HttpsError("failed-precondition", "La solicitud ya no se puede coordinar.");
    }

    const serviceRef = db.collection("services").doc(booking.serviceId || "");
    const serviceSnap = await transaction.get(serviceRef);
    if (!serviceSnap.exists || serviceSnap.data().active === false) {
      throw new HttpsError("failed-precondition", "El servicio no existe o está inactivo.");
    }
    const durationMinutes = Number(booking.durationMinutes || serviceSnap.data().durationMinutes);
    if (!Number.isInteger(durationMinutes) || durationMinutes < 15
      || durationMinutes > 600 || durationMinutes % 15 !== 0) {
      throw new HttpsError("failed-precondition", "Configurá la duración del servicio en administración en múltiplos de 15 minutos antes de confirmar el turno.");
    }
    const nextInterval = programmedInterval(confirmedDate, confirmedTime, durationMinutes);
    const nextIds = nextInterval.ids;
    const oldDuration = Number(booking.durationMinutes) || Number(serviceSnap.data().durationMinutes) || 15;
    let oldIds = [];
    if (booking.confirmedDate && booking.confirmedTime) {
      try {
        oldIds = programmedInterval(booking.confirmedDate, booking.confirmedTime, oldDuration).ids;
      } catch {
        // Las reservas anteriores podían tener horas fuera de la nueva grilla de 15 minutos.
        oldIds = [booking.confirmedDate + "_" + booking.confirmedTime.replace(":", "")];
      }
    }
    const oldSet = new Set(oldIds);
    const nextSet = new Set(nextIds);
    const allIds = [...new Set([...nextIds, ...oldIds])];
    const lockRefs = allIds.map(id => db.collection("programmedLocks").doc(id));
    const exceptionRefs = [
      db.collection("scheduleExceptions").doc(confirmedDate + "_ALL"),
      db.collection("scheduleExceptions").doc(confirmedDate + "_0800"),
      db.collection("scheduleExceptions").doc(confirmedDate + "_1100"),
      db.collection("scheduleExceptions").doc(confirmedDate + "_1400")
    ];
    const punctualRanges = [
      { start: "08:00", startMinute: 480, endMinute: 660 },
      { start: "11:00", startMinute: 660, endMinute: 840 },
      { start: "14:00", startMinute: 840, endMinute: 1020 }
    ];
    const overlappingPunctualRanges = punctualRanges.filter(range =>
      nextInterval.startMinute < range.endMinute && nextInterval.endMinute > range.startMinute
    );
    const punctualSlotRefs = overlappingPunctualRanges.map(range =>
      db.collection("slots").doc(confirmedDate + "_" + range.start.replace(":", ""))
    );
    const punctualAvailabilityRefs = overlappingPunctualRanges.map(range =>
      db.collection("availability").doc(confirmedDate + "_" + range.start.replace(":", ""))
    );
    const [lockSnaps, exceptionSnaps, legacySnap, punctualSlotSnaps, punctualAvailabilitySnaps] = await Promise.all([
      Promise.all(lockRefs.map(ref => transaction.get(ref))),
      Promise.all(exceptionRefs.map(ref => transaction.get(ref))),
      transaction.get(db.collection("bookings").where("confirmedDate", "==", confirmedDate)),
      Promise.all(punctualSlotRefs.map(ref => transaction.get(ref))),
      Promise.all(punctualAvailabilityRefs.map(ref => transaction.get(ref)))
    ]);
    const legacyServiceIds = [...new Set(legacySnap.docs
      .filter(item => item.id !== bookingId && !Number(item.data().durationMinutes) && item.data().serviceId)
      .map(item => item.data().serviceId))];
    const legacyServiceSnaps = await Promise.all(legacyServiceIds.map(id =>
      transaction.get(db.collection("services").doc(id))
    ));
    const legacyServiceDurations = new Map(legacyServiceIds.map((id, index) => [
      id,
      Number(legacyServiceSnaps[index].data()?.durationMinutes) || 15
    ]));

    if (exceptionSnaps[0].exists) {
      throw new HttpsError("failed-precondition", "Ese día está bloqueado por FG.");
    }
    const exceptionRanges = [
      { index: 1, start: 480, end: 660 },
      { index: 2, start: 660, end: 840 },
      { index: 3, start: 840, end: 1020 }
    ];
    if (exceptionRanges.some(range => exceptionSnaps[range.index].exists
      && nextInterval.startMinute < range.end && nextInterval.endMinute > range.start)) {
      throw new HttpsError("failed-precondition", "El horario se superpone con un bloqueo de agenda de FG.");
    }
    if (punctualSlotSnaps.some(snap => snap.exists)
      || punctualAvailabilitySnaps.some(snap => snap.exists)) {
      throw new HttpsError("already-exists", "El horario se superpone con un turno puntual reservado.");
    }

    const lockById = new Map(allIds.map((id, index) => [id, lockSnaps[index]]));
    for (const id of nextIds) {
      const snap = lockById.get(id);
      if (snap.exists && snap.data().bookingId !== bookingId) {
        throw new HttpsError("already-exists", "Ese intervalo se superpone con otro trabajo programado.");
      }
    }

    for (const item of legacySnap.docs) {
      if (item.id === bookingId || item.data().status === "Cancelada"
        || item.data().scheduleType !== "Programado" || !item.data().confirmedTime) continue;
      const legacyDuration = Number(item.data().durationMinutes) || legacyServiceDurations.get(item.data().serviceId) || 15;
      const legacyStart = item.data().confirmedTime;
      const legacyInterval = programmedInterval(confirmedDate, legacyStart, legacyDuration);
      if (nextInterval.startMinute < legacyInterval.endMinute
        && nextInterval.endMinute > legacyInterval.startMinute) {
        throw new HttpsError("already-exists", "Ese intervalo se superpone con otro trabajo programado.");
      }
    }

    for (const id of nextIds) {
      const ref = db.collection("programmedLocks").doc(id);
      transaction.set(ref, {
        bookingId,
        date: confirmedDate,
        time: confirmedTime,
        durationMinutes,
        updatedAt: FieldValue.serverTimestamp()
      });
    }
    for (const id of oldSet) {
      if (nextSet.has(id)) continue;
      const snap = lockById.get(id);
      if (snap?.exists && snap.data().bookingId === bookingId) {
        transaction.delete(db.collection("programmedLocks").doc(id));
      }
    }

    transaction.update(bookingRef, {
      confirmedDate,
      confirmedTime,
      confirmedEndTime: nextInterval.endTime,
      durationMinutes,
      requestState: "Confirmada",
      operationalStatus: booking.operationalStatus || "Confirmado",
      coordinatedAt: FieldValue.serverTimestamp()
    });
  });
  return { bookingId, confirmedDate, confirmedTime, requestState: "Confirmada" };
});


// Devuelve al cliente únicamente los campos necesarios para seguir sus pedidos.
// Los datos internos de asignación y contacto nunca salen de esta función.
exports.getMyBookings = onCall(async request => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Iniciá sesión para consultar tus solicitudes.");
  }

  const snapshot = await db.collection("bookings")
    .where("userId", "==", request.auth.uid)
    .get();

  const bookings = snapshot.docs.map(item => {
    const booking = item.data();
    return {
      id: item.id,
      serviceName: booking.serviceName || "Servicio técnico",
      price: Number(booking.price) || 0,
      status: booking.status || "Pendiente",
      requestState: booking.requestState || "",
      operationalStatus: booking.operationalStatus || "",
      requestedDate: booking.requestedDate || "",
      requestedTime: booking.requestedTime || "",
      confirmedDate: booking.confirmedDate || "",
      confirmedTime: booking.confirmedTime || "",
      confirmedEndTime: booking.confirmedEndTime || "",
      date: booking.date || "",
      startTime: booking.startTime || "",
      endTime: booking.endTime || "",
      clinicName: booking.clinicName || "No informado",
      createdAtMillis: booking.createdAt && typeof booking.createdAt.toMillis === "function"
        ? booking.createdAt.toMillis()
        : 0
    };
  }).sort((a, b) => b.createdAtMillis - a.createdAtMillis);

  return { bookings };
});
