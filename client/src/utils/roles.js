export const ROLE_LABELS = { admin: 'Admin', mentor: 'Mentor', intern: 'Intern' };

// Landing page for each role after sign-in.
export function homePathForRole(role) {
  if (role === 'admin') return '/admin';
  if (role === 'mentor') return '/mentor';
  return '/';
}
