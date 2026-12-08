/**
 * FG Mantenimientos - recepción de solicitudes
 * Backend gratuito inicial con Google Sheets + Google Apps Script.
 * La hoja queda privada en la cuenta Google que despliega este script.
 */

const HEADERS = [
  "Número de solicitud",
  "Fecha de recepción",
  "Estado",
  "Nombre y apellido",
  "Consultorio / clínica",
  "Teléfono / WhatsApp",
  "Localidad",
  "Dirección",
  "Servicio",
  "Fecha preferida",
  "Horario preferido",
  "Detalles"
];

function setup() {
  const props = PropertiesService.getScriptProperties();
  let spreadsheetId = props.getProperty("FG_SPREADSHEET_ID");
  let spreadsheet = spreadsheetId ? SpreadsheetApp.openById(spreadsheetId) : SpreadsheetApp.getActiveSpreadsheet();

  // Al estar vinculado a una hoja, usar esa misma hoja para que el dueño la encuentre fácilmente.
  // Si el proyecto no está vinculado a una hoja, crear una nueva.
  if (!spreadsheet) spreadsheet = SpreadsheetApp.create("FG Mantenimientos - Solicitudes");
  props.setProperty("FG_SPREADSHEET_ID", spreadsheet.getId());

  let sheet = spreadsheet.getSheetByName("Solicitudes");
  if (!sheet) sheet = spreadsheet.insertSheet("Solicitudes");
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
    sheet.autoResizeColumns(1, HEADERS.length);
  }

  const defaultSheet = spreadsheet.getSheetByName("Hoja 1");
  if (defaultSheet && spreadsheet.getSheets().length > 1) {
    spreadsheet.deleteSheet(defaultSheet);
  }

  Logger.log("Hoja de solicitudes lista: " + spreadsheet.getUrl());
  return spreadsheet.getUrl();
}

function doPost(e) {
  const p = (e && e.parameter) || {};
  const token = String(p.requestToken || "");

  // Campo trampa invisible: los usuarios reales lo dejan vacío.
  if (String(p.website || "").trim()) {
    return response_(token, false, "Solicitud no válida.");
  }

  const required = ["client", "clinic", "phone", "location", "address", "service", "date", "time"];
  for (const field of required) {
    if (!String(p[field] || "").trim()) {
      return response_(token, false, "Falta completar un dato obligatorio.");
    }
  }

  const client = clean_(p.client, 100);
  const clinic = clean_(p.clinic, 120);
  const phone = clean_(p.phone, 50);
  const location = clean_(p.location, 100);
  const address = clean_(p.address, 180);
  const service = clean_(p.service, 120);
  const date = clean_(p.date, 20);
  const time = clean_(p.time, 40);
  const details = clean_(p.details, 1000);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return response_(token, false, "La fecha indicada no es válida.");
  }

  try {
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const id = "FG-" + Utilities.formatDate(new Date(), "America/Argentina/Buenos_Aires", "yyyyMMdd-HHmmss") + "-" + Math.floor(1000 + Math.random() * 9000);
      const spreadsheetId = PropertiesService.getScriptProperties().getProperty("FG_SPREADSHEET_ID");
      if (!spreadsheetId) throw new Error("Primero hay que ejecutar setup().");
      const sheet = SpreadsheetApp.openById(spreadsheetId).getSheetByName("Solicitudes");
      if (!sheet) throw new Error("No se encontró la pestaña Solicitudes.");

      sheet.appendRow([
        id,
        new Date(),
        "Pendiente",
        safeCell_(client),
        safeCell_(clinic),
        safeCell_(phone),
        safeCell_(location),
        safeCell_(address),
        safeCell_(service),
        date,
        time,
        safeCell_(details)
      ]);
      return response_(token, true, "Solicitud recibida. FG se comunicará para confirmar el trabajo.");
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    console.error(err);
    return response_(token, false, "No pudimos guardar la solicitud. Por favor, intentá nuevamente o contactá a FG.");
  }
}

function clean_(value, maxLength) {
  return String(value || "").trim().replace(/[\u0000-\u001F\u007F]/g, "").slice(0, maxLength);
}

// Evita que un valor enviado por el usuario se interprete como fórmula en Sheets.
function safeCell_(value) {
  return /^[=+@-]/.test(value) ? "'" + value : value;
}

function response_(token, ok, message) {
  const safeToken = JSON.stringify(String(token).slice(0, 100));
  const safeMessage = JSON.stringify(message);
  const html = '<!doctype html><html><head><meta charset="utf-8"></head><body><script>' +
    'parent.postMessage({type:"FG_REQUEST_RESULT",token:' + safeToken +
    ',ok:' + (ok ? "true" : "false") + ',message:' + safeMessage + '},"*");' +
    '</script></body></html>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
