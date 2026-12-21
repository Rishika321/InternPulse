import { apiRequest } from './client';

// Role-scoped dashboard stats (mentor: assigned interns only, intern: own data only).
export function fetchMyStats({ date = '' } = {}) {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  params.set('tzOffset', String(new Date().getTimezoneOffset()));
  return apiRequest(`/api/stats?${params.toString()}`);
}
