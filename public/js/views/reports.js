import { api } from '../api.js';
import { addDays, esc, fmtRange, peso, todayISO } from '../ui.js';

export async function render({ main, query }) {
  const today = todayISO();
  const from = query.from || addDays(today, -29);
  const to = query.to || today;
  const { report } = await api(`/reports/utilization?${new URLSearchParams({ from, to })}`);

  const bar = (pct) => `<div class="h-2 w-full rounded-sm bg-alu-200 dark:bg-ink-700" aria-hidden="true">
      <div class="h-2 rounded-sm ${pct >= 60 ? 'bg-go' : pct >= 20 ? 'bg-signal' : 'bg-alu-500'}" style="width:${Math.min(100, pct)}%"></div></div>`;

  main.innerHTML = `
    <h1 class="text-4xl">Utilization report</h1>
    <p class="muted">How much of each item's capacity was out on rentals, ${esc(fmtRange(report.from, report.to))} (${report.periodDays} days).</p>
    <form class="panel mt-5 flex flex-wrap items-end gap-3 p-4" data-period>
      <div><label class="field-label" for="r-from">From</label><input class="input" type="date" id="r-from" name="from" value="${esc(from)}" required></div>
      <div><label class="field-label" for="r-to">To</label><input class="input" type="date" id="r-to" name="to" value="${esc(to)}" required></div>
      <button class="btn-primary">Update report</button>
      <a class="btn-secondary" href="/api/reports/utilization?${new URLSearchParams({ from, to, format: 'xlsx' })}" download>Download Excel (.xlsx)</a>
      <a class="btn-secondary" href="/api/reports/utilization?${new URLSearchParams({ from, to, format: 'csv' })}" download>Download CSV</a>
    </form>

    <dl class="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-alu-300 bg-alu-300 sm:grid-cols-3 dark:border-ink-700 dark:bg-ink-700">
      <div class="bg-white px-4 py-3 dark:bg-ink-800"><dt class="muted text-sm">Average item utilization</dt><dd class="font-cond text-3xl font-semibold">${report.totals.utilizationPct}%</dd></div>
      <div class="bg-white px-4 py-3 dark:bg-ink-800"><dt class="muted text-sm">Rental revenue</dt><dd class="font-cond text-3xl font-semibold">${peso(report.totals.revenue)}</dd></div>
      <div class="col-span-2 bg-white px-4 py-3 sm:col-span-1 dark:bg-ink-800"><dt class="muted text-sm">Never rented in this period</dt><dd class="font-cond text-3xl font-semibold">${report.idle.length} items</dd></div>
    </dl>

    <div class="mt-6 grid gap-6 xl:grid-cols-[1fr_20rem]">
      <section class="panel overflow-x-auto" aria-labelledby="items-h">
        <h2 id="items-h" class="px-4 pt-4 text-2xl">By item</h2>
        <table class="table mt-2"><thead><tr><th>Item</th><th class="text-right">Owned</th><th class="text-right">Bookings</th>
          <th class="text-right">Unit-days</th><th class="w-40">Utilization</th><th class="text-right">Revenue</th></tr></thead><tbody>
          ${report.rows
            .map(
              (r) => `<tr><td>${esc(r.name)}<p class="muted text-xs">${esc(r.sku)} · ${esc(r.category)}</p></td>
              <td class="text-right">${r.unitsOwned}</td><td class="text-right">${r.bookings}</td>
              <td class="text-right">${r.unitDays} / ${r.capacityUnitDays}</td>
              <td><span class="text-sm font-semibold">${r.utilizationPct}%</span>${bar(r.utilizationPct)}</td>
              <td class="text-right whitespace-nowrap">${peso(r.revenue)}</td></tr>`,
            )
            .join('')}</tbody></table>
      </section>
      <section class="panel self-start p-4" aria-labelledby="cat-h">
        <h2 id="cat-h" class="text-2xl">By category</h2>
        <ul class="mt-3 space-y-3">${report.categories
          .map(
            (c) => `<li><div class="flex justify-between text-sm"><span class="font-semibold">${esc(c.category)}</span><span>${c.utilizationPct}%</span></div>
            ${bar(c.utilizationPct)}<p class="muted mt-0.5 text-xs">${peso(c.revenue)}</p></li>`,
          )
          .join('')}</ul>
        ${report.idle.length ? `<h3 class="mt-5 text-lg">Idle items</h3><p class="muted text-sm">${report.idle.map(esc).join(', ')}</p>` : ''}
      </section>
    </div>`;

  main.querySelector('[data-period]').addEventListener('submit', (event) => {
    event.preventDefault();
    location.hash = `#/reports?${new URLSearchParams(new FormData(event.currentTarget))}`;
  });
}
