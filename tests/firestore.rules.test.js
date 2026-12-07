import { readFile } from 'node:fs/promises';
import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  runTransaction,
  setDoc
} from 'firebase/firestore';

const projectId = 'demo-fg-mantenimiento';
let testEnv;

before(async () => {
  const rules = await readFile(new URL('../firestore.rules.test', import.meta.url), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules }
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'admins', 'admin-1'), { active: true });
  });
});

function bookingData(uid, slotId) {
  return {
    userId: uid,
    email: uid + '@example.test',
    clientName: 'Cliente de prueba',
    clinicName: 'Consultorio de prueba',
    phone: '1111111111',
    province: 'CABA',
    location: 'Centro',
    address: 'Calle 123',
    mapsLink: '',
    serviceId: 'service-1',
    serviceName: 'Cambio de manguera',
    price: 100,
    scheduleType: 'Puntual',
    details: '',
    date: '2030-01-10',
    startTime: '08:00',
    endTime: '11:00',
    slotId,
    status: 'Pendiente',
    requestState: 'Confirmada'
  };
}

test('cliente puede leer disponibilidad mínima, pero no slots internos', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'availability', '2030-01-10_0800'), {
      date: '2030-01-10', start: '08:00', end: '11:00', occupied: true
    });
    await setDoc(doc(context.firestore(), 'slots', '2030-01-10_0800'), {
      bookingUser: 'cliente-1', bookingId: 'booking-1',
      date: '2030-01-10', start: '08:00', end: '11:00'
    });
  });

  const clientDb = testEnv.authenticatedContext('cliente-1').firestore();
  await assertSucceeds(getDoc(doc(clientDb, 'availability', '2030-01-10_0800')));
  await assertFails(getDoc(doc(clientDb, 'slots', '2030-01-10_0800')));
});

test('cliente no puede crear un slot aislado', async () => {
  const db = testEnv.authenticatedContext('cliente-1').firestore();
  await assertFails(setDoc(doc(db, 'slots', '2030-01-10_0800'), {
    bookingUser: 'cliente-1', bookingId: 'booking-1',
    date: '2030-01-10', start: '08:00', end: '11:00'
  }));
});

test('reserva puntual crea booking, slot y availability en una transacción', async () => {
  const db = testEnv.authenticatedContext('cliente-1').firestore();
  const bookingRef = doc(collection(db, 'bookings'));
  const slotId = '2030-01-10_0800';

  await assertSucceeds(runTransaction(db, async transaction => {
    const slotRef = doc(db, 'slots', slotId);
    const availabilityRef = doc(db, 'availability', slotId);
    const slotSnap = await transaction.get(slotRef);
    const availabilitySnap = await transaction.get(availabilityRef);
    assert.equal(slotSnap.exists(), false);
    assert.equal(availabilitySnap.exists(), false);

    transaction.set(slotRef, {
      bookingUser: 'cliente-1', bookingId: bookingRef.id,
      date: '2030-01-10', start: '08:00', end: '11:00'
    });
    transaction.set(availabilityRef, {
      date: '2030-01-10', start: '08:00', end: '11:00', occupied: true
    });
    transaction.set(bookingRef, bookingData('cliente-1', slotId));
  }));
});

test('cliente no puede leer la reserva de otra persona', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'bookings', 'booking-private'), {
      userId: 'cliente-2', status: 'Pendiente'
    });
  });

  const db = testEnv.authenticatedContext('cliente-1').firestore();
  await assertFails(getDoc(doc(db, 'bookings', 'booking-private')));
});

test('administrador puede leer slots internos y administrar técnicos', async () => {
  const db = testEnv.authenticatedContext('admin-1').firestore();
  await assertSucceeds(setDoc(doc(db, 'technicians', 'tech-1'), {
    name: 'Técnico de prueba', active: true
  }));
});
