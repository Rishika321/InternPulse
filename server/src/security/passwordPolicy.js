// Passwords of the old demo accounts. They are public (repository history), so they are listed
// here only to refuse them and to let the cleanup script detect accounts that still use them.
const PUBLICLY_LEAKED_PASSWORDS = ['Admin@123', 'Intern@123'];

/** Returns an error message for a weak new password, or null when it is acceptable. */
function getPasswordProblem(password) {
  if (password.length < 8) return 'New password must be at least 8 characters long.';
  // bcrypt silently ignores everything after 72 bytes.
  if (Buffer.byteLength(password, 'utf8') > 72) return 'New password is too long (maximum 72 bytes).';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'New password must include at least one letter and one number.';
  }
  if (PUBLICLY_LEAKED_PASSWORDS.includes(password)) {
    return 'This password has been publicly exposed. Choose a different one.';
  }
  return null;
}

module.exports = { getPasswordProblem, PUBLICLY_LEAKED_PASSWORDS };
