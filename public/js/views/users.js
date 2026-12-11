import { api } from '../api.js';
import { confirmDialog, emptyState, esc, field, fmtDate, openDialog, toast } from '../ui.js';

const ROLE_LABEL = { owner: 'Owner', staff: 'Staff', customer: 'Customer' };

function userForm(user, { canPickRole, isNew }) {
  return `
    ${field({ label: 'Full name', name: 'name', value: user.name, required: true, attrs: 'minlength="2" maxlength="80"' })}
    <div class="grid gap-4 sm:grid-cols-2">
      ${field({ label: 'Email', name: 'email', type: 'email', value: user.email, required: true })}
      ${field({ label: 'Mobile number', name: 'phone', type: 'tel', value: user.phone ?? '' })}
    </div>
    ${
      canPickRole
        ? `<div><label class="field-label" for="f-role">Role</label><select class="input" id="f-role" name="role">
            ${Object.entries(ROLE_LABEL).map(([v, l]) => `<option value="${v}" ${user.role === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`
        : '<input type="hidden" name="role" value="customer">'
    }
    ${field({
      label: isNew ? 'Password' : 'New password',
      name: 'password',
      type: 'password',
      required: isNew,
      attrs: 'autocomplete="new-password" minlength="8"',
      hint: isNew ? 'At least 8 characters with a letter and a number.' : 'Leave blank to keep the current password.',
    })}`;
}

export async function render(ctx) {
  const { main, user, query } = ctx;
  const owner = user.role === 'owner';
  const role = owner ? (query.role ?? '') : 'customer';
  const q = query.q ?? '';
  const { users } = await api(`/users?${new URLSearchParams({ ...(role && { role }), ...(q && { q }) })}`);

  main.innerHTML = `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <h1 class="text-4xl">${owner ? 'People' : 'Customers'}</h1>
      <button class="btn-primary" data-add>${owner ? 'Add person' : 'Add customer'}</button>
    </div>
    <div class="mt-5 flex flex-wrap items-center gap-2">
      ${owner ? `<nav class="flex flex-wrap gap-1" aria-label="Filter by role">${[['', 'Everyone'], ['owner', 'Owners'], ['staff', 'Staff'], ['customer', 'Customers']]
        .map(([v, l]) => `<a class="btn-sm btn ${v === role ? 'bg-ink-800 text-white' : 'btn-secondary'}" href="#/users?${new URLSearchParams({ ...(v && { role: v }), ...(q && { q }) })}">${l}</a>`)
        .join('')}</nav>` : ''}
      <form class="ml-auto flex gap-2" data-search role="search">
        <label class="sr-only" for="u-q">Search people</label>
        <input class="input py-1.5" id="u-q" name="q" value="${esc(q)}" placeholder="Name, email or phone">
        <button class="btn-secondary">Search</button>
      </form>
    </div>
    ${
      users.length === 0
        ? `<div class="mt-4">${emptyState('Nobody matches this search.')}</div>`
        : `<div class="panel mt-4 overflow-x-auto"><table class="table"><thead><tr><th>Name</th><th>Contact</th><th>Role</th><th class="text-right">Rentals</th><th>Since</th>${owner ? '<th></th>' : ''}</tr></thead><tbody>
          ${users
            .map(
              (u) => `<tr><td class="font-semibold">${esc(u.name)}</td><td>${esc(u.email)}<p class="muted text-xs">${esc(u.phone ?? '')}</p></td>
              <td>${ROLE_LABEL[u.role]}</td><td class="text-right">${u.role === 'customer' ? u.rental_count : '—'}</td><td class="whitespace-nowrap">${esc(fmtDate(u.created_at))}</td>
              ${owner ? `<td class="text-right whitespace-nowrap"><button class="btn-secondary btn-sm" data-edit="${u.id}">Edit</button>
                ${u.id !== user.id ? `<button class="btn-danger btn-sm" data-delete="${u.id}">Delete</button>` : ''}</td>` : ''}</tr>`,
            )
            .join('')}</tbody></table></div><p class="muted mt-2 text-sm">${users.length} ${users.length === 1 ? 'person' : 'people'}</p>`
    }`;

  main.querySelector('[data-search]').addEventListener('submit', (event) => {
    event.preventDefault();
    const term = new FormData(event.currentTarget).get('q').trim();
    location.hash = `#/users?${new URLSearchParams({ ...(owner && role && { role }), ...(term && { q: term }) })}`;
  });

  main.querySelector('[data-add]').addEventListener('click', () =>
    openDialog({
      title: owner ? 'Add person' : 'Add customer',
      submitLabel: 'Create account',
      body: userForm({ role: 'customer' }, { canPickRole: owner, isNew: true }),
      onSubmit: async (data) => {
        await api('/users', { method: 'POST', body: data });
        toast('Account created');
        ctx.rerender();
      },
    }),
  );

  main.addEventListener('click', (event) => {
    const editId = Number(event.target.closest('[data-edit]')?.dataset.edit);
    const deleteId = Number(event.target.closest('[data-delete]')?.dataset.delete);
    if (editId) {
      const person = users.find((u) => u.id === editId);
      openDialog({
        title: `Edit ${person.name}`,
        submitLabel: 'Save changes',
        body: userForm(person, { canPickRole: true, isNew: false }),
        onSubmit: async (data) => {
          await api(`/users/${editId}`, { method: 'PUT', body: data });
          toast('Changes saved');
          ctx.rerender();
        },
      });
    }
    if (deleteId) {
      const person = users.find((u) => u.id === deleteId);
      confirmDialog({
        title: `Delete ${person.name}?`,
        message: 'The account is removed permanently. Customers with rental history cannot be deleted.',
        confirmLabel: 'Delete account',
        onConfirm: async () => {
          await api(`/users/${deleteId}`, { method: 'DELETE' });
          toast('Account deleted');
          ctx.rerender();
        },
      });
    }
  });
}
