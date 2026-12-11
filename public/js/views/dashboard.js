import { api } from '../api.js';
import { addDays, emptyState, esc, fmtDate, fmtRange, peso, statusBadge, todayISO } from '../ui.js';

const DAYS_BACK = 3;
const DAYS_AHEAD = 14;

/** "On the road" timeline: each booking is a strip of gaffer tape across the days it is out. */
function timeline(rentals, today) {
  const from = addDays(today, -DAYS_BACK);
  const to = addDays(today, DAYS_AHEAD);
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const total = days.length;
  const rows = rentals
    .filter((r) => r.status !== 'cancelled' && r.end_date >= from && r.start_date <= to)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .slice(0, 14);

  if (rows.length === 0) return emptyState('Nothing is booked in the next two weeks.', '<a class="btn-primary mt-4" href="#/rentals/new">New booking</a>');

  const dayIndex = (d) => days.indexOf(d < from ? from : d > to ? to : d);
  const header = days
    .map((d) => {
      const date = new Date(`${d}T00:00:00Z`);
      const isToday = d === today;
      const weekend = [0, 6].includes(date.getUTCDay());
      return `<div class="text-center text-[11px] leading-tight ${isToday ? 'font-bold text-tape-dark' : weekend ? 'muted' : ''}">
        ${date.toLocaleDateString('en-PH', { weekday: 'narrow', timeZone: 'UTC' })}<br>${date.getUTCDate()}</div>`;
    })
    .join('');

  const todayLeft = ((dayIndex(today) + 0.5) / total) * 100;
  const strips = rows
    .map((r) => {
      const left = (dayIndex(r.start_date) / total) * 100;
      // Overdue gear is still out, so its strip runs up to today.
      const lastDay = r.overdue && r.end_date < today ? today : r.end_date;
      const width = ((dayIndex(lastDay) - dayIndex(r.start_date) + 1) / total) * 100;
      const kind = r.overdue ? 'tape-overdue' : r.status === 'reserved' ? 'tape-reserved' : '';
      const label = `${r.code}: ${r.event_name}, ${fmtRange(r.start_date, r.end_date)}${r.overdue ? ', overdue' : ''}`;
      return `<li class="relative h-8">
        <a href="#/rentals/${r.id}" class="tape ${kind}" style="left:${left}%;width:calc(${width}% - 2px)" title="${esc(label)}" aria-label="${esc(label)}">
          ${esc(r.event_name)}</a></li>`;
    })
    .join('');

  return `
    <div class="panel overflow-x-auto p-4">
      <div class="min-w-[640px]">
        <div class="grid gap-px" style="grid-template-columns:repeat(${total},1fr)">${header}</div>
        <div class="relative mt-2">
          <div class="pointer-events-none absolute inset-y-0 w-px bg-tape-dark" style="left:${todayLeft}%" aria-hidden="true"></div>
          <ul class="space-y-1">${strips}</ul>
        </div>
      </div>
      <p class="muted mt-3 text-xs">
        <span class="mr-3 inline-block h-3 w-6 bg-tape align-middle"></span>Out with customer
        <span class="mx-3 inline-block h-3 w-6 bg-tape/45 align-middle"></span>Reserved
        <span class="mx-3 inline-block h-3 w-6 bg-stop align-middle"></span>Overdue
      </p>
    </div>`;
}

function rentalList(rentals, emptyText) {
  if (rentals.length === 0) return `<p class="muted py-3 text-sm">${esc(emptyText)}</p>`;
  return `<ul class="divide-y divide-alu-200 dark:divide-ink-700">${rentals
    .map(
      (r) => `<li class="flex items-start justify-between gap-3 py-2.5">
        <div class="min-w-0"><a class="font-semibold hover:underline" href="#/rentals/${r.id}">${esc(r.event_name)}</a>
          <p class="muted truncate text-sm">${esc(r.customer_name)} · ${esc(fmtRange(r.start_date, r.end_date))}</p></div>
        <div class="shrink-0 text-right">${statusBadge(r)}
          ${r.status === 'reserved' && r.amount_paid < r.deposit_required ? `<p class="mt-1 text-xs text-warn">Deposit ${peso(r.deposit_required - r.amount_paid)} due</p>` : ''}
        </div></li>`,
    )
    .join('')}</ul>`;
}

export async function render({ main, user }) {
  const today = todayISO();
  const staff = user.role !== 'customer';
  const [{ rentals }, summary] = await Promise.all([
    api(`/rentals?from=${addDays(today, -30)}&to=${addDays(today, 60)}`),
    staff ? api('/reports/summary') : Promise.resolve(null),
  ]);

  const goingOut = rentals
    .filter((r) => r.status === 'reserved' && r.start_date >= today && r.start_date <= addDays(today, 7))
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const dueBack = rentals
    .filter((r) => r.status === 'released' && r.end_date <= addDays(today, 2))
    .sort((a, b) => a.end_date.localeCompare(b.end_date));

  const counters = staff
    ? `<dl class="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-alu-300 bg-alu-300 sm:grid-cols-4 dark:border-ink-700 dark:bg-ink-700">
        ${[
          ['Out with customers', summary.rentals.released ?? 0],
          ['Overdue returns', summary.rentals.overdue],
          ['Going out this week', summary.rentals.startingSoon],
          ['Collected to date', peso(summary.payments.collected)],
        ]
          .map(
            ([label, value]) => `<div class="bg-white px-4 py-3 dark:bg-ink-800"><dt class="muted text-sm">${label}</dt>
              <dd class="font-cond text-3xl font-semibold">${value}</dd></div>`,
          )
          .join('')}
      </dl>`
    : '';

  main.innerHTML = `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-4xl">${staff ? 'Today at the shop' : `Hi, ${esc(user.name.split(' ')[0])}`}</h1>
        <p class="muted">${esc(fmtDate(today))}${staff && summary.equipment.outOfService ? ` · ${summary.equipment.outOfService} units out of service` : ''}</p>
      </div>
      <a class="btn-primary" href="#/rentals/new">New booking</a>
    </div>
    ${counters}
    <section class="mt-8" aria-labelledby="road-title">
      <h2 id="road-title" class="mb-3 text-2xl">On the road, next two weeks</h2>
      ${timeline(rentals, today)}
    </section>
    <div class="mt-8 grid gap-6 lg:grid-cols-2">
      <section class="panel p-4" aria-labelledby="out-title">
        <h2 id="out-title" class="text-xl">Going out in the next 7 days</h2>
        ${rentalList(goingOut, 'No pickups or deliveries in the next 7 days.')}
      </section>
      <section class="panel p-4" aria-labelledby="back-title">
        <h2 id="back-title" class="text-xl">Due back</h2>
        ${rentalList(dueBack, 'Nothing is due back in the next 2 days.')}
      </section>
    </div>`;
}
