import { requireInt } from './validate.js';

/**
 * Parses optional ?page= and ?limit= query parameters.
 * When neither is supplied, `enabled` is false so existing unpaginated callers keep working.
 */
export function parsePagination(query = {}, { defaultLimit = 12, maxLimit = 100 } = {}) {
  const hasPage = query.page !== undefined && query.page !== '';
  const hasLimit = query.limit !== undefined && query.limit !== '';
  if (!hasPage && !hasLimit) return { enabled: false, page: 1, limit: defaultLimit, offset: 0 };

  const page = hasPage ? requireInt(query.page, 'page', { min: 1, max: 10_000 }) : 1;
  const limit = hasLimit ? requireInt(query.limit, 'limit', { min: 1, max: maxLimit }) : defaultLimit;
  return { enabled: true, page, limit, offset: (page - 1) * limit };
}

export function paginationMeta({ page, limit, total }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  return {
    page: safePage,
    limit,
    total,
    totalPages,
    hasPrev: safePage > 1,
    hasNext: safePage < totalPages,
  };
}
