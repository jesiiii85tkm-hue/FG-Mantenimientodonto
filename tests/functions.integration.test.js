import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// Firebase Emulator Suite supplies FIRESTORE_EMULATOR_HOST in CI.
process.env.GCLOUD_PROJECT = 'demo-fg-mantenimiento';
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'demo-fg-mantenimiento' });
const app = initializeApp({ projectId: 'demo-fg-mantenimiento' }, 'functions-integration-tests');
const db = getFirestore(app);
const { reservePunctualSlot, createBookingRequest, getPunctualAvailability, confirmProgrammedBooking } = await import('../functions/index.js');

const futureDate = '2099-06-15';
const baseInput = {
  date: futureDate, start: '08:00', end: '11:00',
  serviceId: 'puntual', clientName: 'Cliente Test',
  clinicName: 'Consultorio Test', phone: '1111111111',
  province: 'CABA', location: 'Centro', address: 'Calle 123',
  mapsLink: '', details: ''
};
const auth = { uid: 'user-1', token: { email: 'user@example.test' } };

before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Las pruebas requieren el emulador de Firestore');
});

after(async () => {
  await deleteApp(app);
});

beforeEach(async () => {
  const collections = ['services', 'bookings', 'slots', 'availability', 'scheduleExceptions', 'programmedLocks'];
  for (const name of collections) {
    const snap = await db.collection(name).get();
    const batch = db.batch();
    snap.docs.forEach(d => batch.delete(d.ref));
    if (!snap.empty) await batch.commit();
  }
  await db.collection('services').doc('puntual').set({
    name: 'Cambio de manguera', price: 180000, scheduleType: 'Puntual', active: true
  });
  await db.collection('services').doc('programado').set({
    name: 'Instalación', price: 250000, scheduleType: 'Programado', durationMinutes: 180, active: true
  });
});

function call(fn, data, userAuth = auth) {
  return fn.run({ data, auth: userAuth, app: { appId: 'test-app' } });
}

test('reserva puntual crea booking, slot y availability con precio del servidor', async () => {
  const result = await call(reservePunctualSlot, baseInput);
  assert.equal(result.requestState, 'Confirmada');
  const booking = (await db.collection('bookings').doc(result.bookingId).get()).data();
  assert.equal(booking.price, 180000);
  assert.equal(booking.userId, auth.uid);
  assert.equal(booking.slotId, result.slotId);
  assert.equal((await db.collection('slots').doc(result.slotId).get()).exists, true);
  assert.equal((await db.collection('availability').doc(result.slotId).get()).data().occupied, true);
});

test('dos clientes concurrentes no pueden ocupar el mismo bloque', async () => {
  const secondAuth = { uid: 'user-2', token: { email: 'second@example.test' } };
  const outcomes = await Promise.allSettled([
    call(reservePunctualSlot, baseInput, auth),
    call(reservePunctualSlot, baseInput, secondAuth)
  ]);
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(x => x.status === 'rejected').length, 1);
  assert.equal((await db.collection('bookings').get()).size, 1);
  assert.equal((await db.collection('slots').get()).size, 1);
  assert.equal((await db.collection('availability').get()).size, 1);
});


test('reserva puntual rechaza una fecha inexistente', async () => {
  await assert.rejects(
    call(reservePunctualSlot, { ...baseInput, date: '2099-02-31' }),
    /fecha debe ser válida/
  );
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('reserva puntual rechaza enlaces de ubicación no seguros', async () => {
  await assert.rejects(
    call(reservePunctualSlot, { ...baseInput, mapsLink: 'javascript:alert(1)' }),
    /enlace de ubicación no es válido/
  );
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('reserva rechaza bloque horario no permitido', async () => {
  await assert.rejects(
    call(reservePunctualSlot, { ...baseInput, start: '17:00', end: '18:00' }),
    /bloque horario no es válido/
  );
});

test('reserva rechaza usuario no autenticado', async () => {
  await assert.rejects(call(reservePunctualSlot, baseInput, null), /Iniciá sesión/);
});

test('reserva no acepta servicio programado como turno puntual', async () => {
  await assert.rejects(
    call(reservePunctualSlot, { ...baseInput, serviceId: 'programado' }),
    /requiere coordinación/
  );
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('solicitud programada queda pendiente y no ocupa un horario', async () => {
  const result = await call(createBookingRequest, {
    ...baseInput,
    serviceId: 'programado',
    requestedDate: futureDate,
    requestedTime: '10:30'
  });
  assert.equal(result.requestState, 'Pendiente de confirmación');
  const booking = (await db.collection('bookings').doc(result.bookingId).get()).data();
  assert.equal(booking.price, 250000);
  assert.equal(booking.scheduleType, 'Programado');
  assert.equal(booking.slotId, undefined);
  assert.equal((await db.collection('slots').get()).size, 0);
  assert.equal((await db.collection('availability').get()).size, 0);
});

test('solicitud de coordinación no ocupa un horario', async () => {
  const result = await call(createBookingRequest, { ...baseInput, serviceId: 'puntual' });
  assert.equal(result.requestState, 'Pendiente de coordinación');
  assert.equal((await db.collection('bookings').get()).size, 1);
  assert.equal((await db.collection('slots').get()).size, 0);
  assert.equal((await db.collection('availability').get()).size, 0);
});

test('solicitud programada rechaza fecha y hora inválidas', async () => {
  await assert.rejects(call(createBookingRequest, {
    ...baseInput, serviceId: 'programado', requestedDate: 'ayer', requestedTime: '19:00'
  }));
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('solicitud programada rechaza fechas inexistentes del calendario', async () => {
  await assert.rejects(call(createBookingRequest, {
    ...baseInput, serviceId: 'programado', requestedDate: '2099-02-31', requestedTime: '10:30'
  }));
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('reserva rechaza zona distinta de CABA o Conurbano', async () => {
  await assert.rejects(call(reservePunctualSlot, { ...baseInput, province: 'La Plata' }));
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('solicitud rechaza enlace de ubicación que no sea HTTP o HTTPS', async () => {
  await assert.rejects(call(createBookingRequest, {
    ...baseInput, serviceId: 'programado',
    requestedDate: futureDate, requestedTime: '10:30',
    mapsLink: 'javascript:alert(1)'
  }));
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('servicio inactivo no puede generar una solicitud', async () => {
  await db.collection('services').doc('puntual').update({ active: false });
  await assert.rejects(call(createBookingRequest, { ...baseInput, serviceId: 'puntual' }));
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('reserva puntual rechaza un bloque cerrado por excepción', async () => {
  const slotId = futureDate + '_0800';
  await db.collection('scheduleExceptions').doc(slotId).set({
    date: futureDate, block: '0800', start: '08:00', end: '11:00',
    reason: 'Mantenimiento interno', active: true
  });
  await assert.rejects(call(reservePunctualSlot, baseInput), /horario está bloqueado/);
  assert.equal((await db.collection('bookings').get()).size, 0);
  assert.equal((await db.collection('slots').get()).size, 0);
});

test('reserva puntual rechaza un día completo cerrado', async () => {
  await db.collection('scheduleExceptions').doc(futureDate + '_ALL').set({
    date: futureDate, block: 'ALL', reason: 'Feriado', active: true
  });
  await assert.rejects(call(reservePunctualSlot, baseInput), /horario está bloqueado/);
  assert.equal((await db.collection('bookings').get()).size, 0);
});

test('consulta pública devuelve solo estado de bloques, sin motivos ni datos de reservas', async () => {
  const date = futureDate;
  await db.collection('scheduleExceptions').doc(date + '_1100').set({
    date, block: '1100', reason: 'Motivo interno confidencial', active: true
  });
  await db.collection('slots').doc(date + '_1400').set({
    bookingUser: 'otro-cliente', bookingId: 'booking-privado',
    date, start: '14:00', end: '17:00'
  });

  const result = await call(getPunctualAvailability, { date });
  assert.deepEqual(result.blocks, [
    { start: '08:00', end: '11:00', status: 'available' },
    { start: '11:00', end: '14:00', status: 'closed' },
    { start: '14:00', end: '17:00', status: 'occupied' }
  ]);
  assert.deepEqual(Object.keys(result.blocks[1]).sort(), ['end', 'start', 'status']);
  assert.equal(JSON.stringify(result).includes('Motivo interno confidencial'), false);
  assert.equal(JSON.stringify(result).includes('otro-cliente'), false);
});

test('consulta pública de disponibilidad requiere autenticación', async () => {
  await assert.rejects(call(getPunctualAvailability, { date: futureDate }, null), /Iniciá sesión/);
});


test('cliente recibe solo los campos públicos de sus solicitudes, nunca datos del técnico', async () => {
  const { getMyBookings } = await import('../functions/index.js');
  await db.collection('bookings').doc('mine').set({
    userId: auth.uid,
    serviceName: 'Cambio de manguera',
    price: 180000,
    status: 'Pendiente',
    requestState: 'Confirmada',
    confirmedDate: futureDate,
    confirmedTime: '10:30',
    confirmedEndTime: '13:30',
    durationMinutes: 180,
    operationalStatus: 'Asignado',
    clinicName: 'Consultorio Test',
    assignedTechnicianId: 'tech-private',
    assignedTechnicianName: 'Técnico Confidencial',
    phone: '1111111111',
    email: 'private@example.test',
    createdAt: new Date()
  });
  await db.collection('bookings').doc('other').set({
    userId: 'another-user', serviceName: 'Otro servicio', price: 1
  });

  const result = await call(getMyBookings, {});
  assert.equal(result.bookings.length, 1);
  assert.equal(result.bookings[0].id, 'mine');
  assert.equal(result.bookings[0].serviceName, 'Cambio de manguera');
  assert.equal(result.bookings[0].price, 180000);
  assert.equal(result.bookings[0].confirmedEndTime, '13:30');
  assert.equal(Object.hasOwn(result.bookings[0], 'durationMinutes'), false);
  assert.equal(Object.hasOwn(result.bookings[0], 'assignedTechnicianName'), false);
  assert.equal(Object.hasOwn(result.bookings[0], 'assignedTechnicianId'), false);
  assert.equal(Object.hasOwn(result.bookings[0], 'phone'), false);
  assert.equal(Object.hasOwn(result.bookings[0], 'email'), false);
  assert.equal(JSON.stringify(result).includes('Técnico Confidencial'), false);
});

test('consulta de solicitudes requiere autenticación', async () => {
  const { getMyBookings } = await import('../functions/index.js');
  await assert.rejects(call(getMyBookings, {}, null), /Iniciá sesión/);
});


test('solo administración puede confirmar una solicitud programada', async () => {
  
  const adminAuth = { uid: 'admin-1', token: { email: 'admin@example.test' } };
  await db.collection('admins').doc(adminAuth.uid).set({ active: true });
  await db.collection('bookings').doc('scheduled-1').set({
    userId: 'client-1',
    scheduleType: 'Programado', serviceId: 'programado',
    status: 'Pendiente',
    requestState: 'Pendiente de confirmación',
    operationalStatus: 'Pendiente'
  });

  const result = await call(confirmProgrammedBooking, {
    bookingId: 'scheduled-1',
    confirmedDate: futureDate,
    confirmedTime: '10:30'
  }, adminAuth);

  assert.equal(result.requestState, 'Confirmada');
  const booking = (await db.collection('bookings').doc('scheduled-1').get()).data();
  assert.equal(booking.confirmedDate, futureDate);
  assert.equal(booking.confirmedTime, '10:30');
  assert.equal(booking.requestState, 'Confirmada');
  const lock = await db.collection('programmedLocks').doc(futureDate + '_1030').get();
  assert.equal(lock.exists, true);
  assert.equal(lock.data().bookingId, 'scheduled-1');
});

test('usuario sin rol administrativo no puede confirmar trabajos programados', async () => {
  const { confirmProgrammedBooking } = await import('../functions/index.js');
  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'scheduled-1',
    confirmedDate: futureDate,
    confirmedTime: '10:30'
  }), /Solo administración/);
});

test('confirmación programada rechaza horas con formato inválido', async () => {
  const { confirmProgrammedBooking } = await import('../functions/index.js');
  const adminAuth = { uid: 'admin-1', token: { email: 'admin@example.test' } };
  await db.collection('admins').doc(adminAuth.uid).set({ active: true });
  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'scheduled-1',
    confirmedDate: futureDate,
    confirmedTime: '9:00'
  }, adminAuth), /hora acordada/);
});

test('dos trabajos programados no pueden confirmar el mismo horario', async () => {
  const { confirmProgrammedBooking } = await import('../functions/index.js');
  const adminAuth = { uid: 'admin-1', token: { email: 'admin@example.test' } };
  await db.collection('admins').doc(adminAuth.uid).set({ active: true });
  await db.collection('bookings').doc('scheduled-existing').set({
    userId: 'client-1', scheduleType: 'Programado', status: 'Pendiente',
    confirmedDate: futureDate, confirmedTime: '10:30'
  });
  await db.collection('programmedLocks').doc(futureDate + '_1030').set({
    bookingId: 'scheduled-existing', date: futureDate, time: '10:30'
  });
  await db.collection('bookings').doc('scheduled-new').set({
    userId: 'client-2', scheduleType: 'Programado', serviceId: 'programado', status: 'Pendiente',
    requestState: 'Pendiente de confirmación'
  });

  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'scheduled-new',
    confirmedDate: futureDate,
    confirmedTime: '10:30'
  }, adminAuth), /intervalo se superpone/);
  assert.equal((await db.collection('programmedLocks').get()).size, 1);
});

test('reprogramar mueve el bloqueo y libera el horario anterior', async () => {
  const { confirmProgrammedBooking } = await import('../functions/index.js');
  const adminAuth = { uid: 'admin-1', token: { email: 'admin@example.test' } };
  const oldDate = '2099-06-16';
  await db.collection('admins').doc(adminAuth.uid).set({ active: true });
  await db.collection('bookings').doc('scheduled-move').set({
    userId: 'client-1', scheduleType: 'Programado', serviceId: 'programado', status: 'Pendiente',
    confirmedDate: oldDate, confirmedTime: '11:00',
    requestState: 'Confirmada', operationalStatus: 'Confirmado'
  });
  await db.collection('programmedLocks').doc(oldDate + '_1100').set({
    bookingId: 'scheduled-move', date: oldDate, time: '11:00'
  });

  await call(confirmProgrammedBooking, {
    bookingId: 'scheduled-move',
    confirmedDate: futureDate,
    confirmedTime: '10:30'
  }, adminAuth);

  assert.equal((await db.collection('programmedLocks').doc(oldDate + '_1100').get()).exists, false);
  const newLock = await db.collection('programmedLocks').doc(futureDate + '_1030').get();
  assert.equal(newLock.exists, true);
  assert.equal(newLock.data().bookingId, 'scheduled-move');
});


test('trabajo programado bloquea todos los tramos de su duración', async () => {
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('duration-1').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado',
    status: 'Pendiente', requestState: 'Pendiente de confirmación'
  });
  await call(confirmProgrammedBooking, {
    bookingId: 'duration-1', confirmedDate: futureDate, confirmedTime: '10:30'
  }, { uid: 'admin-1', token: { email: 'admin@example.test' } });
  for (const time of ['10:30','10:45','11:00','11:15','11:30','11:45','12:00','12:15','12:30']) {
    const id = futureDate + '_' + time.replace(':', '');
    assert.equal((await db.collection('programmedLocks').doc(id).get()).exists, true, id);
  }
  const booking = (await db.collection('bookings').doc('duration-1').get()).data();
  assert.equal(booking.confirmedEndTime, '13:30');
  assert.equal(booking.durationMinutes, 180);
});

test('trabajos programados con intervalos superpuestos no pueden confirmarse', async () => {
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('long-job').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  await db.collection('bookings').doc('overlap-job').set({
    userId: 'client-2', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  const admin = { uid: 'admin-1', token: { email: 'admin@example.test' } };
  await call(confirmProgrammedBooking, {
    bookingId: 'long-job', confirmedDate: futureDate, confirmedTime: '10:30'
  }, admin);
  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'overlap-job', confirmedDate: futureDate, confirmedTime: '11:00'
  }, admin), /superpone/);
});

test('trabajos programados contiguos pueden confirmarse sin superponerse', async () => {
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('first-job').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  await db.collection('bookings').doc('second-job').set({
    userId: 'client-2', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  const admin = { uid: 'admin-1', token: { email: 'admin@example.test' } };
  await call(confirmProgrammedBooking, {
    bookingId: 'first-job', confirmedDate: futureDate, confirmedTime: '10:30'
  }, admin);
  await call(confirmProgrammedBooking, {
    bookingId: 'second-job', confirmedDate: futureDate, confirmedTime: '13:30'
  }, admin);
  assert.equal((await db.collection('programmedLocks').get()).size, 24);
});

test('confirmación programada no permite que la duración supere las 18:00', async () => {
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('late-job').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'late-job', confirmedDate: futureDate, confirmedTime: '16:30'
  }, { uid: 'admin-1', token: { email: 'admin@example.test' } }), /finalizar como máximo a las 18:00/);
});

test('confirmación programada exige duración configurada en el servicio', async () => {
  await db.collection('services').doc('programado').update({ durationMinutes: null });
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('no-duration').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'no-duration', confirmedDate: futureDate, confirmedTime: '10:30'
  }, { uid: 'admin-1', token: { email: 'admin@example.test' } }), /Configurá la duración/);
});


test('la duración configurada del servicio protege reservas antiguas sin duración guardada', async () => {
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('legacy-long').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado',
    status: 'Pendiente', confirmedDate: futureDate, confirmedTime: '10:30'
  });
  await db.collection('bookings').doc('new-after-legacy').set({
    userId: 'client-2', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'new-after-legacy', confirmedDate: futureDate, confirmedTime: '11:00'
  }, { uid: 'admin-1', token: { email: 'admin@example.test' } }), /superpone/);
});

test('la confirmación programada respeta bloqueos de agenda de FG', async () => {
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('scheduleExceptions').doc(futureDate + '_1100').set({
    date: futureDate, block: '1100', start: '11:00', end: '14:00',
    reason: 'Mantenimiento interno', active: true
  });
  await db.collection('bookings').doc('blocked-program').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'blocked-program', confirmedDate: futureDate, confirmedTime: '10:30'
  }, { uid: 'admin-1', token: { email: 'admin@example.test' } }), /bloqueo de agenda/);
});


test('reserva puntual rechaza un bloque que se superpone con un trabajo programado', async () => {
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('programmed-first').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  await call(confirmProgrammedBooking, {
    bookingId: 'programmed-first', confirmedDate: futureDate, confirmedTime: '10:30'
  }, { uid: 'admin-1', token: { email: 'admin@example.test' } });
  await assert.rejects(call(reservePunctualSlot, baseInput), /se superpone con un trabajo programado/);
});

test('confirmación programada rechaza un bloque puntual ya reservado', async () => {
  const punctual = await call(reservePunctualSlot, baseInput);
  assert.ok(punctual.slotId);
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('programmed-after').set({
    userId: 'client-2', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  await assert.rejects(call(confirmProgrammedBooking, {
    bookingId: 'programmed-after', confirmedDate: futureDate, confirmedTime: '10:30'
  }, { uid: 'admin-1', token: { email: 'admin@example.test' } }), /turno puntual reservado/);
});

test('una reserva puntual y una programada concurrentes no pueden cruzarse', async () => {
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('programmed-race').set({
    userId: 'client-2', serviceId: 'programado', scheduleType: 'Programado', status: 'Pendiente'
  });
  const outcomes = await Promise.allSettled([
    call(reservePunctualSlot, baseInput, auth),
    call(confirmProgrammedBooking, {
      bookingId: 'programmed-race', confirmedDate: futureDate, confirmedTime: '10:30'
    }, { uid: 'admin-1', token: { email: 'admin@example.test' } })
  ]);
  assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(item => item.status === 'rejected').length, 1);
});


test('la disponibilidad pública marca ocupado el bloque que cruza un trabajo programado', async () => {
  await db.collection('programmedLocks').doc(futureDate + '_0815').set({
    bookingId: 'private-programmed-booking',
    date: futureDate,
    time: '08:15',
    durationMinutes: 90
  });
  const result = await call(getPunctualAvailability, { date: futureDate });
  assert.equal(result.blocks[0].status, 'occupied');
  assert.deepEqual(Object.keys(result.blocks[0]).sort(), ['end', 'start', 'status']);
  assert.equal(JSON.stringify(result).includes('private-programmed-booking'), false);
});

test('un trabajo programado puede terminar exactamente a las 18:00', async () => {
  await db.collection('services').doc('programado').update({ durationMinutes: 15 });
  await db.collection('admins').doc('admin-1').set({ active: true });
  await db.collection('bookings').doc('finish-at-six').set({
    userId: 'client-1', serviceId: 'programado', scheduleType: 'Programado',
    status: 'Pendiente', requestState: 'Pendiente de confirmación'
  });
  await call(confirmProgrammedBooking, {
    bookingId: 'finish-at-six', confirmedDate: futureDate, confirmedTime: '17:45'
  }, { uid: 'admin-1', token: { email: 'admin@example.test' } });
  const booking = (await db.collection('bookings').doc('finish-at-six').get()).data();
  assert.equal(booking.confirmedEndTime, '18:00');
  assert.equal((await db.collection('programmedLocks').doc(futureDate + '_1745').get()).exists, true);
});
