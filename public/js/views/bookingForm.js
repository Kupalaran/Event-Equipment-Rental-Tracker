import { api } from '../api.js';
import { addDays, esc, fmtDate, peso, toast, todayISO } from '../ui.js';

/** New booking (#/rentals/new) and edit booking (#/rentals/:id/edit). */
export async function render({ main, user, params, query }) {
  const editId = params[0] ? Number(params[0]) : null;
  const staff = user.role !== 'customer';
  const today = todayISO();

  const existing = editId ? (await api(`/rentals/${editId}`)).rental : null;
  if (existing && existing.status !== 'reserved') {
    main.innerHTML = `<p class="error-text">Only reserved bookings can be edited. This one is ${esc(existing.status)}.</p>
      <a class="btn-secondary mt-3" href="#/rentals/${editId}">Back to rental</a>`;
    return;
  }
  const customers = staff && !existing ? (await api('/users?role=customer')).users : [];

  // Quantities chosen so far: equipmentId -> quantity
  const chosen = new Map();
  if (existing) existing.items.forEach((i) => chosen.set(i.equipment_id, i.quantity));
  if (query.item) chosen.set(Number(query.item), 1);

  const start = existing?.start_date ?? query.start ?? addDays(today, 1);
  const end = existing?.end_date ?? query.end ?? addDays(today, 1);

  main.innerHTML = `
    <a class="muted text-sm hover:underline" href="${editId ? `#/rentals/${editId}` : '#/rentals'}">Back</a>
    <h1 class="mt-1 text-4xl">${existing ? `Edit ${esc(existing.code)}` : 'New booking'}</h1>
    <form class="mt-5 grid gap-6 lg:grid-cols-[1fr_20rem]" novalidate data-booking>
      <div class="space-y-6">
        <fieldset class="panel grid gap-4 p-4 sm:grid-cols-2">
          <legend class="sr-only">Event details</legend>
          ${
            staff && !existing
              ? `<div class="sm:col-span-2"><label class="field-label" for="b-customer">Customer</label>
                  <select class="input" id="b-customer" name="customerId" required>
                    <option value="">Choose a customer…</option>
                    ${customers.map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.email)})</option>`).join('')}
                  </select>
                  <p class="muted mt-1 text-xs">Walk-in customer without an account? Add them under People first.</p></div>`
              : ''
          }
          <div><label class="field-label" for="b-event">Event name</label>
            <input class="input" id="b-event" name="eventName" required minlength="3" maxlength="100" value="${esc(existing?.event_name ?? '')}" placeholder="Santos–Reyes wedding reception"></div>
          <div><label class="field-label" for="b-venue">Venue</label>
            <input class="input" id="b-venue" name="venue" required minlength="3" maxlength="150" value="${esc(existing?.venue ?? '')}" placeholder="Dagupan City Plaza"></div>
          <div><label class="field-label" for="b-start">Pickup / delivery date</label>
            <input class="input" id="b-start" type="date" name="startDate" required value="${esc(start)}" min="${existing ? '' : today}"></div>
          <div><label class="field-label" for="b-end">Return date</label>
            <input class="input" id="b-end" type="date" name="endDate" required value="${esc(end)}" min="${esc(start)}"></div>
          <div class="sm:col-span-2"><label class="field-label" for="b-notes">Notes <span class="muted font-normal">(optional)</span></label>
            <textarea class="input" id="b-notes" name="notes" rows="2" maxlength="500" placeholder="Delivery and setup, contact person on site…">${esc(existing?.notes ?? '')}</textarea></div>
        </fieldset>

        <section class="panel p-4" aria-labelledby="items-title">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="items-title" class="text-2xl">Equipment</h2>
            <label class="sr-only" for="b-filter">Filter equipment</label>
            <input class="input max-w-56 py-1.5" id="b-filter" placeholder="Filter list…">
          </div>
          <p class="muted text-sm">Quantities are limited to what is free for every day of your dates.</p>
          <div data-items class="mt-3"></div>
        </section>
      </div>

      <aside class="lg:sticky lg:top-6 lg:self-start">
        <div class="panel p-4" aria-live="polite" data-quote><p class="muted text-sm">Choose dates and equipment to see the price.</p></div>
        <p class="error-text mt-3" role="alert" data-error></p>
        <button class="btn-primary mt-3 w-full py-2.5" type="submit">${existing ? 'Save changes' : 'Reserve equipment'}</button>
      </aside>
    </form>`;

  const form = main.querySelector('[data-booking]');
  const itemsBox = form.querySelector('[data-items]');
  const quoteBox = form.querySelector('[data-quote]');
  const errorBox = form.querySelector('[data-error]');
  let stock = [];

  const values = () => Object.fromEntries(new FormData(form));
  const selectedItems = () => [...chosen].filter(([, q]) => q > 0).map(([equipmentId, quantity]) => ({ equipmentId, quantity }));

  function renderItems() {
    const filter = form.querySelector('#b-filter').value.trim().toLowerCase();
    const visible = stock.filter((e) => !filter || `${e.name} ${e.category} ${e.sku}`.toLowerCase().includes(filter) || chosen.get(e.id));
    itemsBox.innerHTML = `<table class="table"><thead><tr><th>Item</th><th class="text-right">Per day</th><th class="text-right">Free</th><th class="w-28">Quantity</th></tr></thead><tbody>
      ${visible
        .map((e) => {
          const qty = chosen.get(e.id) ?? 0;
          const over = qty > e.available;
          return `<tr><td><span class="font-medium">${esc(e.name)}</span><p class="muted text-xs">${esc(e.category)}</p></td>
            <td class="text-right whitespace-nowrap">${peso(e.daily_rate)}</td>
            <td class="text-right ${e.available === 0 ? 'text-stop' : ''}">${e.available}</td>
            <td><label class="sr-only" for="q-${e.id}">Quantity of ${esc(e.name)}</label>
              <input class="input py-1 text-right" type="number" inputmode="numeric" min="0" max="${e.available}" step="1" id="q-${e.id}" data-qty="${e.id}" value="${qty || ''}" placeholder="0" ${e.available === 0 && !qty ? 'disabled' : ''} aria-invalid="${over}">
              ${over ? `<p class="error-text text-xs">Only ${e.available} free</p>` : ''}</td></tr>`;
        })
        .join('')}</tbody></table>`;
  }

  async function loadStock() {
    const { startDate, endDate } = values();
    if (!startDate || !endDate || endDate < startDate) {
      itemsBox.innerHTML = '<p class="error-text">Pick a return date on or after the pickup date.</p>';
      return;
    }
    itemsBox.innerHTML = '<p class="muted" aria-busy="true">Checking what is free on those dates…</p>';
    try {
      const qs = new URLSearchParams({ start: startDate, end: endDate, ...(editId && { excludeRentalId: editId }) });
      stock = (await api(`/equipment/availability?${qs}`)).equipment;
      renderItems();
      updateQuote();
    } catch (error) {
      itemsBox.innerHTML = `<p class="error-text">${esc(error.message)}</p>`;
    }
  }

  let quoteTimer;
  function updateQuote() {
    clearTimeout(quoteTimer);
    quoteTimer = setTimeout(async () => {
      const items = selectedItems();
      const { startDate, endDate } = values();
      if (items.length === 0) {
        quoteBox.innerHTML = '<p class="muted text-sm">Add at least one item to see the price.</p>';
        return;
      }
      quoteBox.setAttribute('aria-busy', 'true');
      try {
        const { quote } = await api('/rentals/quote', {
          method: 'POST',
          body: { eventName: 'quote', venue: 'quote', startDate, endDate, items },
        });
        quoteBox.innerHTML = `
          <h2 class="text-xl">Price for ${quote.days} day${quote.days === 1 ? '' : 's'}</h2>
          <ul class="mt-2 space-y-1 text-sm">${quote.lines
            .map((l) => `<li class="flex justify-between gap-2"><span>${l.quantity} × ${esc(l.name)}</span><span>${peso(l.lineTotal)}</span></li>`)
            .join('')}</ul>
          <dl class="mt-3 space-y-1 border-t border-alu-200 pt-3 text-sm dark:border-ink-700">
            ${quote.holidaySurcharge ? `<div class="flex justify-between"><dt>Holiday surcharge (${quote.holidayDays} day${quote.holidayDays === 1 ? '' : 's'})</dt><dd>${peso(quote.holidaySurcharge)}</dd></div>` : ''}
            <div class="flex justify-between font-cond text-2xl font-semibold"><dt>Total</dt><dd>${peso(quote.total)}</dd></div>
            <div class="flex justify-between"><dt>Deposit before release (30%)</dt><dd class="font-semibold">${peso(quote.depositRequired)}</dd></div>
          </dl>
          ${quote.holidaysInRange.length ? `<p class="notice mt-3">Includes ${quote.holidaysInRange.map((h) => `${esc(h.name)} (${esc(fmtDate(h.date))})`).join(', ')}: holiday rates apply.</p>` : ''}
          ${quote.holidayCheck !== 'ok' ? `<p class="notice mt-3">${esc(quote.holidayCheck)}</p>` : ''}`;
      } catch (error) {
        quoteBox.innerHTML = `<p class="error-text">${esc(error.message)}</p>`;
      } finally {
        quoteBox.removeAttribute('aria-busy');
      }
    }, 250);
  }

  form.querySelector('#b-start').addEventListener('change', (event) => {
    const endInput = form.querySelector('#b-end');
    endInput.min = event.target.value;
    if (endInput.value < event.target.value) endInput.value = event.target.value;
    loadStock();
  });
  form.querySelector('#b-end').addEventListener('change', loadStock);
  form.querySelector('#b-filter').addEventListener('input', renderItems);
  itemsBox.addEventListener('change', (event) => {
    const id = event.target.dataset.qty;
    if (!id) return;
    const qty = Math.max(0, Math.floor(Number(event.target.value) || 0));
    chosen.set(Number(id), qty);
    renderItems();
    document.getElementById(`q-${id}`)?.focus();
    updateQuote();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.textContent = '';
    const invalid = [...form.querySelectorAll('input[required], select[required]')].find((el) => !el.checkValidity());
    if (invalid) {
      errorBox.textContent = `${form.querySelector(`label[for="${invalid.id}"]`).firstChild.textContent.trim()}: ${invalid.validationMessage}`;
      invalid.focus();
      return;
    }
    const items = selectedItems();
    if (items.length === 0) {
      errorBox.textContent = 'Add at least one item.';
      return;
    }
    const body = { ...values(), items };
    if (body.customerId) body.customerId = Number(body.customerId);
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const result = editId
        ? await api(`/rentals/${editId}`, { method: 'PUT', body })
        : await api('/rentals', { method: 'POST', body });
      toast(editId ? 'Changes saved' : `Reserved as ${result.rental.code}`);
      location.hash = `#/rentals/${result.rental.id}`;
    } catch (error) {
      errorBox.textContent = error.message;
      if (error.status === 409) loadStock(); // someone else just booked it: refresh numbers
    } finally {
      button.disabled = false;
    }
  });

  await loadStock();
}
