import { api } from '../api.js';
import { confirmDialog, esc, fmtDate, fmtRange, openDialog, paymentBadge, peso, statusBadge, toast } from '../ui.js';

const METHOD_LABEL = { cash: 'Cash', gcash: 'GCash', bank: 'Bank transfer', xendit: 'Xendit (test)', simulated: 'Simulated checkout' };

function returnChecklist(rental) {
  const lateNotice =
    rental.late_days > 0
      ? `<p class="notice mb-3"><strong>Late return (${rental.late_days} day${rental.late_days === 1 ? '' : 's'} overdue):</strong> A ₱100/day penalty (<strong>${peso(rental.penalty_total)}</strong>) will be added on check-in.</p>`
      : '';
  return `${lateNotice}<p class="muted text-sm">Count every unit. Damaged units are charged 25% of the replacement cost; missing units are charged in full.</p>
    <div class="max-h-[50vh] space-y-3 overflow-y-auto">
    ${rental.items
      .map(
        (item) => `<fieldset class="rounded border border-alu-300 p-3 dark:border-ink-700">
        <legend class="px-1 font-semibold">${esc(item.name)} <span class="muted font-normal">(${item.quantity} out)</span></legend>
        <div class="grid grid-cols-3 gap-2">
          ${[
            ['good', 'Good', item.quantity],
            ['damaged', 'Damaged', 0],
            ['missing', 'Missing', 0],
          ]
            .map(
              ([key, label, value]) => `<div><label class="field-label text-xs" for="rc-${item.id}-${key}">${label}</label>
              <input class="input py-1" type="number" min="0" max="${item.quantity}" step="1" id="rc-${item.id}-${key}" name="${item.id}.${key}" value="${value}" required></div>`,
            )
            .join('')}
        </div>
        <label class="field-label mt-2 text-xs" for="rc-${item.id}-notes">Notes</label>
        <input class="input py-1" id="rc-${item.id}-notes" name="${item.id}.notes" maxlength="300" placeholder="e.g. cracked grille">
      </fieldset>`,
      )
      .join('')}</div>`;
}

export async function render(ctx) {
  const { main, user, params, query } = ctx;
  const id = Number(params[0]);
  const staff = user.role !== 'customer';

  // Back from checkout: ask the server to confirm with the payment provider (never trust the redirect alone).
  if (query.paid) {
    try {
      const { payment } = await api(`/payments/${Number(query.paid)}/verify`, { method: 'POST' });
      toast(payment.status === 'paid' ? `Payment ${payment.reference} confirmed` : `Payment is ${payment.status}. It will update once the provider confirms it.`);
    } catch (error) {
      toast(error.message, { error: true });
    }
    history.replaceState(null, '', `#/rentals/${id}`);
  } else if (query.failed) {
    toast('The payment was not completed. You can try again.', { error: true });
    history.replaceState(null, '', `#/rentals/${id}`);
  }

  const [{ rental }, online, emailInfo] = await Promise.all([
    api(`/rentals/${id}`),
    api('/payments/online/status'),
    staff ? api('/reports/email/status').catch(() => ({ mode: 'outbox-log', configured: false })) : Promise.resolve(null),
  ]);
  const b = rental.balance;
  const paidOnline = rental.payments.some((p) => p.status === 'paid');

  const actions = [];
  if (rental.nextPayment && online.mode !== 'disabled') {
    actions.push(`<button class="btn-primary" data-pay>Pay ${rental.nextPayment.kind === 'deposit' ? 'deposit' : 'balance'} online: ${peso(rental.nextPayment.amount)}</button>`);
  }
  if (staff && rental.status !== 'cancelled' && (b.balance > 0 || b.paid > 0)) actions.push('<button class="btn-secondary" data-record>Record payment</button>');
  if (staff && rental.status === 'reserved') actions.push(`<button class="btn-secondary" data-release ${b.depositPaid ? '' : 'disabled title="Collect the deposit first"'}>Release equipment</button>`);
  if (staff && rental.status === 'released') actions.push('<button class="btn-primary" data-return>Check in equipment</button>');
  if (staff) actions.push('<button class="btn-secondary" data-notify>Send email notice</button>');
  if (rental.status === 'reserved') actions.push(`<a class="btn-secondary" href="#/rentals/${id}/edit">Edit booking</a>`);
  if (rental.status === 'reserved' && (staff || !paidOnline)) actions.push('<button class="btn-danger" data-cancel>Cancel booking</button>');
  if (user.role === 'owner' && ['reserved', 'cancelled'].includes(rental.status) && !paidOnline) actions.push('<button class="btn-danger" data-delete>Delete</button>');

  const damageByItem = new Map(rental.returnChecks.map((c) => [c.rental_item_id, c]));

  main.innerHTML = `
    <a class="muted text-sm hover:underline" href="#/rentals">All rentals</a>
    <div class="mt-1 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-4xl">${esc(rental.event_name)}</h1>
        <p class="muted">${esc(rental.code)} · ${esc(rental.venue)}</p>
      </div>
      <div class="text-right">${statusBadge(rental)}<p class="mt-1 font-semibold">${esc(fmtRange(rental.start_date, rental.end_date))}</p>
        <p class="muted text-sm">${rental.days} day${rental.days === 1 ? '' : 's'}</p></div>
    </div>

    ${online.mode === 'simulated' && rental.nextPayment ? '<p class="notice mt-4">Online payment is in <strong>demo mode</strong>: no Xendit test key is set, so checkout is simulated and no money moves.</p>' : ''}
    ${online.mode === 'xendit-test' && rental.nextPayment ? '<p class="notice mt-4">Payments use <strong>Xendit test mode</strong>. No real money is charged.</p>' : ''}
    <div class="mt-4 flex flex-wrap gap-2">${actions.join('')}</div>

    <div class="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div class="space-y-6">
        <section class="panel overflow-x-auto" aria-labelledby="items-h">
          <h2 id="items-h" class="px-4 pt-4 text-2xl">Equipment</h2>
          <table class="table mt-2"><thead><tr><th>Item</th><th class="text-right">Qty</th><th class="text-right">Per day</th><th class="text-right">Line total</th>
            ${rental.returnChecks.length ? '<th>Check-in</th>' : ''}</tr></thead><tbody>
          ${rental.items
            .map((item) => {
              const check = damageByItem.get(item.id);
              return `<tr><td>${esc(item.name)}<p class="muted text-xs">${esc(item.sku)}</p></td>
                <td class="text-right">${item.quantity}</td><td class="text-right">${peso(item.daily_rate)}</td><td class="text-right">${peso(item.line_total)}</td>
                ${check ? `<td class="text-sm">${check.returned_good} good${check.damaged ? `, <span class="text-warn">${check.damaged} damaged</span>` : ''}${check.missing ? `, <span class="text-stop">${check.missing} missing</span>` : ''}
                  ${check.damage_charge ? `<br>Charge ${peso(check.damage_charge)}` : ''}${check.notes ? `<br><span class="muted">${esc(check.notes)}</span>` : ''}</td>` : rental.returnChecks.length ? '<td></td>' : ''}</tr>`;
            })
            .join('')}</tbody></table>
        </section>

        ${
          rental.trackedUnits?.length
            ? `<section class="panel overflow-x-auto" aria-labelledby="units-h">
                <h2 id="units-h" class="px-4 pt-4 text-2xl">Assigned stickers &amp; mini GPS trackers</h2>
                <table class="table mt-2"><thead><tr><th>Item</th><th>Unique ID</th><th>Sticker</th><th>Mini GPS Tracker</th><th>Location</th></tr></thead><tbody>
                ${rental.trackedUnits
                  .map(
                    (u) => `<tr><td>${esc(u.equipment_name)}</td><td class="font-mono text-xs">${esc(u.unit_code)}</td>
                      <td class="font-mono text-xs">${esc(u.sticker_code)}</td>
                      <td>${u.gps_tracker_id ? `<span class="font-mono text-xs">${esc(u.gps_tracker_id)}</span> <span class="badge badge-${u.gps_status === 'active' ? 'reserved' : 'cancelled'}">${esc(u.gps_status)}</span>` : '<span class="muted text-xs">None</span>'}</td>
                      <td class="text-xs">${esc(u.gps_last_location ?? '—')}</td></tr>`,
                  )
                  .join('')}</tbody></table>
              </section>`
            : ''
        }

        <section class="panel overflow-x-auto" aria-labelledby="pay-h">
          <h2 id="pay-h" class="px-4 pt-4 text-2xl">Payments</h2>
          ${
            rental.payments.length === 0
              ? '<p class="muted px-4 pb-4">No payments yet.</p>'
              : `<table class="table mt-2"><thead><tr><th>Date</th><th>Type</th><th>Method</th><th>Reference</th><th>Status</th><th class="text-right">Amount</th></tr></thead><tbody>
              ${rental.payments
                .map(
                  (p) => `<tr><td class="whitespace-nowrap">${esc(fmtDate(p.paid_at ?? p.created_at))}</td><td class="capitalize">${esc(p.kind)}</td>
                  <td>${esc(METHOD_LABEL[p.method] ?? p.method)}</td><td class="font-mono text-xs">${esc(p.reference)}</td><td>${paymentBadge(p.status)}</td>
                  <td class="text-right whitespace-nowrap">${p.kind === 'refund' ? '−' : ''}${peso(p.amount)}</td></tr>`,
                )
                .join('')}</tbody></table>`
          }
        </section>
      </div>

      <aside class="space-y-6">
        <section class="panel p-4" aria-labelledby="money-h">
          <h2 id="money-h" class="text-2xl">Money</h2>
          <dl class="mt-2 space-y-1.5 text-sm">
            <div class="flex justify-between"><dt>Rental (${rental.days} days)</dt><dd>${peso(rental.subtotal)}</dd></div>
            ${rental.holiday_surcharge ? `<div class="flex justify-between"><dt>Holiday surcharge</dt><dd>${peso(rental.holiday_surcharge)}</dd></div>` : ''}
            ${rental.damage_total ? `<div class="flex justify-between text-stop"><dt>Damage and missing</dt><dd>${peso(rental.damage_total)}</dd></div>` : ''}
            ${rental.penalty_total ? `<div class="flex justify-between text-stop"><dt>Late penalty (${rental.late_days}d × ₱100)</dt><dd>${peso(rental.penalty_total)}</dd></div>` : ''}
            <div class="flex justify-between border-t border-alu-200 pt-1.5 font-semibold dark:border-ink-700"><dt>Amount due</dt><dd>${peso(b.amountDue)}</dd></div>
            <div class="flex justify-between"><dt>Paid</dt><dd>${peso(b.paid)}</dd></div>
            <div class="flex justify-between font-cond text-2xl font-semibold"><dt>Balance</dt><dd>${peso(b.balance)}</dd></div>
            ${b.credit ? `<div class="flex justify-between text-go"><dt>Credit to refund</dt><dd>${peso(b.credit)}</dd></div>` : ''}
          </dl>
          <p class="mt-3 text-sm ${b.depositPaid ? 'text-go' : 'text-warn'} font-medium">
            ${b.depositPaid ? `Deposit of ${peso(rental.deposit_required)} paid` : `Deposit ${peso(rental.deposit_required)}: ${peso(b.depositRemaining)} still due before release`}</p>
        </section>
        <section class="panel p-4 text-sm" aria-labelledby="cust-h">
          <h2 id="cust-h" class="text-xl">Customer</h2>
          <p class="mt-1 font-semibold">${esc(rental.customer_name)} ${rental.customer_code ? `<span class="muted font-mono text-xs">${esc(rental.customer_code)}</span>` : ''}</p>
          <p class="muted">${esc(rental.customer_email)}<br>${esc(rental.customer_phone ?? '')}</p>
          ${rental.notes ? `<h3 class="mt-3 text-base">Notes</h3><p>${esc(rental.notes)}</p>` : ''}
          <p class="muted mt-3 text-xs">Booked ${esc(fmtDate(rental.created_at))}${rental.released_at ? ` · released ${esc(fmtDate(rental.released_at))}` : ''}${rental.returned_at ? ` · returned ${esc(fmtDate(rental.returned_at))}` : ''}</p>
        </section>
      </aside>
    </div>`;

  const on = (selector, handler) => main.querySelector(selector)?.addEventListener('click', handler);

  on('[data-pay]', async (event) => {
    event.currentTarget.disabled = true;
    event.currentTarget.textContent = 'Opening checkout…';
    try {
      const { checkoutUrl } = await api(`/rentals/${id}/checkout`, { method: 'POST' });
      location.assign(checkoutUrl);
    } catch (error) {
      toast(error.message, { error: true });
      ctx.rerender();
    }
  });

  on('[data-record]', () =>
    openDialog({
      title: 'Record payment',
      submitLabel: 'Record payment',
      body: `
        <div class="grid gap-4 sm:grid-cols-2">
          <div><label class="field-label" for="p-kind">Type</label><select class="input" id="p-kind" name="kind">
            ${!b.depositPaid ? '<option value="deposit">Deposit</option>' : ''}<option value="balance">Balance</option>
            ${rental.damage_total ? '<option value="damage">Damage charge</option>' : ''}${rental.penalty_total ? '<option value="penalty">Late penalty</option>' : ''}${b.paid > 0 ? '<option value="refund">Refund to customer</option>' : ''}</select></div>
          <div><label class="field-label" for="p-method">Method</label><select class="input" id="p-method" name="method">
            <option value="cash">Cash</option><option value="gcash">GCash</option><option value="bank">Bank transfer</option></select></div>
          <div><label class="field-label" for="p-amount">Amount (PHP)</label><input class="input" id="p-amount" name="amount" type="number" min="0.01" step="0.01" required value="${(b.depositPaid ? b.balance : b.depositRemaining) || ''}"></div>
          <div><label class="field-label" for="p-ref">Reference no. <span class="muted font-normal">(optional)</span></label><input class="input" id="p-ref" name="reference" maxlength="40" placeholder="GCash ref or OR no."></div>
        </div>
        <p class="muted text-sm">Balance due: ${peso(b.balance)}. Paid so far: ${peso(b.paid)}.</p>`,
      onSubmit: async (data) => {
        await api(`/rentals/${id}/payments`, { method: 'POST', body: { ...data, amount: Number(data.amount) } });
        toast('Payment recorded');
        ctx.rerender();
      },
    }),
  );

  on('[data-release]', () =>
    confirmDialog({
      title: 'Release equipment?',
      message: `Mark ${rental.units} units as out with ${rental.customer_name}. They must come back by ${fmtDate(rental.end_date)}.`,
      confirmLabel: 'Release equipment',
      onConfirm: async () => {
        await api(`/rentals/${id}/status`, { method: 'PATCH', body: { status: 'released' } });
        toast('Equipment released');
        ctx.rerender();
      },
    }),
  );

  on('[data-cancel]', () =>
    confirmDialog({
      title: 'Cancel this booking?',
      message: 'The equipment becomes free for other customers. This cannot be undone.',
      confirmLabel: 'Cancel booking',
      onConfirm: async () => {
        await api(`/rentals/${id}/status`, { method: 'PATCH', body: { status: 'cancelled' } });
        toast('Booking cancelled');
        ctx.rerender();
      },
    }),
  );

  on('[data-delete]', () =>
    confirmDialog({
      title: 'Delete this booking?',
      message: 'The booking and its items are removed permanently.',
      confirmLabel: 'Delete booking',
      onConfirm: async () => {
        await api(`/rentals/${id}`, { method: 'DELETE' });
        toast('Booking deleted');
        location.hash = '#/rentals';
      },
    }),
  );

  on('[data-return]', () =>
    openDialog({
      title: 'Return checklist',
      submitLabel: 'Check in equipment',
      body: returnChecklist(rental),
      onSubmit: async (data) => {
        const lines = rental.items.map((item) => ({
          rentalItemId: item.id,
          returnedGood: Number(data[`${item.id}.good`]),
          damaged: Number(data[`${item.id}.damaged`]),
          missing: Number(data[`${item.id}.missing`]),
          notes: data[`${item.id}.notes`],
        }));
        const { summary } = await api(`/rentals/${id}/return`, { method: 'POST', body: { lines } });
        toast(summary.damageTotal ? `Checked in. Damage charges: ${peso(summary.damageTotal)}` : 'Checked in, no damage');
        ctx.rerender();
      },
    }),
  );

  on('[data-notify]', () => {
    const defaultSubject = rental.overdue
      ? `Overdue notice: ${rental.code} — ${rental.event_name}`
      : `Rental update: ${rental.code} — ${rental.event_name}`;
    const defaultLines = [
      `Hi ${rental.customer_name},`,
      '',
      rental.overdue
        ? `Reminder: Your rental ${rental.code} ("${rental.event_name}") is ${rental.late_days} day(s) overdue. Late penalty: ${peso(rental.penalty_total)} (₱100/day).`
        : `Update for your rental ${rental.code} ("${rental.event_name}", ${fmtRange(rental.start_date, rental.end_date)}).`,
      b.balance > 0 && rental.status !== 'cancelled' ? `Remaining balance due: ${peso(b.balance)}.` : '',
      '',
      'Thank you,',
      'Event Equipment Rental Tracker',
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');

    openDialog({
      title: 'Send email notice',
      submitLabel: 'Send email',
      body: `
        <p class="notice text-xs">${
          emailInfo?.configured
            ? `<strong>Resend API is active</strong> (from ${esc(emailInfo.from)}). On Resend's free tier without a custom domain, you can only send to your verified Resend email.`
            : '<strong>Outbox log mode:</strong> No <code>RESEND_API_KEY</code> is set, so this email will be saved to <code>logs/outbox.log</code>.'
        }</p>
        <div>
          <label class="field-label" for="n-to">Recipient email</label>
          <input class="input" id="n-to" name="to" type="email" required value="${esc(rental.customer_email)}">
        </div>
        <div>
          <label class="field-label" for="n-subject">Subject</label>
          <input class="input" id="n-subject" name="subject" required maxlength="150" value="${esc(defaultSubject)}">
        </div>
        <div>
          <label class="field-label" for="n-text">Message</label>
          <textarea class="input" id="n-text" name="text" rows="5" required maxlength="3000">${esc(defaultLines)}</textarea>
        </div>`,
      onSubmit: async (data) => {
        const res = await api(`/rentals/${id}/notify`, { method: 'POST', body: data });
        if (res.result?.mode === 'resend') {
          toast(`Email sent via Resend (${res.result.id ?? 'ok'})`);
        } else {
          toast('Email saved to logs/outbox.log (no RESEND_API_KEY set)');
        }
      },
    });
  });
}
