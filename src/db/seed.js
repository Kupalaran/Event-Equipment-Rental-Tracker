import { pathToFileURL } from 'node:url';
import { config, VALID_ID_TYPES } from '../config.js';
import { getDb, initDb, closeDb } from './index.js';
import { hashPassword } from '../services/auth.js';
import { createRental, checkInRental } from '../services/rentalService.js';
import { getHolidaysInRange } from '../services/holidays.js';
import { createEquipment } from '../models/equipment.js';
import { assignUnitsForRental, createEquipmentUnit } from '../models/equipmentUnits.js';
import { createUser } from '../models/users.js';
import { insertPayment } from '../models/payments.js';
import { setRentalStatus } from '../models/rentals.js';
import { addDays, todayISO } from '../utils/dates.js';
import { randomCode, round2 } from '../utils/codes.js';

// Sample data: made-up names and @example.com addresses only. Every password is hashed.
// Test logins (see README): owner01@example.com / staff01@example.com / customer01@example.com
export const SAMPLE_PASSWORD = 'Rental2026!';

const FIRST = ['Andrea', 'Benjie', 'Carmela', 'Dindo', 'Elena', 'Ferdie', 'Grace', 'Herminio', 'Isabel', 'Jojo',
  'Kristine', 'Leandro', 'Marites', 'Nonoy', 'Olivia', 'Paolo', 'Queenie', 'Rommel', 'Sheila', 'Tonyo',
  'Ursula', 'Virgilio', 'Wena', 'Xander', 'Yolanda', 'Zaldy'];
const LAST = ['Abalos', 'Bautista', 'Castillo', 'Dela Cruz', 'Estrada', 'Fernandez', 'Galang', 'Hernandez', 'Ilagan',
  'Jimenez', 'Katigbak', 'Lopez', 'Manalo', 'Navarro', 'Ocampo', 'Pascual', 'Quiambao', 'Reyes', 'Santos',
  'Tolentino', 'Umali', 'Villanueva', 'Yap', 'Zamora'];

export const SAMPLE_EQUIPMENT = [
  ['SND-LA12', 'Line array speaker 12"', 'Sound', 'Powered line array top, sold and rented in pairs', 2500, 85000, 8],
  ['SND-SUB18', 'Subwoofer 18"', 'Sound', 'Powered 18-inch subwoofer, 1600 W', 1800, 60000, 8],
  ['SND-MON12', 'Stage monitor 12"', 'Sound', 'Wedge monitor for performers', 900, 28000, 10],
  ['SND-MIX32', 'Digital mixer 32-channel', 'Sound', '32-channel digital console with stage box', 3500, 180000, 2],
  ['SND-MIX16', 'Analog mixer 16-channel', 'Sound', 'Compact 16-channel mixer for small events', 1200, 35000, 3],
  ['SND-MICW', 'Wireless handheld mic', 'Sound', 'UHF wireless handheld microphone with receiver', 600, 15000, 16],
  ['SND-MICL', 'Wireless lapel mic', 'Sound', 'Lavalier mic with bodypack, for hosts and speakers', 650, 16000, 8],
  ['SND-KAR', 'Karaoke system', 'Sound', 'Karaoke player with 2 mics and song book', 1500, 30000, 4],
  ['DJ-CTRL4', 'DJ controller 4-deck', 'DJ', '4-deck controller with laptop stand', 2000, 70000, 2],
  ['LGT-PAR', 'LED par light', 'Lighting', 'RGBW LED par can, DMX', 350, 6500, 24],
  ['LGT-BEAM', 'Moving head beam 230', 'Lighting', '7R moving head beam light', 1500, 45000, 8],
  ['LGT-FOG', 'Fog machine 1500 W', 'Lighting', 'With 1 L fog fluid', 700, 12000, 4],
  ['LGT-CTRL', 'DMX lighting console', 'Lighting', '192-channel DMX controller', 800, 15000, 3],
  ['STG-TRS2', 'Truss segment 2 m', 'Staging', 'Aluminum box truss, 2 meters', 400, 9000, 20],
  ['STG-PLT', 'Stage platform 4x8 ft', 'Staging', 'Modular stage deck with legs', 750, 14000, 16],
  ['VID-PROJ', 'Projector 5000 lumens', 'Video', 'Full HD projector with HDMI kit', 2200, 75000, 4],
  ['VID-SCR', 'Projector screen 120"', 'Video', 'Tripod/fast-fold screen', 800, 12000, 4],
  ['VID-LED', 'LED wall panel 50x50', 'Video', 'P3.9 indoor LED panel with frame', 1200, 40000, 24],
  ['PWR-GEN5', 'Generator 5 kVA', 'Power', 'Silent diesel generator, fuel not included', 3000, 120000, 3],
  ['PWR-DIST', 'Power distribution box', 'Power', '32 A distro with breakers', 600, 18000, 4],
  ['PWR-XLR', 'XLR cable 50 ft', 'Power', 'Microphone/signal cable', 80, 900, 40],
  ['FRN-CHR', 'Monobloc chair', 'Furniture', 'White plastic chair', 15, 450, 300],
  ['FRN-TBL', 'Round table 60"', 'Furniture', 'Seats 8 to 10, with cover', 150, 4500, 40],
  ['TNT-1010', 'Tent 10x10 ft', 'Tents', 'Pop-up canopy tent', 900, 15000, 10],
];

const VENUES = ['Dagupan City Plaza', 'Lingayen Capitol Grounds', 'Urdaneta Cultural Center', 'Alaminos Covered Court',
  'San Carlos Gymnasium', 'Calasiao Events Place', 'Mangaldan Town Hall', 'Binmaley Beach Resort', 'Bayambang Multi-Purpose Hall',
  'Manaoag Pilgrim Center Hall', 'Malasiqui Function Room', 'Rosales Garden Pavilion'];
const EVENTS = ['Wedding reception', 'Debut party', 'Barangay fiesta concert', 'Corporate year-end party', 'School foundation day',
  'Christmas party', 'Battle of the bands', 'Church anniversary', 'Product launch', 'Reunion dinner', 'Graduation ball',
  'Town fiesta disco', 'Seminar and workshop', 'Birthday party', 'Basketball league opening'];

/** Small seeded random generator, so `npm run seed` always builds the same sample data. */
function createRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
  };
}

export function resetDatabase() {
  const db = getDb();
  db.exec(`
    DELETE FROM equipment_units; DELETE FROM return_checks; DELETE FROM payments; DELETE FROM rental_items; DELETE FROM rentals;
    DELETE FROM sessions; DELETE FROM equipment; DELETE FROM users;
    DELETE FROM sqlite_sequence;
  `);
}

async function seedUsers(random) {
  const people = [];
  const roles = [
    ['owner', 20],
    ['staff', 20],
    ['customer', 25],
  ];
  let seq = 1;
  for (const [role, count] of roles) {
    for (let i = 1; i <= count; i++) {
      const first = FIRST[(i * 7 + role.length) % FIRST.length];
      const last = LAST[(i * 5 + role.length * 3) % LAST.length];
      const idType = VALID_ID_TYPES[(seq - 1) % VALID_ID_TYPES.length];
      people.push({
        userCode: `USR-${String(seq++).padStart(4, '0')}`,
        name: `${first} ${last}`,
        email: `${role}${String(i).padStart(2, '0')}@example.com`,
        phone: `0917-555-${String(random.int(1000, 9999))}`,
        idType,
        idNumber: `ID-${String(2026000 + seq).padStart(7, '0')}`,
        termsAcceptedAt: '2026-11-01T08:00:00.000Z',
        role,
      });
    }
  }
  // Hash in parallel: scrypt runs on libuv's thread pool, so this does not block the event loop.
  const hashes = await Promise.all(people.map(() => hashPassword(SAMPLE_PASSWORD)));
  return people.map((person, index) => createUser({ ...person, passwordHash: hashes[index] }));
}

function seedEquipmentUnits(equipment) {
  let gpsSeq = 1;
  const gpsCategories = new Set(['Sound', 'DJ', 'Video', 'Power', 'Lighting']);
  for (const item of equipment) {
    // Bulk consumables/furniture (chairs, cables, tables) get 4 tagged sample bundles; gear gets up to 6 serialized units.
    const unitCount = item.quantity_total > 24 ? 4 : Math.min(item.quantity_total, 6);
    const hasGps = gpsCategories.has(item.category);
    for (let idx = 1; idx <= unitCount; idx++) {
      const suffix = String(idx).padStart(3, '0');
      const gpsTrackerId = hasGps && idx <= 3 ? `GPS-${String(gpsSeq++).padStart(3, '0')}` : null;
      createEquipmentUnit({
        equipmentId: item.id,
        unitCode: `AST-${item.sku}-${suffix}`,
        stickerCode: `STK-${item.sku.replaceAll('-', '')}-${suffix}`,
        gpsTrackerId,
        gpsStatus: gpsTrackerId ? 'standby' : 'none',
        gpsLastLocation: gpsTrackerId ? 'Shop Warehouse (Dagupan)' : null,
        gpsLat: gpsTrackerId ? 16.0433 : null,
        gpsLng: gpsTrackerId ? 120.3333 : null,
      });
    }
  }
}

/**
 * Loads sample data. Returns counts per table.
 * Options: today (YYYY-MM-DD), holidays (skip the API call, used by tests).
 */
export async function seedDatabase({ today = todayISO(), holidays } = {}) {
  const random = createRandom(20261208);
  const users = await seedUsers(random);
  const owner = users.find((u) => u.role === 'owner');
  const staff = users.filter((u) => u.role === 'staff');
  const customers = users.filter((u) => u.role === 'customer');

  const equipment = SAMPLE_EQUIPMENT.map(([sku, name, category, description, dailyRate, replacementCost, quantityTotal]) =>
    createEquipment({ sku, name, category, description, dailyRate, replacementCost, quantityTotal }),
  );
  seedEquipmentUnits(equipment);

  const firstDay = addDays(today, -80);
  const lastDay = addDays(today, 60);
  let holidayList = holidays;
  if (!holidayList) {
    holidayList = config.isTest ? [] : (await getHolidaysInRange(firstDay, lastDay)).holidays;
  }

  // Plan: 24 past rentals (returned, 2 cancelled), 5 current (2 overdue), 11 upcoming (2 cancelled).
  const plans = [];
  for (let i = 0; i < 24; i++) plans.push({ offset: -78 + i * 3, kind: i === 6 || i === 15 ? 'cancelled' : 'past' });
  plans.push({ offset: -6, length: 3, kind: 'overdue' }, { offset: -4, length: 2, kind: 'overdue' });
  plans.push({ offset: -1, length: 3, kind: 'current' }, { offset: 0, length: 2, kind: 'current' }, { offset: -2, length: 4, kind: 'current' });
  for (let i = 0; i < 11; i++) plans.push({ offset: 3 + i * 5, kind: i === 4 || i === 8 ? 'cancelled' : 'future' });

  let created = 0;
  for (const [index, plan] of plans.entries()) {
    const length = plan.length ?? random.int(1, 3);
    const startDate = addDays(today, plan.offset);
    const endDate = addDays(startDate, length - 1);
    const customer = customers[index % customers.length];
    const clerk = random.pick(staff);

    // 1 to 4 different items; small quantities so most bookings fit
    const items = [];
    const lineCount = random.int(1, 4);
    while (items.length < lineCount) {
      const item = random.pick(equipment);
      if (items.some((i) => i.equipmentId === item.id)) continue;
      const max = item.quantity_total >= 100 ? 120 : Math.max(1, Math.floor(item.quantity_total / 3));
      items.push({ equipmentId: item.id, quantity: random.int(1, max) });
    }

    let rental;
    try {
      ({ rental } = await createRental(
        {
          customerId: customer.id,
          eventName: `${random.pick(EVENTS)} - ${customer.name.split(' ')[1]}`,
          venue: random.pick(VENUES),
          startDate,
          endDate,
          notes: index % 4 === 0 ? 'Delivery and setup requested' : null,
          items,
        },
        { createdBy: clerk.id, holidays: holidayList, today, allowPast: true },
      ));
    } catch {
      continue; // not enough stock for this random combination; skip it
    }
    created++;

    const bookedOn = addDays(startDate, -random.int(5, 20));
    const deposit = (method, when) =>
      insertPayment({
        rentalId: rental.id,
        kind: 'deposit',
        method,
        amount: rental.deposit_required,
        reference: randomCode('OR'),
        receivedBy: clerk.id,
        createdAt: `${when} 10:15:00`,
        paidAt: `${when}T02:15:00.000Z`,
      });

    const db = getDb();
    db.prepare('UPDATE rentals SET created_at = ? WHERE id = ?').run(`${bookedOn} 09:00:00`, rental.id);

    if (plan.kind === 'cancelled') {
      setRentalStatus(rental.id, 'cancelled');
      continue;
    }
    if (plan.kind === 'future') {
      if (index % 2 === 0) deposit(random.pick(['cash', 'gcash', 'bank']), bookedOn);
      continue;
    }

    // Past, current and overdue rentals: deposit paid, equipment released
    deposit(random.pick(['cash', 'gcash']), bookedOn);
    setRentalStatus(rental.id, 'released');
    db.prepare('UPDATE rentals SET released_at = ? WHERE id = ?').run(`${startDate} 07:30:00`, rental.id);
    if (plan.kind !== 'past') {
      assignUnitsForRental(rental.id, rental.items, rental.venue);
      continue;
    }

    // Return checklist: about 1 in 4 returns has a damaged or missing unit; some returned 1-2 days late
    const lines = rental.items.map((item, lineIndex) => {
      const hasDamage = index % 4 === 1 && lineIndex === 0;
      const damaged = hasDamage && item.quantity > 0 ? 1 : 0;
      const missing = index % 8 === 5 && lineIndex === 0 && item.quantity > damaged ? 1 : 0;
      return {
        rentalItemId: item.id,
        returnedGood: item.quantity - damaged - missing,
        damaged,
        missing,
        notes: damaged ? 'Cracked grille / dented corner' : missing ? 'Not returned by client' : '',
      };
    });
    const lateOffset = index % 6 === 2 ? 1 : index % 9 === 0 ? 2 : 0;
    const returnDay = addDays(endDate, lateOffset);
    const { rental: returned } = checkInRental(rental.id, lines, clerk.id, { returnDate: returnDay });
    db.prepare('UPDATE rentals SET returned_at = ? WHERE id = ?').run(`${returnDay} 16:00:00`, rental.id);

    // Most customers settle the balance on return; a few still owe money
    if (index % 5 !== 3 && returned.balance.balance > 0) {
      insertPayment({
        rentalId: rental.id,
        kind: returned.penalty_total > 0 ? 'penalty' : returned.damage_total > 0 ? 'damage' : 'balance',
        method: random.pick(['cash', 'gcash', 'bank']),
        amount: returned.balance.balance,
        reference: randomCode('OR'),
        receivedBy: clerk.id,
        createdAt: `${returnDay} 16:30:00`,
        paidAt: `${returnDay}T08:30:00.000Z`,
      });
    }
  }

  // Repairs done: put most damaged units back in service, keep a few out for realism
  getDb().prepare('UPDATE equipment SET quantity_unavailable = MIN(quantity_unavailable, 1)').run();

  const count = (table) => getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  return {
    owners: users.filter((u) => u.role === 'owner').length,
    staff: staff.length,
    customers: customers.length,
    equipment: count('equipment'),
    rentals: created,
    rentalItems: count('rental_items'),
    payments: count('payments'),
    returnChecks: count('return_checks'),
    ownerLogin: owner.email,
    totalCollected: round2(getDb().prepare("SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE status='paid'").get().s),
  };
}

// `npm run seed` (node src/db/seed.js): wipe and reload the sample data.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  initDb();
  resetDatabase();
  const counts = await seedDatabase();
  console.table(counts);
  console.log(`All sample accounts use the password: ${SAMPLE_PASSWORD}`);
  closeDb();
}
