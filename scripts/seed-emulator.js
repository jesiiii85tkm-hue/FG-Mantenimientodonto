import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error("Este script solo puede ejecutarse con los emuladores de Firestore y Authentication activos.");
}

initializeApp({ projectId: "demo-fg-mantenimiento" });
const auth = getAuth();
const db = getFirestore();

async function ensureUser(email, password, displayName, admin = false) {
  let user;
  try {
    user = await auth.getUserByEmail(email);
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    user = await auth.createUser({ email, password, displayName, emailVerified: true });
  }
  if (admin) {
    await db.collection("admins").doc(user.uid).set({
      active: true,
      email,
      createdForEmulator: true
    });
  }
  return { email, password, uid: user.uid };
}

const admin = await ensureUser("admin@fg.test", "FgAdmin123!", "Administración FG", true);
const client = await ensureUser("cliente@fg.test", "FgCliente123!", "Consultorio de prueba");

await db.collection("services").doc("service-puntual").set({
  name: "Cambio de manguera",
  description: "Servicio de prueba para validar reservas puntuales.",
  price: 180000,
  active: true,
  scheduleType: "Puntual"
});
await db.collection("services").doc("service-programado").set({
  name: "Instalación de sillón",
  description: "Servicio de prueba con coordinación previa.",
  price: 450000,
  active: true,
  scheduleType: "Programado",
  durationMinutes: 120
});

console.log("Datos de prueba creados en Firebase Emulator:");
console.log(JSON.stringify({ admin, client }, null, 2));
