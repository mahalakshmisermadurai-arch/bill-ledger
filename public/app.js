async function api(path, opts) {
  const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts));
  if (res.status === 401) { window.location.href = '/login.html'; return null; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function requireRole(expectedRole) {
  const me = await api('/api/me');
  if (!me) return null;
  if (me.role !== expectedRole) {
    const dest = me.role === 'manager' ? '/manager.html' : me.role === 'validation' ? '/validation.html' : '/cheque.html';
    window.location.href = dest;
    return null;
  }
  document.querySelectorAll('[data-user-name]').forEach(el => el.textContent = me.name);
  return me;
}

function wireLogout() {
  document.querySelectorAll('[data-logout]').forEach(el => {
    el.addEventListener('click', async () => {
      await api('/api/logout', { method: 'POST' });
      window.location.href = '/login.html';
    });
  });
}

function statusBadge(text) {
  const cls = /validated|paid|verified/i.test(text) && !/not/i.test(text) ? 'good'
    : /pending|not /i.test(text) ? 'pending' : 'pending';
  return `<span class="badge ${cls}">${text}</span>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
