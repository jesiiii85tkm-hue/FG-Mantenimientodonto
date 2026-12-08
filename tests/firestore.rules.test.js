import { readFile } from 'node:fs/promises';
import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, where, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';

const projectId = 'demo-fg-mantenimiento';
let testEnv;

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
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
    await setDoc(doc(context.firestore(), 'services', 'service-1'), {
      name: 'Cambio de manguera', price: 100, scheduleType: 'Puntual', active: true
    });
    await setDoc(doc(context.firestore(), 'availability', '2030-01-10_0800'), {
      date: '2030-01-10', start: '08:00', end: '11:00', occupied: true
    });
    await setDoc(doc(context.firestore(), 'bookings', 'programmed-1'), { userId: 'cliente-1', scheduleType: 'Programado', status: 'Pendiente', confirmedDate: '2030-01-12', confirmedTime: '10:30', coordinatedAt: null, operationalStatus: 'Confirmado' });
    await setDoc(doc(context.firestore(), 'programmedLocks', '2030-01-12_1030'), { bookingId: 'programmed-1', date: '2030-01-12', time: '10:30' });
    await setDoc(doc(context.firestore(), 'slots', '2030-01-10_0800'), {
      bookingUser: 'cliente-1', bookingId: 'booking-1',
      date: '2030-01-10', start: '08:00', end: '11:00'
    });
  });
});

function bookingData(uid, overrides = {}) {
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
    status: 'Pendiente',
    requestState: 'Pendiente de coordinación',
    ...overrides
  };
}

test('cliente no puede leer disponibilidad interna ni slots; administración sí', async () => {
  const clientDb = testEnv.authenticatedContext('cliente-1').firestore();
  const adminDb = testEnv.authenticatedContext('admin-1').firestore();
  await assertFails(getDoc(doc(clientDb, 'availability', '2030-01-10_0800')));
  await assertFails(getDoc(doc(clientDb, 'slots', '2030-01-10_0800')));
  await assertSucceeds(getDoc(doc(adminDb, 'availability', '2030-01-10_0800')));
});

test('cliente no puede crear directamente un slot ni disponibilidad ocupada', async () => {
  const db = testEnv.authenticatedContext('cliente-1').firestore();
  await assertFails(setDoc(doc(db, 'slots', '2030-01-11_0800'), {
    bookingUser: 'cliente-1', bookingId: 'booking-2',
    date: '2030-01-11', start: '08:00', end: '11:00'
  }));
  await assertFails(setDoc(doc(db, 'availability', '2030-01-11_0800'), {
    date: '2030-01-11', start: '08:00', end: '11:00', occupied: true
  }));
});

test('cliente no puede crear una reserva puntual como si estuviera confirmada', async () => {
  const db = testEnv.authenticatedContext('cliente-1').firestore();
  await assertFails(setDoc(doc(db, 'bookings', 'forged-booking'), bookingData('cliente-1', {
    requestState: 'Confirmada',
    slotId: '2030-01-11_0800',
    date: '2030-01-11',
    startTime: '08:00',
    endTime: '11:00'
  })));
});

test('cliente no puede crear reservas directamente ni siquiera para coordinación', async () => {
  const db = testEnv.authenticatedContext('cliente-1').firestore();
  await assertFails(setDoc(doc(db, 'bookings', 'coordination-request'), bookingData('cliente-1')));
});

test('cliente no puede leer directamente reservas aunque sean propias', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'bookings', 'booking-own'), bookingData('cliente-unico'));
    await setDoc(doc(db, 'bookings', 'booking-other'), bookingData('cliente-ajeno'));
  });

  const db = testEnv.authenticatedContext('cliente-unico').firestore();
  await assertFails(getDoc(doc(db, 'bookings', 'booking-own')));
  await assertFails(getDocs(query(
    collection(db, 'bookings'), where('userId', '==', 'cliente-unico')
  )));
  await assertFails(getDoc(doc(db, 'bookings', 'booking-other')));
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
  await assertSucceeds(getDoc(doc(db, 'slots', '2030-01-10_0800')));
  await assertSucceeds(setDoc(doc(db, 'technicians', 'tech-1'), {
    name: 'Técnico de prueba', active: true
  }));
});

test('solo administración puede crear o quitar excepciones de agenda', async () => {
  const clientDb = testEnv.authenticatedContext('cliente-1').firestore();
  const adminDb = testEnv.authenticatedContext('admin-1').firestore();
  const exception = {
    date: '2030-01-12',
    block: '0800',
    start: '08:00',
    end: '11:00',
    reason: 'Mantenimiento interno',
    active: true,
    createdBy: 'admin-1'
  };
  await assertFails(setDoc(doc(clientDb, 'scheduleExceptions', '2030-01-12_0800'), exception));
  await assertSucceeds(setDoc(doc(adminDb, 'scheduleExceptions', '2030-01-12_0800'), exception));
});

test('cliente no puede leer técnicos ni excepciones internas de agenda', async () => {
  const clientDb = testEnv.authenticatedContext('cliente-1').firestore();
  const adminDb = testEnv.authenticatedContext('admin-1').firestore();

  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'technicians', 'tech-private'), {
      name: 'Técnico privado', active: true
    });
    await setDoc(doc(context.firestore(), 'scheduleExceptions', '2030-01-12_0800'), {
      date: '2030-01-12', block: '0800', reason: 'Vacaciones internas', active: true
    });
  });

  await assertFails(getDoc(doc(clientDb, 'technicians', 'tech-private')));
  await assertFails(getDoc(doc(clientDb, 'scheduleExceptions', '2030-01-12_0800')));
  await assertSucceeds(getDoc(doc(adminDb, 'technicians', 'tech-private')));
  await assertSucceeds(getDoc(doc(adminDb, 'scheduleExceptions', '2030-01-12_0800')));
});

test('los clientes no acceden a locks y administración no puede crearlos ni modificarlos directamente', async () => {
  const clientDb = testEnv.authenticatedContext('cliente-1').firestore();
  const adminDb = testEnv.authenticatedContext('admin-1').firestore();
  const lock = doc(adminDb, 'programmedLocks', '2030-01-12_1030');
  await assertFails(getDoc(doc(clientDb, 'programmedLocks', '2030-01-12_1030')));
  await assertFails(setDoc(doc(clientDb, 'programmedLocks', '2030-01-12_1100'), { bookingId: 'forged-booking', date: '2030-01-12', time: '11:00' }));
  await assertSucceeds(getDoc(lock));
  await assertFails(setDoc(doc(adminDb, 'programmedLocks', '2030-01-12_1100'), { bookingId: 'programmed-1', date: '2030-01-12', time: '11:00' }));
  await assertFails(updateDoc(lock, { time: '11:00' }));
  await assertFails(deleteDoc(lock));
  const batch = writeBatch(adminDb);
  batch.update(doc(adminDb, 'bookings', 'programmed-1'), { status: 'Cancelada' });
  batch.delete(lock);
  await assertSucceeds(batch.commit());
});

test('administración no puede cambiar directamente la fecha ni hora confirmada', async () => {
  const adminDb = testEnv.authenticatedContext('admin-1').firestore();
  const booking = doc(adminDb, 'bookings', 'programmed-1');
  await assertFails(updateDoc(booking, { confirmedDate: '2030-01-13' }));
  await assertFails(updateDoc(booking, { confirmedTime: '11:00' }));
  await assertFails(updateDoc(booking, { coordinatedAt: 'manual' }));
  await assertSucceeds(updateDoc(booking, { operationalStatus: 'En camino' }));
});

test('solo administración puede crear, modificar o eliminar servicios del catálogo', async () => {
  const clientDb = testEnv.authenticatedContext('cliente-1').firestore();
  const adminDb = testEnv.authenticatedContext('admin-1').firestore();
  const service = doc(clientDb, 'services', 'service-1');

  await assertSucceeds(getDoc(service));
  await assertFails(updateDoc(service, { price: 250 }));
  await assertFails(deleteDoc(service));
  await assertSucceeds(updateDoc(doc(adminDb, 'services', 'service-1'), { price: 250 }));
  await assertSucceeds(setDoc(doc(adminDb, 'services', 'service-2'), {
    name: 'Instalación', price: 500, scheduleType: 'Programado', active: true
  }));
  await assertSucceeds(deleteDoc(doc(adminDb, 'services', 'service-2')));
});
