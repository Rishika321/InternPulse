import { apiRequest } from './client';

export function fetchUpdates({ name = '', date = '', status = '' } = {}) {
  const params = new URLSearchParams();
  if (name.trim()) params.set('name', name.trim());
  if (date.trim()) params.set('date', date.trim());
  if (status.trim()) params.set('status', status.trim());
  params.set('tzOffset', String(new Date().getTimezoneOffset()));

  const query = params.toString();
  return apiRequest(`/api/updates${query ? `?${query}` : ''}`);
}

export function fetchTodayUpdate() {
  return apiRequest('/api/updates/today');
}

export function createUpdate(payload) {
  return apiRequest('/api/updates', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function addUpdateFeedback(updateId, text) {
  return apiRequest(`/api/updates/${encodeURIComponent(updateId)}/feedback`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function editUpdate(updateId, changes) {
  return apiRequest(`/api/updates/${encodeURIComponent(updateId)}`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  });
}

export function deleteUpdate(updateId) {
  return apiRequest(`/api/updates/${encodeURIComponent(updateId)}`, {
    method: 'DELETE',
  });
}
