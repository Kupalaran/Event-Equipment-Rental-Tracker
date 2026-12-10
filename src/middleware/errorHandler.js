import { HttpError } from '../utils/httpError.js';

/** 404 for unknown /api routes, in the same JSON format as every other error. */
export function apiNotFound(req, res) {
  res.status(404).json({ error: `No API endpoint for ${req.method} ${req.originalUrl}` });
}

/**
 * Error-handling middleware (4 arguments). Every error ends here and leaves as
 * { "error": "message" } plus optional "details". Unknown errors become a generic 500
 * so stack traces and SQL never reach the browser.
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, next) {
  if (error instanceof HttpError) {
    const body = { error: error.message };
    if (error.details) body.details = error.details;
    return res.status(error.status).json(body);
  }

  // Malformed JSON body from express.json()
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }

  // SQLite constraint errors (e.g. duplicate email or SKU)
  const message = String(error.message ?? '');
  if (message.includes('UNIQUE constraint failed')) {
    const field = message.split('.').pop();
    return res.status(409).json({ error: `That ${field} is already in use` });
  }
  if (message.includes('FOREIGN KEY constraint failed')) {
    return res.status(409).json({ error: 'This record is still linked to other records' });
  }

  console.error('[error]', error);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
}
