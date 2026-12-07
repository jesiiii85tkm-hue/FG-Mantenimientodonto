const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("Bloqueado: esta auditoría solo puede ejecutarse contra el emulador de Firestore.");
  process.exit(2);
}

const projectId = process.env.GCLOUD_PROJECT || "demo-fg-mantenimiento";
initializeApp({ projectId });
const db = getFirestore();

async function main() {
  const [slotsSnap, bookingsSnap, availabilitySnap] = await Promise.all([
    db.collection("slots").get(),
    db.collection("bookings").get(),
    db.collection("availability").get()
  ]);

  const bookings = new Map(bookingsSnap.docs.map(doc => [doc.id, doc.data()]));
  const slots = new Map(slotsSnap.docs.map(doc => [doc.id, doc.data()]));
  const availability = new Map(availabilitySnap.docs.map(doc => [doc.id, doc.data()]));
  const issues = [];
  const privateFields = new Set([
    "bookingUser", "bookingId", "userId", "clientName", "clinicName",
    "phone", "address", "email", "technician", "assignedTechnicianName"
  ]);
  let validSlots = 0;

  for (const [slotId, slot] of slots) {
    const booking = bookings.get(slot.bookingId);
    if (!slot.date || !slot.start || !slot.end || !slot.bookingId || !slot.bookingUser) {
      issues.push(`slot incompleto: ${slotId}`);
    } else if (!booking) {
      issues.push(`slot sin reserva: ${slotId}`);
    } else if (booking.slotId !== slotId || booking.userId !== slot.bookingUser) {
      issues.push(`relación slot/reserva inconsistente: ${slotId}`);
    } else {
      validSlots++;
    }

    const publicDoc = availability.get(slotId);
    if (!publicDoc) {
      issues.push(`falta availability para: ${slotId}`);
    } else {
      const leaked = Object.keys(publicDoc).filter(key => privateFields.has(key));
      if (leaked.length) issues.push(`campos privados en availability ${slotId}: ${leaked.join(", ")}`);
      if (publicDoc.date !== slot.date || publicDoc.start !== slot.start
        || publicDoc.end !== slot.end || publicDoc.occupied !== true) {
        issues.push(`datos availability distintos a slots: ${slotId}`);
      }
    }
  }

  for (const [bookingId, booking] of bookings) {
    // Una reserva cancelada conserva su slotId como historial, aunque el bloqueo se libere.
    if (booking.status !== "Cancelada" && booking.slotId && !slots.has(booking.slotId)) {
      issues.push(`reserva activa con slotId sin slot: ${bookingId}`);
    }
  }
  for (const slotId of availability.keys()) {
    if (!slots.has(slotId)) issues.push(`availability sin slot interno: ${slotId}`);
  }

  console.log(JSON.stringify({
    mode: "solo lectura · emulador",
    counts: {
      bookings: bookingsSnap.size,
      slots: slotsSnap.size,
      availability: availabilitySnap.size,
      validSlots
    },
    issueCount: issues.length,
    issues
  }, null, 2));

  if (issues.length) process.exitCode = 1;
}

main().catch(error => {
  console.error("Falló la auditoría:", error);
  process.exitCode = 1;
});
