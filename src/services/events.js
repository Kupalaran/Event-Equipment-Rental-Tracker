import { EventEmitter } from 'node:events';

/**
 * App-wide event bus (Node's built-in EventEmitter).
 * Controllers emit an event after the database is updated; listeners (email notices,
 * activity log) react without slowing down or breaking the HTTP response.
 *
 * Events: 'rental:created', 'rental:status', 'rental:returned', 'payment:received'
 */
export const rentalEvents = new EventEmitter();

// A listener that throws must never crash the server.
rentalEvents.on('error', (error) => {
  console.error('[events] listener error:', error.message);
});
