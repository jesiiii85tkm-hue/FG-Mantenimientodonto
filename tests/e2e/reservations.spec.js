import { test, expect } from "@playwright/test";

async function login(page, email, password) {
  await page.goto("/?emulator=1");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("#login").click();
  await expect(page.locator("#app")).toBeVisible();
}

async function dateOffset(page, days) {
  return page.evaluate(offset => {
    const date = new Date(Date.now() + offset * 24 * 60 * 60 * 1000);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day;
  }, days);
}

async function fillCustomerDetails(page, suffix) {
  await page.locator("#clientName").fill("Consultorio de prueba");
  await page.locator("#clinicName").fill("Clínica E2E " + suffix);
  await page.locator("#phone").fill("1122334455");
  await page.locator("#province").selectOption("CABA");
  await page.locator("#location").fill("Palermo");
  await page.locator("#address").fill("Av. de prueba 123");
}

test("el cliente consulta catálogo, reserva un bloque y sigue su solicitud", async ({ page }) => {
  await login(page, "cliente@fg.test", "FgCliente123!");
  const service = page.locator(".service").filter({ hasText: "Cambio de manguera" });
  await expect(service).toBeVisible();
  await service.getByRole("button", { name: "Elegir servicio" }).click();

  await fillCustomerDetails(page, "Puntual");
  await page.locator("#bookingDate").fill(await dateOffset(page, 2));
  const available = page.locator(".slot-button:not([disabled])").first();
  await expect(available).toBeVisible();
  await available.click();
  await page.locator("#bookBtn").click();
  await expect(page.locator("#bookingMsg")).toContainText("¡Turno reservado!");

  await page.locator('[data-tab="myRequests"]').click();
  await expect(page.locator("#myRequestsList")).toContainText("Turno reservado");
  await expect(page.locator("#myRequestsList")).toContainText("Cambio de manguera");
});

test("FG confirma un trabajo programado, asigna técnico y al cancelar libera la agenda", async ({ page }) => {
  await login(page, "cliente@fg.test", "FgCliente123!");
  const programmedService = page.locator(".service").filter({ hasText: "Instalación de sillón" });
  await programmedService.getByRole("button", { name: "Elegir servicio" }).click();
  await fillCustomerDetails(page, "Programado");
  const requestedDate = await dateOffset(page, 3);
  await page.locator("#requestedDate").fill(requestedDate);
  await page.locator("#requestedTime").fill("09:00");
  await page.locator("#bookBtn").click();
  await expect(page.locator("#bookingMsg")).toContainText("Solicitud enviada");

  await page.locator("#logout").click();
  await expect(page.locator("#auth")).toBeVisible();
  await login(page, "admin@fg.test", "FgAdmin123!");
  await expect(page.locator("#adminTab")).toBeVisible();
  await page.locator("#adminTab").click();

  let booking = page.locator("#adminBookings .booking").filter({ hasText: "Instalación de sillón" }).first();
  await expect(booking).toBeVisible();
  await booking.locator('input[type="date"]').fill(requestedDate);
  await booking.locator('input[type="time"]').fill("09:00");
  await booking.getByRole("button", { name: "Confirmar fecha y hora" }).click();
  await expect(page.locator("#technicianMsg")).toContainText("Fecha, hora y duración confirmadas");

  await page.locator("#newTechnicianName").fill("Técnico E2E");
  await page.locator("#addTechnician").click();
  await expect(page.locator("#technicianMsg")).toContainText("Técnico agregado");

  booking = page.locator("#adminBookings .booking").filter({ hasText: "Instalación de sillón" }).first();
  await booking.locator('select[aria-label^="Asignar técnico"]').selectOption({ label: "Técnico E2E" });
  await expect(page.locator("#technicianMsg")).toContainText("Trabajo asignado a Técnico E2E");

  booking = page.locator("#adminBookings .booking").filter({ hasText: "Instalación de sillón" }).first();
  await booking.getByRole("button", { name: "Cancelar solicitud" }).click();
  await expect(page.locator("#technicianMsg")).toContainText("Solicitud cancelada y bloque liberado");

  await page.locator("#logout").click();
  await expect(page.locator("#auth")).toBeVisible();
  await login(page, "cliente@fg.test", "FgCliente123!");
  const punctualService = page.locator(".service").filter({ hasText: "Cambio de manguera" });
  await punctualService.getByRole("button", { name: "Elegir servicio" }).click();
  await page.locator("#bookingDate").fill(requestedDate);
  const firstBlock = page.locator(".slot-button").first();
  await expect(firstBlock).toContainText("08:00 a 11:00");
  await expect(firstBlock).toBeEnabled();
});
