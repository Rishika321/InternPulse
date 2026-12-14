import { apiRequest } from './client';

export function fetchAdminStats({ date = '' } = {}) {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  params.set('tzOffset', String(new Date().getTimezoneOffset()));
  return apiRequest(`/api/admin/stats?${params.toString()}`);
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
