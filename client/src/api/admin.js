import { apiRequest } from './client';

export function fetchAdminStats({ date = '' } = {}) {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  params.set('tzOffset', String(new Date().getTimezoneOffset()));
  return apiRequest(`/api/admin/stats?${params.toString()}`);
}

export function fetchInvites() {
  return apiRequest('/api/admin/invites');
}

export function createInvite({
  email,
  role = 'intern',
  name = '',
  department = 'Engineering',
  expiresInHours = 72,
}) {
  return apiRequest('/api/admin/invites', {
    method: 'POST',
    body: JSON.stringify({ email, role, name, department, expiresInHours }),
  });
}

export function fetchMentors() {
  return apiRequest('/api/admin/mentors');
}

export function fetchInterns() {
  return apiRequest('/api/admin/interns');
}

export function assignIntern(internId, mentorId) {
  return apiRequest(`/api/admin/interns/${encodeURIComponent(internId)}/mentor`, {
    method: 'PUT',
    body: JSON.stringify({ mentorId }),
  });
}

export function unassignIntern(internId) {
  return apiRequest(`/api/admin/interns/${encodeURIComponent(internId)}/mentor`, {
    method: 'DELETE',
  });
}

export function setUserDisabled(userId, disabled) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ disabled }),
  });
}

export function revokeInvite(inviteId) {
  return apiRequest(`/api/admin/invites/${encodeURIComponent(inviteId)}`, {
    method: 'DELETE',
  });
}

export async function downloadCsvReport({ range = 'daily', date = '', name = '', status = '' } = {}) {
  const params = new URLSearchParams();
  params.set('range', range);
  if (date) params.set('date', date);
  if (name.trim()) params.set('name', name.trim());
  if (status.trim()) params.set('status', status.trim());
  params.set('tzOffset', String(new Date().getTimezoneOffset()));

  const { blob, filename } = await apiRequest(`/api/reports/export?${params.toString()}`, {
    responseType: 'blob',
  });

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return filename;
}
