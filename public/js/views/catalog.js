import { api } from '../api.js';
import { addDays, confirmDialog, emptyState, esc, field, openDialog, paginationBar, peso, toast, todayISO } from '../ui.js';

function equipmentForm(item = {}) {
  return `
    <div class="grid gap-4 sm:grid-cols-2">
      ${field({ label: 'SKU', name: 'sku', value: item.sku, required: true, attrs: 'maxlength="20" placeholder="SND-MICW"' })}
      ${field({ label: 'Category', name: 'category', value: item.category, required: true, attrs: 'list="category-list"' })}
    </div>
    ${field({ label: 'Name', name: 'name', value: item.name, required: true })}
    ${field({ label: 'Description', name: 'description', value: item.description ?? '' })}
    <div class="grid gap-4 sm:grid-cols-2">
      ${field({ label: 'Daily rate (PHP)', name: 'dailyRate', type: 'number', value: item.daily_rate, required: true, attrs: 'min="0" step="0.01"' })}
      ${field({ label: 'Replacement cost (PHP)', name: 'replacementCost', type: 'number', value: item.replacement_cost, required: true, attrs: 'min="0" step="0.01"', hint: 'Used for damage and missing-item charges' })}
      ${field({ label: 'Quantity on hand', name: 'quantityTotal', type: 'number', value: item.quantity_total, required: true, attrs: 'min="0" step="1"' })}
      ${field({ label: 'Units out of service', name: 'quantityUnavailable', type: 'number', value: item.quantity_unavailable ?? 0, attrs: 'min="0" step="1"', hint: 'Damaged or under repair' })}
    </div>
    <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="active" value="1" ${item.active === 0 ? '' : 'checked'}> Available for booking</label>`;
}

const toPayload = (data) => ({
  ...data,
  dailyRate: Number(data.dailyRate),
  replacementCost: Number(data.replacementCost),
  quantityTotal: Number(data.quantityTotal),
  quantityUnavailable: Number(data.quantityUnavailable || 0),
  active: data.active === '1',
});

export async function render(ctx) {
  const { main, user, query } = ctx;
  const staff = user.role !== 'customer';
  const today = todayISO();
  const start = query.start || today;
  const end = query.end || addDays(today, 1);
  const q = query.q || '';
  const page = Math.max(1, Number(query.page) || 1);

  const [{ equipment: catalog, categories, pagination }, availability] = await Promise.all([
    api(`/equipment?${new URLSearchParams({ q, includeInactive: staff ? '1' : '0', page: String(page), limit: '12' })}`),
    api(`/equipment/availability?${new URLSearchParams({ start, end, q })}`).catch((error) => ({ error: error.message })),
  ]);
  const pageHref = (p) => `#/catalog?${new URLSearchParams({ ...(q && { q }), start, end, page: String(p) })}`;
  const freeById = new Map((availability.equipment ?? []).map((e) => [e.id, e.available]));

  const groups = {};
  for (const item of catalog) (groups[item.category] ??= []).push(item);

  const rows = Object.entries(groups)
    .map(
      ([category, items]) => `
      <tbody>
        <tr><th colspan="${staff ? 6 : 5}" class="bg-alu-50 font-cond text-base text-ink-800 dark:bg-ink-900 dark:text-alu-100">${esc(category)}</th></tr>
        ${items
          .map((item) => {
            const free = freeById.get(item.id);
            const usable = item.quantity_total - item.quantity_unavailable;
            return `<tr class="${item.active ? '' : 'opacity-60'}">
              <td><span class="font-semibold">${esc(item.name)}</span>${item.active ? '' : ' <span class="badge badge-cancelled">Inactive</span>'}
                <p class="muted text-xs">${esc(item.sku)}${item.description ? ` · ${esc(item.description)}` : ''}${item.tracked_units ? ` · <span class="font-mono">${item.tracked_units} stickers</span>${item.gps_units ? ` · <span class="font-mono">${item.gps_units} GPS</span>` : ''}` : ''}</p></td>
              <td class="text-right whitespace-nowrap">${peso(item.daily_rate)}</td>
              <td class="text-right">${usable}${item.quantity_unavailable ? `<p class="text-xs text-warn">${item.quantity_unavailable} in repair</p>` : ''}</td>
              <td class="text-right font-semibold ${free === 0 ? 'text-stop' : ''}">${free ?? '—'}</td>
              <td class="text-right">${free ? `<a class="btn-secondary btn-sm" href="#/rentals/new?item=${item.id}&start=${start}&end=${end}">Book</a>` : ''}</td>
              ${staff ? `<td class="text-right whitespace-nowrap"><a class="btn-secondary btn-sm" href="#/assets?q=${encodeURIComponent(item.sku)}">Tags</a> <button class="btn-secondary btn-sm" data-edit="${item.id}">Edit</button>
                ${user.role === 'owner' ? `<button class="btn-danger btn-sm" data-delete="${item.id}">Delete</button>` : ''}</td>` : ''}
            </tr>`;
          })
          .join('')}
      </tbody>`,
    )
    .join('');

  main.innerHTML = `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <h1 class="text-4xl">Equipment</h1>
      ${staff ? '<button class="btn-primary" data-add>Add equipment</button>' : ''}
    </div>
    <form class="panel mt-5 grid gap-3 p-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end" data-filter>
      <div><label class="field-label" for="cat-q">Search</label><input class="input" id="cat-q" name="q" value="${esc(q)}" placeholder="Speaker, mic, tent…"></div>
      <div><label class="field-label" for="cat-start">Event from</label><input class="input" id="cat-start" type="date" name="start" value="${esc(start)}"></div>
      <div><label class="field-label" for="cat-end">to</label><input class="input" id="cat-end" type="date" name="end" value="${esc(end)}"></div>
      <button class="btn-primary">Check availability</button>
    </form>
    ${availability.error ? `<p class="error-text mt-3">${esc(availability.error)}</p>` : ''}
    <datalist id="category-list">${categories.map((c) => `<option value="${esc(c.category)}">`).join('')}</datalist>
    ${
      catalog.length === 0
        ? `<div class="mt-5">${emptyState('No equipment matches your search.')}</div>`
        : `<div class="panel mt-5 overflow-x-auto"><table class="table">
        <thead><tr><th>Item</th><th class="text-right">Per day</th><th class="text-right">Usable</th>
          <th class="text-right">Free on your dates</th><th></th>${staff ? '<th></th>' : ''}</tr></thead>${rows}</table></div>
        ${paginationBar(pagination, pageHref)}`
    }`;

  main.querySelector('[data-filter]').addEventListener('submit', (event) => {
    event.preventDefault();
    const params = new URLSearchParams(new FormData(event.currentTarget));
    location.hash = `#/catalog?${params}`;
  });

  main.querySelector('[data-add]')?.addEventListener('click', () =>
    openDialog({
      title: 'Add equipment',
      body: equipmentForm(),
      submitLabel: 'Add equipment',
      onSubmit: async (data) => {
        await api('/equipment', { method: 'POST', body: toPayload(data) });
        toast('Equipment added');
        ctx.rerender();
      },
    }),
  );

  main.addEventListener('click', (event) => {
    const editId = event.target.closest('[data-edit]')?.dataset.edit;
    const deleteId = event.target.closest('[data-delete]')?.dataset.delete;
    if (editId) {
      const item = catalog.find((e) => e.id === Number(editId));
      openDialog({
        title: `Edit ${item.name}`,
        body: equipmentForm(item),
        submitLabel: 'Save changes',
        onSubmit: async (data) => {
          await api(`/equipment/${item.id}`, { method: 'PUT', body: toPayload(data) });
          toast('Changes saved');
          ctx.rerender();
        },
      });
    }
    if (deleteId) {
      const item = catalog.find((e) => e.id === Number(deleteId));
      confirmDialog({
        title: `Delete ${item.name}?`,
        message: 'This removes the item from the catalog. Items that appear in past rentals cannot be deleted; mark them inactive instead.',
        confirmLabel: 'Delete item',
        onConfirm: async () => {
          await api(`/equipment/${item.id}`, { method: 'DELETE' });
          toast('Item deleted');
          ctx.rerender();
        },
      });
    }
  });
}
