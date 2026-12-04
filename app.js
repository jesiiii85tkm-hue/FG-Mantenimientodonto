import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc, query, orderBy, serverTimestamp, runTransaction } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// 1) Reemplazá estos datos por la configuración de tu proyecto Firebase.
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
let currentUser = null, isAdmin = false, servicesCache = [];

function message(id, value){ $(id).textContent=value; }
function money(value){ return new Intl.NumberFormat("es-AR",{style:"currency",currency:"ARS",maximumFractionDigits:0}).format(Number(value)||0); }
function showTab(name){
  document.querySelectorAll(".tabpane").forEach(x=>x.classList.add("hidden"));
  $(name).classList.remove("hidden");
  document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x.dataset.tab===name));
  if(name==="admin") loadAdmin();
}
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>showTab(b.dataset.tab)));

$("signup").onclick=async()=>{
  try{await createUserWithEmailAndPassword(auth,$("email").value.trim(),$("password").value);message("authMsg","Cuenta creada. ¡Ya podés ingresar!");}
  catch(e){message("authMsg",friendly(e));}
};
$("login").onclick=async()=>{
  try{await signInWithEmailAndPassword(auth,$("email").value.trim(),$("password").value);message("authMsg","");}
  catch(e){message("authMsg",friendly(e));}
};
$("logout").onclick=()=>signOut(auth);
function friendly(e){return e.code==="auth/weak-password"?"La contraseña debe tener al menos 6 caracteres.":e.code==="auth/email-already-in-use"?"Ese correo ya tiene una cuenta.":e.code==="auth/invalid-credential"?"Correo o contraseña incorrectos.":e.message||"Ocurrió un error.";}

onAuthStateChanged(auth,async user=>{
  currentUser=user;
  $("auth").classList.toggle("hidden",!!user);
  $("app").classList.toggle("hidden",!user);
  $("logout").classList.toggle("hidden",!user);
  if(user){
    const adminSnap=await getDoc(doc(db,"admins",user.uid));
    isAdmin=adminSnap.exists();
    $("adminTab").classList.toggle("hidden",!isAdmin);
    await loadServices();
    setMinDate();
  }
});

async function loadServices(){
  const snap=await getDocs(query(collection(db,"services"),orderBy("name")));
  servicesCache=snap.docs.map(d=>({id:d.id,...d.data()})).filter(s=>s.active!==false);
  $("services").innerHTML="";
  $("serviceSelect").innerHTML='<option value="">Elegí un servicio</option>';
  servicesCache.forEach(s=>{
  const card=document.createElement("article");
card.className="service";

if(s.imageUrl){
  const img=document.createElement("img");
  img.className="service-image";
  img.src=s.imageUrl;
  img.alt=s.name;
  card.append(img);
}

const name=document.createElement("b");
name.textContent=s.name;

const description=document.createElement("p");
description.className="muted";
description.textContent=s.description||"Servicio técnico odontológico";

const price=document.createElement("div");
price.className="price";
price.textContent=money(s.price);

const button=document.createElement("button");
button.textContent="Elegir servicio";
button.onclick=()=>{$("serviceSelect").value=s.id;showTab("booking");};

card.append(name,description,price,button);
$("services").append(card);
    const opt=document.createElement("option");opt.value=s.id;opt.textContent=`${s.name} — ${money(s.price)}`;$("serviceSelect").append(opt);
  });
  if(!servicesCache.length)$("services").textContent="Todavía no hay servicios publicados. Volvé a consultar más adelante.";
}
function setMinDate(){
  const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());
  $("bookDate").min=d.toISOString().slice(0,10);
}
const times=["09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00","17:00"];
$("technician").onchange=refreshSlots;$("bookDate").onchange=refreshSlots;
async function refreshSlots(){
  const date=$("bookDate").value, tech=$("technician").value;
  $("bookTime").innerHTML="";
  if(!date){$("bookTime").add(new Option("Elegí una fecha",""));return;}
  const snap=await getDocs(collection(db,"slots"));
  const taken=new Set(snap.docs.filter(d=>d.data().date===date&&d.data().technician===tech).map(d=>d.data().time));
  times.forEach(t=>{if(!taken.has(t))$("bookTime").add(new Option(t,t));});
  if(!$("bookTime").options.length)$("bookTime").add(new Option("No hay horarios disponibles",""));
}
$("bookBtn").onclick=async()=>{
  const service=servicesCache.find(s=>s.id===$("serviceSelect").value);
  const date=$("bookDate").value,time=$("bookTime").value,technician=$("technician").value;
  if(!service||!date||!time||!$("address").value.trim()||!$("phone").value.trim()){message("bookingMsg","Completá servicio, fecha, horario, dirección y teléfono.");return;}
  const slotId=[technician,date,time].join("_").replaceAll(" ","-");
  try{
    await runTransaction(db,async tx=>{
      const slotRef=doc(db,"slots",slotId), slot=await tx.get(slotRef);
      if(slot.exists())throw new Error("Ese horario acaba de ser reservado. Elegí otro.");
      tx.set(slotRef,{date,time,technician,bookingUser:currentUser.uid,createdAt:serverTimestamp()});
      const bookingRef=doc(collection(db,"bookings"));
      tx.set(bookingRef,{userId:currentUser.uid,email:currentUser.email,serviceId:service.id,serviceName:service.name,price:service.price,date,time,technician,address:$("address").value.trim(),phone:$("phone").value.trim(),details:$("details").value.trim(),status:"Pendiente",slotId,createdAt:serverTimestamp()});
    });
    message("bookingMsg","¡Solicitud enviada! FG Mantenimientos se comunicará para confirmar.");
    $("details").value="";await refreshSlots();
  }catch(e){message("bookingMsg",e.message||"No se pudo reservar. Intentá nuevamente.");}
};

$("addService").onclick=async()=>{
  if(!isAdmin)return;

  const name=$("newName").value.trim();
  const price=Number($("newPrice").value);
  const imageFile=$("newImage").files[0];

  if(!name||!Number.isFinite(price)||price<0){
    alert("Ingresá nombre y precio válido.");
    return;
  }

  try{
    let imageUrl="";

    if(imageFile){
      if(!imageFile.type.startsWith("image/")){
        alert("Seleccioná un archivo de imagen válido.");
        return;
      }

      const formData=new FormData();
      formData.append("file",imageFile);
      formData.append("upload_preset","fg-servicios");

      const response=await fetch(
        "https://api.cloudinary.com/v1_1/kae2grow/image/upload",
        {method:"POST",body:formData}
      );

      const result=await response.json();

      if(!response.ok)throw new Error(result.error?.message||"No se pudo subir la imagen.");

      imageUrl=result.secure_url;
    }

    await addDoc(collection(db,"services"),{
      name,
      description:$("newDesc").value.trim(),
      price,
      imageUrl,
      active:true,
      createdAt:serverTimestamp()
    });

    $("newName").value="";
    $("newDesc").value="";
    $("newPrice").value="";
    $("newImage").value="";

    await loadServices();
    await loadAdmin();

    alert("Servicio agregado correctamente.");

  }catch(e){
    alert("Error al agregar el servicio: "+e.message);
  }
};
  if(!isAdmin)return;
  const name=$("newName").value.trim(),price=Number($("newPrice").value);
  if(!name||!Number.isFinite(price)||price<0){alert("Ingresá nombre y precio válido.");return;}
  await addDoc(collection(db,"services"),{name,description:$("newDesc").value.trim(),price,active:true,createdAt:serverTimestamp()});
  $("newName").value=$("newDesc").value=$("newPrice").value="";
  await loadServices();await loadAdmin();
};
async function loadAdmin(){
  if(!isAdmin)return;
  const snap=await getDocs(query(collection(db,"bookings"),orderBy("createdAt","desc")));
  $("adminBookings").innerHTML="";
  snap.docs.forEach(d=>{
    const b=d.data(), el=document.createElement("div");el.className="booking";
    const title=document.createElement("strong");title.textContent=`${b.serviceName} — ${money(b.price)}`;
    const info=document.createElement("p");info.textContent=`${b.date} ${b.time} · ${b.technician} · ${b.email} · ${b.phone} · ${b.address}`;
    const status=document.createElement("span");status.className="status";status.textContent=`Estado: ${b.status}`;
    el.append(title,info,status);
    if(b.details){const det=document.createElement("p");det.textContent=b.details;el.append(det);}
    if(b.status!=="Cancelada"){
      const cancel=document.createElement("button");cancel.className="secondary";cancel.textContent="Cancelar y liberar horario";
      cancel.onclick=async()=>{
        await updateDoc(doc(db,"bookings",d.id),{status:"Cancelada"});
        await deleteDoc(doc(db,"slots",b.slotId));
        await loadAdmin();
      };el.append(cancel);
    }
    $("adminBookings").append(el);
  });
  if(!snap.docs.length)$("adminBookings").textContent="Todavía no hay solicitudes.";
  $("adminServices").innerHTML="";
  const ss=await getDocs(collection(db,"services"));
  ss.docs.forEach(d=>{
    const s=d.data(),row=document.createElement("div");row.className="booking";
    const name=document.createElement("b");name.textContent=`${s.name} — ${money(s.price)} `;
    const del=document.createElement("button");del.className="secondary";del.textContent=s.active===false?"Reactivar":"Ocultar";
    del.onclick=async()=>{await updateDoc(doc(db,"services",d.id),{active:s.active===false});await loadServices();await loadAdmin();};
    row.append(name,del);$("adminServices").append(row);
  });
}
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
