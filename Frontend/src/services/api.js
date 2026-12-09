const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:7001/api';

let _onUnauthorized = null;
export function setUnauthorizedHandler(fn) { _onUnauthorized = fn; }

async function requestJSON(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
  } catch {
    return null; // error de red
  }

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (response.status === 401) {
    if (_onUnauthorized) _onUnauthorized();
    return null;
  }

  if (!response.ok) return null;

  return data;
}

// Igual que requestJSON pero devuelve también el mensaje de error del servidor
export async function requestWithStatus(path, options = {}) {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (response.status === 401 && _onUnauthorized && !path.includes('/crm')) _onUnauthorized();
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: { message: 'Sin conexión con el servidor.' } };
  }
}

// A3: crea en el CRM la propiedad de una captación (queda en tasación y vinculada)
export function checkCrmAccess() {
  return requestWithStatus('/reception/crm-access');
}

// A2 / X2: clientes y la misma persona en el CRM
export function getClientCrm(id) {
  return requestWithStatus(`/clients/${id}/crm`);
}
export function searchCrmPeople(q) {
  return requestWithStatus(`/clients/crm-search?q=${encodeURIComponent(q || '')}`);
}
export function getCrmPersonPrefill(key) {
  return requestWithStatus(`/clients/crm-person?key=${encodeURIComponent(key || '')}`);
}
export function markClientMatchesSeen(id) {
  return requestWithStatus(`/clients/${id}/matches-seen`, { method: 'POST', body: '{}' });
}

export function createReceptionInCrm(num, body) {
  return requestWithStatus(`/reception/${num}/crm`, { method: 'POST', body: JSON.stringify(body || {}) });
}

export async function getSession() {
  return requestJSON('/sessions/online');
}

export async function login(email, password) {
  return requestJSON('/sessions/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function logout() {
  return requestJSON('/sessions/logout', { method: 'DELETE' });
}

export async function fetchCollection(resource, params) {
  const qs = params ? `?${new URLSearchParams(params).toString()}` : '';
  return requestJSON(`/${resource}${qs}`);
}

export async function getLinkPreview(url) {
  return requestJSON(`/link-preview?${new URLSearchParams({ url }).toString()}`);
}

export async function getPropertyPreview(ref) {
  return requestJSON(`/link-preview?${new URLSearchParams({ ref }).toString()}`);
}

export async function getNotifications() {
  return requestJSON('/notifications');
}

export async function markNotificationRead(id) {
  return requestJSON(`/notifications/${id}/read`, { method: 'PUT' });
}

export async function markAllNotificationsRead() {
  return requestJSON('/notifications/read-all', { method: 'PUT' });
}

export async function createResource(resource, payload) {
  return requestJSON(`/${resource}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateResource(resource, id, payload) {
  return requestJSON(`/${resource}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteResource(resource, id) {
  return requestJSON(`/${resource}/${id}`, {
    method: 'DELETE',
  });
}

export { API_BASE };