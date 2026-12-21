const bcrypt = require('bcryptjs');

// Test-only credentials. These exist solely inside the automated test suite and are never
// used by application code. The application has no built-in or default accounts.
const TEST_ADMIN_PASSWORD = 'Admin@123';
const TEST_INTERN_PASSWORD = 'Intern@123';
const TEST_MENTOR_PASSWORD = 'Mentor@123';

async function seedTestUsers(userStore) {
  const adminHash = await bcrypt.hash(TEST_ADMIN_PASSWORD, 4);
  const internHash = await bcrypt.hash(TEST_INTERN_PASSWORD, 4);

  const users = [
    { name: 'Sarah Jenkins', email: 'admin@company.com', passwordHash: adminHash, role: 'admin', department: 'Engineering Management' },
    { name: 'Aarav Patel', email: 'aarav@company.com', passwordHash: internHash, role: 'intern', department: 'Frontend' },
    { name: 'Maya Lin', email: 'maya@company.com', passwordHash: internHash, role: 'intern', department: 'Backend' },
    { name: 'Liam Chen', email: 'liam@company.com', passwordHash: internHash, role: 'intern', department: 'Platform' },
  ];
  for (const user of users) {
    await userStore.create(user);
  }
}

async function createTestMentor(userStore, { name, email }) {
  const passwordHash = await bcrypt.hash(TEST_MENTOR_PASSWORD, 4);
  return userStore.create({ name, email, passwordHash, role: 'mentor', department: 'Engineering' });
}

module.exports = {
  TEST_ADMIN_PASSWORD,
  TEST_INTERN_PASSWORD,
  TEST_MENTOR_PASSWORD,
  seedTestUsers,
  createTestMentor,
};
