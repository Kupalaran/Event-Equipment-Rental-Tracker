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

export async function sendEmail({ to, subject, text }) {
  if (config.isTest) return { delivered: false, mode: 'test' };
  if (!config.resendApiKey) return writeToOutbox({ to, subject, text });

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: config.emailFrom, to: [to], subject, text }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Email API returned ${response.status}`);
  return { delivered: true, mode: 'resend' };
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

rentalEvents.on('payment:received', ({ rental, customer, payment }) => {
  sendQuietly({
    to: customer.email,
    subject: `Payment received for ${rental.code}`,
    text: `Hi ${customer.name},\n\nWe received ${peso(payment.amount)} (${payment.kind}, ref ${payment.reference}).`,
  });
});

rentalEvents.on('rental:returned', ({ rental, customer, summary }) => {
  const damage = summary.damageTotal > 0 ? `Damage/missing charges: ${peso(summary.damageTotal)}.` : 'No damage found.';
  sendQuietly({
    to: customer.email,
    subject: `Equipment for ${rental.code} checked in`,
    text: `Hi ${customer.name},\n\nYour rented equipment was checked in. ${damage}`,
  });
});
