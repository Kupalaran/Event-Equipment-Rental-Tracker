import { api } from '../api.js';
import { confirmDialog, emptyState, esc, field, openDialog, paginationBar, toast } from '../ui.js';

const UNIT_BADGE = {
  available: 'badge-paid',
  rented: 'badge-reserved',
  maintenance: 'badge-pending',
  missing: 'badge-overdue',
};

const GPS_BADGE = {
  active: 'badge-paid',
  standby: 'badge-reserved',
  offline: 'badge-overdue',
  none: 'badge-cancelled',
};

/** Generates a deterministic crisp SVG barcode pattern from a sticker code (no external dependency). */
function stickerBarcodeSvg(code) {
  const bars = [];
  let x = 8;
  for (let i = 0; i < code.length; i++) {
    const c = code.charCodeAt(i);
    const w1 = (c % 3) + 1;
    const g1 = ((c >> 2) % 2) + 1;
    const w2 = ((c >> 4) % 3) + 1;
    bars.push(`<rect x="${x}" y="4" width="${w1}" height="32" fill="#131d2e"/>`);
    x += w1 + g1;
    bars.push(`<rect x="${x}" y="4" width="${w2}" height="32" fill="#131d2e"/>`);
    x += w2 + 2;
  }
  const width = Math.max(180, x + 8);
  return `<svg viewBox="0 0 ${width} 40" class="h-10 w-full max-w-[220px]" role="img" aria-label="Barcode for ${esc(code)}">${bars.join('')}</svg>`;
}

function showStickerDialog(unit) {
  const dialog = document.getElementById('dialog');
  dialog.innerHTML = `
    <div class="p-6">
      <h2 class="text-2xl">Asset Sticker &amp; Unique ID</h2>
      <p class="muted mt-1 text-sm">Print and attach this sticker to the physical equipment unit.</p>
      <div class="mt-4 rounded border-2 border-ink-900 bg-white p-4 text-ink-900">
        <div class="flex items-center justify-between border-b-2 border-tape pb-2">
          <strong class="font-cond text-lg tracking-wide uppercase">Event Equipment Rental Tracker</strong>
          <span class="rounded bg-ink-900 px-2 py-0.5 font-mono text-xs font-semibold text-tape">${esc(unit.sku)}</span>
        </div>
        <p class="mt-2 font-cond text-xl font-bold">${esc(unit.equipment_name)}</p>
        <div class="mt-2 grid grid-cols-2 gap-2 text-xs">
          <div><span class="text-alu-600">Unique ID</span><p class="font-mono font-bold">${esc(unit.unit_code)}</p></div>
          <div><span class="text-alu-600">Sticker Code</span><p class="font-mono font-bold">${esc(unit.sticker_code)}</p></div>
        </div>
        <div class="mt-3 flex flex-col items-center rounded border border-alu-200 bg-alu-50 p-2">
          ${stickerBarcodeSvg(unit.sticker_code)}
          <span class="mt-1 font-mono text-[11px] tracking-widest">${esc(unit.sticker_code)}</span>
        </div>
        <div class="mt-2 flex items-center justify-between text-xs">
          <span>Mini GPS: <strong class="font-mono">${esc(unit.gps_tracker_id ?? 'Not installed')}</strong></span>
          <span>Status: <strong class="uppercase">${esc(unit.status)}</strong></span>
        </div>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn-secondary" data-close>Close</button>
        <button type="button" class="btn-primary" data-print>Print sticker</button>
      </div>
    </div>`;
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-print]').addEventListener('click', () => window.print());
  dialog.showModal();
}

export async function render(ctx) {
  const { main, user, query } = ctx;
  const q = query.q ?? '';
  const status = query.status ?? '';
  const gpsOnly = query.gpsOnly === '1';
  const page = Math.max(1, Number(query.page) || 1);

  const [{ units, stats, pagination }, { equipment }] = await Promise.all([
    api(
      `/equipment/units?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...(gpsOnly && { gpsOnly: '1' }), page: String(page), limit: '15' })}`,
    ),
    api('/equipment?includeInactive=1'),
  ]);
  const pageHref = (p) =>
    `#/assets?${new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...(gpsOnly && { gpsOnly: '1' }), page: String(p) })}`;

  const gpsActive = stats?.gpsActive ?? units.filter((u) => u.gps_status === 'active').length;
  const gpsCount = stats?.gpsCount ?? units.filter((u) => u.gps_tracker_id).length;
  const rentedCount = stats?.rentedCount ?? units.filter((u) => u.status === 'rented').length;
  const alertCount = stats?.alertCount ?? units.filter((u) => u.status === 'missing' || u.gps_status === 'offline').length;
  const totalCount = stats?.total ?? units.length;

  const filterBtn = (label, params) => {
    const active =
      (params.gpsOnly === '1' && gpsOnly) ||
      (!params.gpsOnly && !gpsOnly && (params.status ?? '') === status);
    const qs = new URLSearchParams({ ...(q && { q }), ...params });
    return `<a class="btn-sm btn ${active ? 'bg-ink-800 text-white' : 'btn-secondary'}" href="#/assets?${qs}">${label}</a>`;
  };

  main.innerHTML = `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-4xl">Stickers &amp; Mini GPS Trackers</h1>
        <p class="muted">Unique asset identifiers, printable stickers, and mini GPS tracker status per unit.</p>
      </div>
      <button class="btn-primary" data-add-unit>Add asset unit</button>
    </div>

    <dl class="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-alu-300 bg-alu-300 sm:grid-cols-4 dark:border-ink-700 dark:bg-ink-700">
      <div class="bg-white px-4 py-3 dark:bg-ink-800"><dt class="muted text-sm">Tagged units</dt><dd class="font-cond text-3xl font-semibold">${totalCount}</dd></div>
      <div class="bg-white px-4 py-3 dark:bg-ink-800"><dt class="muted text-sm">Mini GPS equipped</dt><dd class="font-cond text-3xl font-semibold">${gpsCount} <span class="muted text-sm font-normal">(${gpsActive} active)</span></dd></div>
      <div class="bg-white px-4 py-3 dark:bg-ink-800"><dt class="muted text-sm">Out on rentals</dt><dd class="font-cond text-3xl font-semibold">${rentedCount}</dd></div>
      <div class="bg-white px-4 py-3 dark:bg-ink-800"><dt class="muted text-sm">Missing / GPS offline</dt><dd class="font-cond text-3xl font-semibold ${alertCount ? 'text-stop' : ''}">${alertCount}</dd></div>
    </dl>

    <div class="mt-5 flex flex-wrap items-center gap-2">
      <nav class="flex flex-wrap gap-1" aria-label="Filter units">
        ${filterBtn('All', {})}
        ${filterBtn('Mini GPS only', { gpsOnly: '1' })}
        ${filterBtn('Available', { status: 'available' })}
        ${filterBtn('Rented', { status: 'rented' })}
        ${filterBtn('Maintenance', { status: 'maintenance' })}
        ${filterBtn('Missing', { status: 'missing' })}
      </nav>
      <form class="ml-auto flex gap-2" data-search role="search">
        <label class="sr-only" for="a-q">Search unique ID, sticker, or GPS tracker</label>
        <input class="input py-1.5" id="a-q" name="q" value="${esc(q)}" placeholder="AST-, STK-, GPS-, item, venue…">
        <button class="btn-secondary">Search</button>
      </form>
    </div>

    ${
      units.length === 0
        ? `<div class="mt-5">${emptyState('No asset units match this filter.')}</div>`
        : `<div class="panel mt-4 overflow-x-auto"><table class="table">
            <thead><tr><th>Equipment</th><th>Unique ID / Sticker</th><th>Mini GPS Tracker</th><th>Last Location</th><th>Status</th><th></th></tr></thead>
            <tbody>${units
              .map(
                (u) => `<tr>
                  <td><span class="font-semibold">${esc(u.equipment_name)}</span><p class="muted text-xs">${esc(u.sku)} · ${esc(u.category)}</p></td>
                  <td class="font-mono text-xs"><div>${esc(u.unit_code)}</div><div class="muted">Sticker: ${esc(u.sticker_code)}</div></td>
                  <td>${
                    u.gps_tracker_id
                      ? `<span class="font-mono text-xs font-semibold">${esc(u.gps_tracker_id)}</span> <span class="badge ${GPS_BADGE[u.gps_status] ?? 'badge-cancelled'}">${esc(u.gps_status)}</span>`
                      : '<span class="muted text-xs">No tracker</span>'
                  }</td>
                  <td class="text-xs">${esc(u.gps_last_location ?? '—')}${u.gps_lat != null && u.gps_lng != null ? `<p class="muted font-mono">${u.gps_lat}, ${u.gps_lng}</p>` : ''}
                    ${u.rental_code ? `<p><a class="underline" href="#/rentals/${u.rental_id}">${esc(u.rental_code)}</a> (${esc(u.rental_event_name)})</p>` : ''}</td>
                  <td><span class="badge ${UNIT_BADGE[u.status] ?? 'badge-cancelled'}">${esc(u.status)}</span></td>
                  <td class="text-right whitespace-nowrap">
                    <button class="btn-secondary btn-sm" data-sticker="${u.id}">Sticker</button>
                    <button class="btn-secondary btn-sm" data-edit="${u.id}">GPS / Edit</button>
                    ${user.role === 'owner' && u.status !== 'rented' ? `<button class="btn-danger btn-sm" data-delete="${u.id}">Delete</button>` : ''}
                  </td>
                </tr>`,
              )
              .join('')}</tbody></table></div>
              ${paginationBar(pagination, pageHref)}`
    }`;

  main.querySelector('[data-search]').addEventListener('submit', (event) => {
    event.preventDefault();
    const term = new FormData(event.currentTarget).get('q').trim();
    location.hash = `#/assets?${new URLSearchParams({ ...(status && { status }), ...(gpsOnly && { gpsOnly: '1' }), ...(term && { q: term }) })}`;
  });

  main.querySelector('[data-add-unit]').addEventListener('click', () => {
    const selectedId = Number(query.equipmentId) || equipment[0]?.id;
    openDialog({
      title: 'Add tracked asset unit',
      submitLabel: 'Add unit',
      body: `
        <div><label class="field-label" for="f-eq">Equipment item</label><select class="input" id="f-eq" name="equipmentId" required>
          ${equipment.map((e) => `<option value="${e.id}" ${e.id === selectedId ? 'selected' : ''}>${esc(e.name)} (${esc(e.sku)})</option>`).join('')}</select></div>
        <div class="grid gap-4 sm:grid-cols-2">
          ${field({ label: 'Unique ID (optional, auto if blank)', name: 'unitCode', attrs: 'maxlength="30" placeholder="AST-..."' })}
          ${field({ label: 'Sticker Code (optional, auto if blank)', name: 'stickerCode', attrs: 'maxlength="30" placeholder="STK-..."' })}
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          ${field({ label: 'Mini GPS Tracker ID (optional)', name: 'gpsTrackerId', attrs: 'maxlength="30" placeholder="GPS-050"' })}
          ${field({ label: 'Initial location', name: 'gpsLastLocation', value: 'Shop Warehouse (Dagupan)', attrs: 'maxlength="120"' })}
        </div>`,
      onSubmit: async (data) => {
        await api(`/equipment/${Number(data.equipmentId)}/units`, { method: 'POST', body: data });
        toast('Asset unit & sticker added');
        ctx.rerender();
      },
    });
  });

  main.addEventListener('click', (event) => {
    const stickerId = Number(event.target.closest('[data-sticker]')?.dataset.sticker);
    const editId = Number(event.target.closest('[data-edit]')?.dataset.edit);
    const deleteId = Number(event.target.closest('[data-delete]')?.dataset.delete);

    if (stickerId) {
      const unit = units.find((u) => u.id === stickerId);
      if (unit) showStickerDialog(unit);
    }
    if (editId) {
      const unit = units.find((u) => u.id === editId);
      if (!unit) return;
      openDialog({
        title: `Update ${unit.unit_code}`,
        submitLabel: 'Save tracker & status',
        body: `
          <div class="grid gap-4 sm:grid-cols-2">
            ${field({ label: 'Unique ID', name: 'unitCode', value: unit.unit_code, required: true })}
            ${field({ label: 'Sticker Code', name: 'stickerCode', value: unit.sticker_code, required: true })}
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            ${field({ label: 'Mini GPS Tracker ID', name: 'gpsTrackerId', value: unit.gps_tracker_id ?? '', attrs: 'placeholder="GPS-..."' })}
            <div><label class="field-label" for="f-gpsStatus">GPS status</label><select class="input" id="f-gpsStatus" name="gpsStatus">
              ${['standby', 'active', 'offline', 'none'].map((s) => `<option value="${s}" ${unit.gps_status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          </div>
          ${field({ label: 'Last known GPS location', name: 'gpsLastLocation', value: unit.gps_last_location ?? '' })}
          <div class="grid gap-4 sm:grid-cols-2">
            ${field({ label: 'Latitude', name: 'gpsLat', type: 'number', value: unit.gps_lat ?? '', attrs: 'step="0.0001"' })}
            ${field({ label: 'Longitude', name: 'gpsLng', type: 'number', value: unit.gps_lng ?? '', attrs: 'step="0.0001"' })}
          </div>
          <div><label class="field-label" for="f-unitStatus">Unit status</label><select class="input" id="f-unitStatus" name="status">
            ${['available', 'rented', 'maintenance', 'missing'].map((s) => `<option value="${s}" ${unit.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`,
        onSubmit: async (data) => {
          await api(`/equipment/units/${editId}`, { method: 'PATCH', body: data });
          toast('Unit & mini GPS updated');
          ctx.rerender();
        },
      });
    }
    if (deleteId) {
      const unit = units.find((u) => u.id === deleteId);
      confirmDialog({
        title: `Delete ${unit.unit_code}?`,
        message: 'This removes the asset tag and mini GPS assignment for this unit.',
        confirmLabel: 'Delete unit',
        onConfirm: async () => {
          await api(`/equipment/units/${deleteId}`, { method: 'DELETE' });
          toast('Asset unit deleted');
          ctx.rerender();
        },
      });
    }
  });
}
