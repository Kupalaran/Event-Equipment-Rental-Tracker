import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { rentalEvents } from './events.js';
import { peso } from '../utils/codes.js';

// Email notices through the Resend API (free tier). When RESEND_API_KEY is not set the
// email is written to logs/outbox.log instead, so the feature can be demonstrated
// without sending real mail (status "Inactive" on the architecture page).

export const emailMode = () => (config.resendApiKey ? 'resend' : 'outbox-log');

/** Appends to the outbox log using the callback form of fs.appendFile (Node callback API). */
function writeToOutbox(message) {
  return new Promise((resolve, reject) => {
    fs.mkdir(config.logDir, { recursive: true }, (mkdirError) => {
      if (mkdirError) return reject(mkdirError);
      const entry = `[${new Date().toISOString()}] TO: ${message.to}\nSUBJECT: ${message.subject}\n${message.text}\n---\n`;
      fs.appendFile(path.join(config.logDir, 'outbox.log'), entry, (error) => {
        if (error) reject(error);
        else resolve({ delivered: false, mode: 'outbox-log' });
      });
    });
  });
}

export async function sendEmail({ to, subject, text, bypassTestGuard = false }) {
  if (config.isTest && !bypassTestGuard) return { delivered: false, mode: 'test' };
  if (!config.resendApiKey) return writeToOutbox({ to, subject, text });

  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.emailFrom, to: [to], subject, text }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError' ? 'Email service timed out' : 'Email service is unreachable', {
      cause: error,
    });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message ? `Resend error (${response.status}): ${data.message}` : `Email API returned ${response.status}`);
  }
  return { delivered: true, mode: 'resend', id: data.id ?? null };
}

/** Builds a ready-to-send customer email notice for a rental based on its current status and balance. */
export function buildRentalNotice(rental) {
  const b = rental.balance ?? {};
  const lines = [`Hi ${rental.customer_name},`, ''];

  if (rental.overdue) {
    lines.push(
      `Reminder: Your equipment rental ${rental.code} for "${rental.event_name}" was due back on ${rental.end_date} and is currently ${rental.late_days} day(s) overdue.`,
      `A late penalty of ${peso(rental.penalty_total)} (₱100/day) currently applies.`,
    );
  } else if (rental.status === 'reserved') {
    lines.push(
      `Your equipment reservation ${rental.code} for "${rental.event_name}" (${rental.start_date} to ${rental.end_date}) at ${rental.venue} is confirmed.`,
      b.depositPaid
        ? `Your deposit of ${peso(rental.deposit_required)} has been received.`
        : `Deposit required before release: ${peso(b.depositRemaining ?? rental.deposit_required)}.`,
    );
  } else if (rental.status === 'released') {
    lines.push(
      `Your equipment for ${rental.code} ("${rental.event_name}") is currently out with you and due back on ${rental.end_date}.`,
    );
  } else if (rental.status === 'returned') {
    lines.push(`Thank you for returning the equipment for ${rental.code} ("${rental.event_name}").`);
    if (rental.damage_total > 0) lines.push(`Damage/missing charges: ${peso(rental.damage_total)}.`);
    if (rental.penalty_total > 0) lines.push(`Late return penalty (${rental.late_days} day(s)): ${peso(rental.penalty_total)}.`);
  } else {
    lines.push(`Update regarding rental ${rental.code} ("${rental.event_name}", status: ${rental.status}).`);
  }

  if (typeof b.balance === 'number' && b.balance > 0 && rental.status !== 'cancelled') {
    lines.push(`Remaining balance due: ${peso(b.balance)}.`);
  }
  lines.push('', 'Thank you,', 'Event Equipment Rental Tracker');

  const subjectPrefix = rental.overdue ? 'Overdue notice' : 'Rental update';
  return {
    subject: `${subjectPrefix}: ${rental.code} — ${rental.event_name}`,
    text: lines.join('\n'),
  };
}

/** Sends without letting a failure reach the caller: email is a side effect, not part of the booking. */
function sendQuietly(message) {
  sendEmail(message).catch((error) => console.warn(`[email] not sent to ${message.to}: ${error.message}`));
}

// Event listeners (callbacks) that turn rental events into customer notices.
rentalEvents.on('rental:created', ({ rental, customer }) => {
  sendQuietly({
    to: customer.email,
    subject: `Booking ${rental.code} received`,
    text:
      `Hi ${customer.name},\n\nWe reserved your equipment for "${rental.event_name}" ` +
      `from ${rental.start_date} to ${rental.end_date}.\nTotal: ${peso(rental.total)}. ` +
      `Deposit due before release: ${peso(rental.deposit_required)}.\n\nThank you!`,
  });
});

rentalEvents.on('rental:status', ({ rental, status }) => {
  if (!rental?.customer_email) return;
  const notice = buildRentalNotice(rental);
  sendQuietly({
    to: rental.customer_email,
    subject: status === 'released' ? `Equipment released for ${rental.code}` : notice.subject,
    text: notice.text,
  });
});

rentalEvents.on('payment:received', ({ rental, customer, payment }) => {
  sendQuietly({
    to: customer.email,
    subject: `Payment received for ${rental.code}`,
    text: `Hi ${customer.name},\n\nWe received ${peso(payment.amount)} (${payment.kind}, ref ${payment.reference}).`,
  });
});

rentalEvents.on('rental:returned', ({ rental, customer, summary }) => {
  const parts = [];
  if (summary.damageTotal > 0) parts.push(`Damage/missing charges: ${peso(summary.damageTotal)}.`);
  if (summary.penaltyTotal > 0) parts.push(`Late return penalty (${summary.lateDays} day(s)): ${peso(summary.penaltyTotal)}.`);
  const details = parts.length > 0 ? parts.join(' ') : 'No damage or late penalty found.';
  sendQuietly({
    to: customer.email,
    subject: `Equipment for ${rental.code} checked in`,
    text: `Hi ${customer.name},\n\nYour rented equipment was checked in. ${details}`,
  });
});
