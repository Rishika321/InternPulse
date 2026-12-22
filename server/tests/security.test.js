const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, NOON_IST } = require('./helpers/server');
const { resolveAllowedOrigins } = require('../src/security/cors');
const { createLoginLimiter } = require('../src/security/loginLimiter');
const { TEST_ADMIN_PASSWORD, TEST_INTERN_PASSWORD, TEST_MENTOR_PASSWORD } = require('./helpers/fixtures');

const MINUTE = 60 * 1000;
const ACCOUNTS = [
  ['admin@company.com', TEST_ADMIN_PASSWORD],
  ['alpha@company.com', TEST_MENTOR_PASSWORD],
  ['aarav@company.com', TEST_INTERN_PASSWORD],
];

function run(name, fn, options = { time: NOON_IST }) {
  test(name, async () => {
    const ctx = await startServer({ ...options });
    try {
      await fn(ctx);
    } finally {
      await ctx.cleanup();
    }
  });
}

async function fail(ctx, email, times) {
  const statuses = [];
  for (let i = 0; i < times; i += 1) statuses.push((await ctx.login(email, 'wrong-password')).status);
  return statuses;
}

// ---------------------------------------------------------------- login protection

run('five failures are counted, then every further attempt is blocked (all roles)', async (c) => {
  for (const [email, password] of ACCOUNTS) {
    assert.deepEqual(await fail(c, email, 5), [401, 401, 401, 401, 401]);
    const blocked = await c.login(email, password); // even the correct password
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get('retry-after'), String(15 * 60));
    assert.match(blocked.body.error, /15 minutes/);
    assert.equal((await c.login(email.toUpperCase(), 'wrong')).status, 429);
  }
});

run('login works again once the lockout expires; blocked attempts do not extend it', async (c) => {
  const [email, password] = ACCOUNTS[2];
  await fail(c, email, 5);
  c.clock.time += 14 * MINUTE;
  assert.equal((await c.login(email, password)).status, 429);
  c.clock.time += MINUTE;
  assert.equal((await c.login(email, password)).status, 200);
});

run('a successful login resets the counter', async (c) => {
  const [email, password] = ACCOUNTS[2];
  await fail(c, email, 4);
  assert.equal((await c.login(email, password)).status, 200);
  assert.deepEqual(await fail(c, email, 4), [401, 401, 401, 401]);
  assert.equal((await c.login(email, password)).status, 200);
});

run('failures older than 15 minutes no longer count', async (c) => {
  const [email, password] = ACCOUNTS[2];
  await fail(c, email, 4);
  c.clock.time += 16 * MINUTE;
  assert.deepEqual(await fail(c, email, 4), [401, 401, 401, 401]);
  assert.equal((await c.login(email, password)).status, 200);
});

run('one locked account does not affect others, and unknown emails behave the same', async (c) => {
  assert.deepEqual(await fail(c, 'nobody@company.com', 6), [401, 401, 401, 401, 401, 429]);
  for (const [email, password] of ACCOUNTS) assert.equal((await c.login(email, password)).status, 200);
});

run('parallel guesses cannot exceed the limit', async (c) => {
  const results = await Promise.all(Array.from({ length: 12 }, () => c.login('maya@company.com', 'wrong')));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
  assert.equal(results.filter((r) => r.status === 429).length, 7);
});

test('limiter memory is bounded and keeps active lockouts', () => {
  const limiter = createLoginLimiter({ maxKeys: 3 });
  for (let i = 0; i < 5; i += 1) limiter.attempt('locked');
  for (let i = 0; i < 20; i += 1) limiter.attempt(`key-${i}`);
  assert.equal(limiter.attempt('locked').allowed, false);
});

// ---------------------------------------------------------------- password change

const change = (c, token, currentPassword, newPassword, extra = {}) =>
  c.request(token, 'POST', '/api/auth/change-password', {
    currentPassword,
    newPassword,
    confirmPassword: newPassword,
    ...extra,
  });

run('mentors and interns can change their own password', async (c) => {
  for (const [email, password] of ACCOUNTS.slice(1)) {
    const token = await c.tokenFor(email, password);
    const before = (await c.userStore.findByEmail(email)).passwordHash;
    assert.equal((await change(c, token, password, 'Fresh-pass-2026')).status, 200);
    const after = (await c.userStore.findByEmail(email)).passwordHash;
    assert.notEqual(after, before);
    assert.match(after, /^\$2[aby]\$/);
    assert.equal((await c.login(email, password)).status, 401);
    assert.equal((await c.login(email, 'Fresh-pass-2026')).status, 200);
  }
});

run('password change requires all fields, a correct current password and a strong new one', async (c) => {
  const token = await c.tokenFor('aarav@company.com', TEST_INTERN_PASSWORD);
  const empty = await c.request(token, 'POST', '/api/auth/change-password', {});
  assert.equal(empty.status, 400);
  assert.deepEqual(Object.keys(empty.body.fields).sort(), ['confirmPassword', 'currentPassword', 'newPassword']);
  for (const weak of ['short1', 'onlyletters', '1234567890', `a1${'x'.repeat(80)}`, 'Admin@123']) {
    const res = await change(c, token, TEST_INTERN_PASSWORD, weak);
    assert.equal(res.status, 400, weak);
    assert.ok(res.body.fields.newPassword, weak);
  }
  const mismatch = await change(c, token, TEST_INTERN_PASSWORD, 'Fresh-pass-2026', { confirmPassword: 'other' });
  assert.ok(mismatch.body.fields.confirmPassword);
  assert.ok((await change(c, token, 'wrong', 'Fresh-pass-2026')).body.fields.currentPassword);
  assert.equal((await change(c, null, TEST_INTERN_PASSWORD, 'Fresh-pass-2026')).status, 401);
  assert.equal((await c.login('aarav@company.com', TEST_INTERN_PASSWORD)).status, 200);
});

run("password change ignores attempts to target another user's account", async (c) => {
  const token = await c.tokenFor('aarav@company.com', TEST_INTERN_PASSWORD);
  const maya = await c.userStore.findByEmail('maya@company.com');
  const res = await change(c, token, TEST_INTERN_PASSWORD, 'Fresh-pass-2026', {
    userId: maya.id,
    email: 'maya@company.com',
  });
  assert.equal(res.status, 200);
  assert.equal((await c.userStore.findByEmail('maya@company.com')).passwordHash, maya.passwordHash);
});

run('guessing the current password is rate limited', async (c) => {
  const token = await c.tokenFor('aarav@company.com', TEST_INTERN_PASSWORD);
  for (let i = 0; i < 5; i += 1) assert.equal((await change(c, token, 'wrong', 'Fresh-pass-2026')).status, 400);
  assert.equal((await change(c, token, TEST_INTERN_PASSWORD, 'Fresh-pass-2026')).status, 429);
});

// ---------------------------------------------------------------- CORS

const originHeader = async (c, origin) =>
  (await c.request(null, 'GET', '/api/health', undefined, { Origin: origin })).headers.get(
    'access-control-allow-origin'
  );

run('production allows only the official frontend', async (c) => {
  assert.equal(await originHeader(c, 'https://intern-pulse.vercel.app'), 'https://intern-pulse.vercel.app');
  assert.equal(await originHeader(c, 'https://evil.example'), null);
  assert.equal(await originHeader(c, 'http://localhost:5173'), null);
}, { env: { NODE_ENV: 'production' } });

run('CORS_ORIGINS configures the allow-list, including preflight', async (c) => {
  assert.equal(await originHeader(c, 'http://localhost:3000'), 'http://localhost:3000');
  assert.equal(await originHeader(c, 'https://intern-pulse.vercel.app'), null);
  const preflight = await fetch(`${c.baseUrl}/api/updates`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:3000',
      'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:3000');
}, { env: { CORS_ORIGINS: 'http://localhost:3000/' } });

test('wildcard origins are rejected and development defaults include Vite', () => {
  assert.throws(() => resolveAllowedOrigins({ CORS_ORIGINS: '*' }), /wildcards/);
  assert.ok(resolveAllowedOrigins({}).includes('http://localhost:5173'));
});
