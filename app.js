
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, addDoc, updateDoc, query, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAMVLTMMVD3oV1jkbrf31w8zL5Hrgexbsc",
  authDomain: "fg-mantenimiento-odonto.firebaseapp.com",
  projectId: "fg-mantenimiento-odonto",
  storageBucket: "fg-mantenimiento-odonto.firebasestorage.app",
  messagingSenderId: "312006828969",
  appId: "1:312006828969:web:1d67706e3317878fe71ab8"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);

let currentUser = null;
let isAdmin = false;
let servicesCache = [];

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

function showTab(name) {
  document.querySelectorAll(".tabpane").forEach(x => x.classList.add("hidden"));
  $(name).classList.remove("hidden");
  document.querySelectorAll(".tab").forEach(b =>
    b.classList.toggle("active", b.dataset.tab === name)
  );
  if (name === "admin") loadAdmin();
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

// ENVÍO DE SOLICITUDES
$("bookBtn").onclick = async () => {
  const service = servicesCache.find(
    s => s.id === $("serviceSelect").value
  );

  const clientName = $("clientName").value.trim();
  const clinicName = $("clinicName").value.trim();
  const phone = $("phone").value.trim();
  const province = $("province").value;
  const location = $("location").value.trim();
  const address = $("address").value.trim();
  const mapsLink = $("mapsLink").value.trim();
  const details = $("details").value.trim();

  if (
    !service ||
    !clientName ||
    !clinicName ||
    !phone ||
    !province ||
    !location ||
    !address
  ) {
    message("bookingMsg", "Completá todos los datos obligatorios.");
    return;
  }

  try {
    await addDoc(collection(db, "bookings"), {
      userId: currentUser.uid,
      email: currentUser.email,
      clientName,
      clinicName,
      phone,
      province,
      location,
      address,
      mapsLink,
      serviceId: service.id,
      serviceName: service.name,
      price: service.price,
      details,
      status: "Pendiente",
      createdAt: serverTimestamp()
    });

    message(
      "bookingMsg",
      "¡Solicitud enviada! FG Mantenimientos se comunicará con vos."
    );

    $("details").value = "";
    $("mapsLink").value = "";

  } catch (e) {
    message("bookingMsg", "No se pudo enviar la solicitud: " + e.message);
  }
};

// AGREGAR SERVICIOS
$("addService").onclick = async () => {
  if (!isAdmin) return;

  const name = $("newName").value.trim();
  const price = Number($("newPrice").value);
  const imageFile = $("newImage").files[0];

  if (!name || !Number.isFinite(price) || price < 0) {
    alert("Ingresá nombre y precio válido.");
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
      scheduleType: $("newScheduleType").value || "Puntual",
      createdAt: serverTimestamp()
    });

    $("newName").value = "";
    $("newDesc").value = "";
    $("newPrice").value = "";
    $("newScheduleType").value = "Puntual";
    $("newImage").value = "";

    await loadServices();
    await loadAdmin();

    alert("Servicio agregado correctamente.");

  } catch (e) {
    alert("Error al agregar el servicio: " + e.message);
  }
};

// PANEL DE ADMINISTRACIÓN
async function loadAdmin() {
  if (!isAdmin) return;

  const snap = await getDocs(
    query(collection(db, "bookings"), orderBy("createdAt", "desc"))
  );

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
    status.textContent = `Estado: ${b.status}`;

    el.append(title, info, status);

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
        await updateDoc(doc(db, "bookings", d.id), {
          status: "Cancelada"
        });
        await loadAdmin();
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
    name.textContent = `${s.name} — ${money(s.price)} · ${s.scheduleType === "Programado" ? "Programado" : "Puntual"}`;

    const del = document.createElement("button");
    del.className = "secondary";
    del.textContent = s.active === false ? "Reactivar" : "Ocultar";

    del.onclick = async () => {
      await updateDoc(doc(db, "services", d.id), {
        active: s.active === false
      });
      await loadServices();
      await loadAdmin();
    };

    row.append(name, del);
    $("adminServices").append(row);
  });
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("./sw.js").catch(() => {})
  );
}
