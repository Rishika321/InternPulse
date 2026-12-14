const express = require('express');
const bcrypt = require('bcryptjs');
const { signToken } = require('../middleware/auth');

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function createAuthRouter(userStore, { authenticate, authorize }) {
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

      const user = await userStore.findByEmail(email);
      if (!user) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const passwordMatches = await bcrypt.compare(password, user.passwordHash);
      if (!passwordMatches) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      if (portalRole && ['intern', 'admin'].includes(portalRole) && user.role !== portalRole) {
        const expectedLabel = portalRole === 'admin' ? 'Admin' : 'Intern';
        const actualLabel = user.role === 'admin' ? 'Admin' : 'Intern';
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

  router.post('/register', async (req, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const department =
        typeof req.body?.department === 'string' && req.body.department.trim()
          ? req.body.department.trim()
          : 'Engineering';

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
      if (department.length > 60) {
        fields.department = 'Department must be 60 characters or less.';
      }

      if (Object.keys(fields).length > 0) {
        return res.status(400).json({ error: 'Please check the highlighted fields.', fields });
      }

      const existing = await userStore.findByEmail(email);
      if (existing) {
        return res.status(409).json({
          error: 'An account with this email already exists.',
          fields: { email: 'Email is already registered.' },
        });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      // Public self-registration is strictly scoped to intern role.
      const created = await userStore.create({
        name,
        email,
        passwordHash,
        role: 'intern',
        department,
      });

      const token = signToken(created);
      return res.status(201).json({ token, user: created });
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({
          error: 'An account with this email already exists.',
          fields: { email: 'Email is already registered.' },
        });
      }
      return next(err);
    }
  });

  router.get('/me', authenticate, (req, res) => {
    res.json({ user: req.user });
  });

  router.post('/change-password', authenticate, authorize('admin'), async (req, res, next) => {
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
      } else if (newPassword.length < 8) {
        fields.newPassword = 'New password must be at least 8 characters long.';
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

      const adminUser = await userStore.findByIdWithPassword(req.user.id);
      if (!adminUser || adminUser.role !== 'admin') {
        return res.status(403).json({ error: 'Only authenticated admins can change their password.' });
      }

      const currentMatches = await bcrypt.compare(currentPassword, adminUser.passwordHash);
      if (!currentMatches) {
        return res.status(400).json({
          error: 'Current password is incorrect.',
          fields: { currentPassword: 'Current password is incorrect.' },
        });
      }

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
