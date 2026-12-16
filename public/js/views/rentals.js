import { api } from '../api.js';
import { emptyState, esc, fmtRange, paginationBar, peso, statusBadge } from '../ui.js';

const FILTERS = [
  ['', 'All'],
  ['reserved', 'Reserved'],
  ['released', 'Out'],
  ['overdue', 'Overdue'],
  ['returned', 'Returned'],
  ['cancelled', 'Cancelled'],
];

export async function render({ main, user, query }) {
  const status = query.status ?? '';
  const q = query.q ?? '';
  const page = Math.max(1, Number(query.page) || 1);
  const { rentals, pagination } = await api(
    `/rentals?${new URLSearchParams({ ...(status && { status }), ...(q && { q }), page: String(page), limit: '10' })}`,
  );
  const staff = user.role !== 'customer';
  const pageHref = (p) => `#/rentals?${new URLSearchParams({ ...(status && { status }), ...(q && { q }), page: String(p) })}`;

  const filterLinks = FILTERS.map(([value, label]) => {
    const params = new URLSearchParams({ ...(value && { status: value }), ...(q && { q }) });
    return `<a class="btn-sm btn ${value === status ? 'bg-ink-800 text-white' : 'btn-secondary'}" href="#/rentals?${params}" ${value === status ? 'aria-current="true"' : ''}>${label}</a>`;
  }).join('');

  const rows = rentals
    .map((r) => {
      const grandTotal = r.total + r.damage_total + (r.penalty_total ?? 0);
      const balance = Math.max(0, grandTotal - r.amount_paid);
      return `<tr>
        <td><a class="font-semibold hover:underline" href="#/rentals/${r.id}">${esc(r.event_name)}</a>
          <p class="muted text-xs">${esc(r.code)} · ${r.units} units</p></td>
        ${staff ? `<td>${esc(r.customer_name)}</td>` : ''}
        <td class="whitespace-nowrap">${esc(fmtRange(r.start_date, r.end_date))}</td>
        <td>${statusBadge(r)}${r.penalty_total > 0 ? `<p class="mt-0.5 text-xs text-stop">${r.late_days}d late (+${peso(r.penalty_total)})</p>` : ''}</td>
        <td class="text-right whitespace-nowrap">${peso(grandTotal)}</td>
        <td class="text-right whitespace-nowrap ${balance > 0 && r.status !== 'cancelled' ? 'font-semibold' : 'muted'}">${r.status === 'cancelled' ? '—' : peso(balance)}</td>
      </tr>`;
    })
    .join('');

  main.innerHTML = `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <h1 class="text-4xl">${staff ? 'Rentals' : 'My rentals'}</h1>
      <a class="btn-primary" href="#/rentals/new">New booking</a>
    </div>
    <div class="mt-5 flex flex-wrap items-center gap-2">
      <nav class="flex flex-wrap gap-1" aria-label="Filter by status">${filterLinks}</nav>
      <form class="ml-auto flex gap-2" data-search role="search">
        <label class="sr-only" for="r-q">Search rentals</label>
        <input class="input py-1.5" id="r-q" name="q" value="${esc(q)}" placeholder="Code, event, venue${staff ? ', customer' : ''}">
        <button class="btn-secondary">Search</button>
      </form>
    </div>
    ${
      rentals.length === 0
        ? `<div class="mt-5">${emptyState(q || status ? 'No rentals match this filter.' : 'No bookings yet.', '<a class="btn-primary mt-4" href="#/rentals/new">Book equipment</a>')}</div>`
        : `<div class="panel mt-4 overflow-x-auto"><table class="table">
            <thead><tr><th>Event</th>${staff ? '<th>Customer</th>' : ''}<th>Dates</th><th>Status</th>
              <th class="text-right">Total</th><th class="text-right">Balance</th></tr></thead>
            <tbody>${rows}</tbody></table></div>
           ${paginationBar(pagination, pageHref)}`
    }`;

  main.querySelector('[data-search]').addEventListener('submit', (event) => {
    event.preventDefault();
    const term = new FormData(event.currentTarget).get('q').trim();
    location.hash = `#/rentals?${new URLSearchParams({ ...(status && { status }), ...(term && { q: term }) })}`;
  });
}
