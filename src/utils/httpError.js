/**
 * An Error that carries an HTTP status code. Controllers and services `throw` these,
 * and the error-handling middleware turns them into { "error": "..." } JSON responses.
 */
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    if (details !== undefined) this.details = details;
  }
}

export const badRequest = (message, details) => new HttpError(400, message, details);
export const unauthorized = (message = 'Please sign in first.') => new HttpError(401, message);
export const forbidden = (message = 'You do not have permission to do that.') => new HttpError(403, message);
export const notFound = (message = 'Record not found.') => new HttpError(404, message);
export const conflict = (message, details) => new HttpError(409, message, details);
