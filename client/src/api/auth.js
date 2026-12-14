import { apiRequest } from './client';

export function loginUser({ email, password, portalRole }) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password, portalRole }),
  });
}

export function registerIntern({ name, email, password, department }) {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password, department }),
  });
}

export function fetchCurrentUser() {
  return apiRequest('/api/auth/me');
}

export function changeAdminPassword({ currentPassword, newPassword, confirmPassword }) {
  return apiRequest('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
  });
}
