import { config } from './config.js';
import { createApp } from './app.js';
import { initDb, isEmpty } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { deleteExpiredSessions } from './models/users.js';

// Free hosting plans have no permanent disk, so the SQLite file can be wiped on every
// redeploy. When the database is empty, load the sample data automatically.
initDb();
if (isEmpty()) {
  console.log('Database is empty: loading sample data...');
  const counts = await seedDatabase();
  console.log('Sample data loaded:', counts);
}
deleteExpiredSessions();

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`Event Equipment Rental Tracker running at http://localhost:${config.port} (${config.env})`);
});

// Close cleanly when the platform stops the service.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
