import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

/**
 * Custom request logger. It listens for the response's 'finish' event (an EventEmitter
 * callback), then appends one line to logs/access.log with fs.appendFile, a non-blocking
 * Node callback API, so logging never slows down the response.
 */
export function requestLogger(req, res, next) {
  const started = process.hrtime.bigint();

  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const user = req.user ? `${req.user.role}#${req.user.id}` : '-';
    const line = `${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms ${user}\n`;

    if (config.isTest) return;
    if (!config.isProduction) process.stdout.write(line);

    fs.mkdir(config.logDir, { recursive: true }, (mkdirError) => {
      if (mkdirError) return;
      fs.appendFile(path.join(config.logDir, 'access.log'), line, (error) => {
        if (error) console.error('[logger] could not write access.log:', error.message);
      });
    });
  });

  next();
}
