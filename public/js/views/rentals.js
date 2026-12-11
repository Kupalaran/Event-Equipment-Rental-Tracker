import { api } from '../api.js';
import { emptyState, esc, fmtRange, peso, statusBadge } from '../ui.js';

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
  const { rentals } = await api(`/rentals?${new URLSearchParams({ ...(status && { status }), ...(q && { q }) })}`);
  const staff = user.role !== 'customer';

  const filterLinks = FILTERS.map(([value, label]) => {
    const params = new URLSearchParams({ ...(value && { status: value }), ...(q && { q }) });
    return `<a class="btn-sm btn ${value === status ? 'bg-ink-800 text-white' : 'btn-secondary'}" href="#/rentals?${params}" ${value === status ? 'aria-current="true"' : ''}>${label}</a>`;
  }).join('');

  const rows = rentals
    .map((r) => {
      const balance = Math.max(0, r.total + r.damage_total - r.amount_paid);
      return `<tr>
        <td><a class="font-semibold hover:underline" href="#/rentals/${r.id}">${esc(r.event_name)}</a>
          <p class="muted text-xs">${esc(r.code)} · ${r.units} units</p></td>
        ${staff ? `<td>${esc(r.customer_name)}</td>` : ''}
        <td class="whitespace-nowrap">${esc(fmtRange(r.start_date, r.end_date))}</td>
        <td>${statusBadge(r)}</td>
        <td class="text-right whitespace-nowrap">${peso(r.total + r.damage_total)}</td>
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
           <p class="muted mt-2 text-sm">${rentals.length} rental${rentals.length === 1 ? '' : 's'}</p>`
    }`;

  main.querySelector('[data-search]').addEventListener('submit', (event) => {
    event.preventDefault();
    const term = new FormData(event.currentTarget).get('q').trim();
    location.hash = `#/rentals?${new URLSearchParams({ ...(status && { status }), ...(term && { q: term }) })}`;
  });
}
