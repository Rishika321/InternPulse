const express = require('express');
const bcrypt = require('bcryptjs');
const { signToken } = require('../middleware/auth');
const { sendLockedResponse } = require('../security/loginLimiter');
const { getPasswordProblem } = require('../security/passwordPolicy');

const PORTAL_ROLES = ['intern', 'mentor', 'admin'];
const ROLE_LABELS = { intern: 'Intern', mentor: 'Mentor', admin: 'Admin' };
// Accounts created through registration may only ever be one of these (never admin).
const REGISTRABLE_ROLES = ['intern', 'mentor'];

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function resolveInviteProblem(invite) {
  if (!invite) {
    return { status: 404, error: 'Invitation link is invalid.' };
  }
  if (invite.status === 'used') {
    return { status: 410, error: 'This invitation has already been used.' };
  }
  if (invite.status === 'revoked') {
    return { status: 410, error: 'This invitation has been revoked.' };
  }
  if (invite.status === 'expired') {
    return { status: 410, error: 'This invitation has expired.' };
  }
  return null;
}

function createAuthRouter(userStore, inviteStore, { authenticate }, loginLimiter) {
  const router = express.Router();

  router.post('/login', async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const portalRole = typeof req.body?.portalRole === 'string' ? req.body.portalRole.trim() : '';

      const fields = {};
      if (!email || !isValidEmail(email)) {
        fields.email = 'Please enter a valid email address.';
      }
      if (!password) {
        fields.password = 'Password is required.';
      }
      if (Object.keys(fields).length > 0) {
        return res.status(400).json({ error: 'Please check your login details.', fields });
      }

      // Counted per account (known or not, so responses do not reveal which emails exist).
      const limiterKey = `login:${email}`;
      const attempt = loginLimiter.attempt(limiterKey);
      if (!attempt.allowed) {
        return sendLockedResponse(res, attempt.retryAfterSeconds);
      }

      const user = await userStore.findByEmail(email);
      if (!user) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const passwordMatches = await bcrypt.compare(password, user.passwordHash);
      if (!passwordMatches) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      loginLimiter.reset(limiterKey);

      if (user.disabled) {
        return res.status(403).json({ error: 'This account has been disabled. Contact an administrator.' });
      }

      if (portalRole && PORTAL_ROLES.includes(portalRole) && user.role !== portalRole) {
        const expectedLabel = ROLE_LABELS[portalRole];
        const actualLabel = ROLE_LABELS[user.role] || 'Intern';
        return res.status(403).json({
          error: `This account is registered as ${actualLabel}. Please use the ${actualLabel} login instead of the ${expectedLabel} portal.`,
        });
      }

      const { passwordHash: _removed, ...safeUser } = user;
      const token = signToken(safeUser);
      return res.json({ token, user: safeUser });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/invite', async (req, res, next) => {
    try {
      if (!inviteStore) {
        return res.status(503).json({ error: 'Invitation service is not configured.' });
      }
      const token = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
      if (!token) {
        return res.status(400).json({ error: 'Invitation token is required.' });
      }

      const invite = await inviteStore.findByRawToken(token);
      const problem = resolveInviteProblem(invite);
      if (problem) {
        return res.status(problem.status).json({ error: problem.error });
      }

      return res.json({
        invite: {
          email: invite.email,
          name: invite.name,
          department: invite.department,
          role: invite.role,
          expiresAt: invite.expiresAt,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/register', async (req, res, next) => {
    try {
      const inviteToken =
        typeof req.body?.inviteToken === 'string' ? req.body.inviteToken.trim() : '';

      // Enforce invite-only signup on the backend regardless of client UI state.
      if (!inviteToken) {
        return res.status(403).json({
          error: 'Public registration is disabled. A valid invitation is required.',
        });
      }

      if (!inviteStore) {
        return res.status(503).json({ error: 'Invitation service is not configured.' });
      }

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const departmentInput =
        typeof req.body?.department === 'string' ? req.body.department.trim() : '';

      const fields = {};
      if (!name) {
        fields.name = 'Full name is required.';
      } else if (name.length > 80) {
        fields.name = 'Name must be 80 characters or less.';
      }
      if (!email || !isValidEmail(email)) {
        fields.email = 'Please enter a valid email address.';
      }
      if (!password || password.length < 6) {
        fields.password = 'Password must be at least 6 characters.';
      }
      if (departmentInput.length > 60) {
        fields.department = 'Department must be 60 characters or less.';
      }

      if (Object.keys(fields).length > 0) {
        return res.status(400).json({ error: 'Please check the highlighted fields.', fields });
      }

      const invite = await inviteStore.findByRawToken(inviteToken);
      const problem = resolveInviteProblem(invite);
      if (problem) {
        const statusCode = problem.status === 404 ? 403 : problem.status;
        return res.status(statusCode).json({ error: problem.error });
      }

      // Defence in depth: the role always comes from the validated invite and can never be admin.
      if (!REGISTRABLE_ROLES.includes(invite.role)) {
        return res.status(403).json({ error: 'Invitation link is invalid.' });
      }

      if (invite.email !== email) {
        return res.status(403).json({
          error: 'This invitation was issued for a different email address.',
          fields: { email: 'Email must match the invited address.' },
        });
      }

      const existing = await userStore.findByEmail(email);
      if (existing) {
        return res.status(409).json({
          error: 'An account with this email already exists.',
          fields: { email: 'Email is already registered.' },
        });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const department = departmentInput || invite.department || 'Engineering';

      // Atomically claim the invite so concurrent requests cannot create duplicate accounts.
      const claimedInvite = await inviteStore.consumeByRawToken(inviteToken, email);
      if (!claimedInvite) {
        const latest = await inviteStore.findByRawToken(inviteToken);
        const latestProblem = resolveInviteProblem(latest);
        return res.status(latestProblem ? latestProblem.status : 409).json({
          error: latestProblem?.error || 'This invitation has already been used or is no longer valid.',
        });
      }

      let created;
      try {
        // Role is strictly derived from the invitation record.
        created = await userStore.create({
          name,
          email: claimedInvite.email,
          passwordHash,
          role: REGISTRABLE_ROLES.includes(claimedInvite.role) ? claimedInvite.role : 'intern',
          department,
        });
      } catch (createErr) {
        if (createErr && createErr.code === 11000) {
          return res.status(409).json({
            error: 'An account with this email already exists.',
            fields: { email: 'Email is already registered.' },
          });
        }
        // Release the invitation claim if account creation fails so valid invites aren't lost.
        await inviteStore.releaseConsumption(claimedInvite.id, claimedInvite.usedAt).catch(() => {});
        return next(createErr);
      }

      const token = signToken(created);
      return res.status(201).json({ token, user: created });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', authenticate, (req, res) => {
    res.json({ user: req.user });
  });

  router.post('/change-password', authenticate, async (req, res, next) => {
    try {
      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      const fields = {};
      if (!currentPassword) {
        fields.currentPassword = 'Current password is required.';
      }
      if (!newPassword) {
        fields.newPassword = 'New password is required.';
      } else if (getPasswordProblem(newPassword)) {
        fields.newPassword = getPasswordProblem(newPassword);
      }
      if (!confirmPassword) {
        fields.confirmPassword = 'Please confirm your new password.';
      } else if (newPassword !== confirmPassword) {
        fields.confirmPassword = 'New password and confirmation do not match.';
      }

      if (Object.keys(fields).length > 0) {
        return res.status(400).json({
          error: 'Please check the highlighted password fields.',
          fields,
        });
      }

      // The account is always the authenticated one; no id or email is read from the request.
      const account = await userStore.findByIdWithPassword(req.user.id);
      if (!account) {
        return res.status(401).json({ error: 'Session is no longer valid. Please log in again.' });
      }

      const limiterKey = `password:${req.user.id}`;
      const attempt = loginLimiter.attempt(limiterKey);
      if (!attempt.allowed) {
        return sendLockedResponse(res, attempt.retryAfterSeconds);
      }

      const currentMatches = await bcrypt.compare(currentPassword, account.passwordHash);
      if (!currentMatches) {
        return res.status(400).json({
          error: 'Current password is incorrect.',
          fields: { currentPassword: 'Current password is incorrect.' },
        });
      }
      loginLimiter.reset(limiterKey);

      if (newPassword === currentPassword) {
        return res.status(400).json({
          error: 'New password must be different from your current password.',
          fields: { newPassword: 'Choose a different password from your current one.' },
        });
      }

      const passwordHash = await bcrypt.hash(newPassword, 10);
      await userStore.updatePassword(req.user.id, passwordHash);

      return res.json({ message: 'Password changed successfully.' });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = { createAuthRouter };
