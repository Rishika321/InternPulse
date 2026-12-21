const express = require('express');
const { computeStats, parseStatsQuery } = require('../stats');

// Roles an invitation may create. 'admin' is intentionally absent.
const INVITABLE_ROLES = ['intern', 'mentor'];

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function createAdminRouter({ updateStore, userStore, inviteStore }, { authenticate, authorize }) {
  const router = express.Router();

  router.use(authenticate, authorize('admin'));

  router.get('/invites', async (_req, res, next) => {
    try {
      if (!inviteStore) {
        return res.status(503).json({ error: 'Invitation service is not configured.' });
      }
      const invites = await inviteStore.list();
      return res.json({ invites });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/invites', async (req, res, next) => {
    try {
      if (!inviteStore) {
        return res.status(503).json({ error: 'Invitation service is not configured.' });
      }
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const department =
        typeof req.body?.department === 'string' && req.body.department.trim()
          ? req.body.department.trim()
          : 'Engineering';
      // The admin explicitly picks the invitation role. Omitted => 'intern' (backwards compatible).
      // Anything outside the allow-list (including 'admin') is rejected.
      const rawRole = req.body?.role;
      const role =
        rawRole === undefined || rawRole === null || rawRole === ''
          ? 'intern'
          : typeof rawRole === 'string'
            ? rawRole.trim().toLowerCase()
            : '';
      const rawHours = req.body?.expiresInHours;
      const expiresInHours =
        rawHours === undefined || rawHours === null || rawHours === '' ? 72 : Number(rawHours);

      const fields = {};
      if (!INVITABLE_ROLES.includes(role)) {
        fields.role = 'Role must be either "intern" or "mentor".';
      }
      if (!email || !isValidEmail(email)) {
        fields.email = 'Please enter a valid email address.';
      }
      if (name.length > 80) {
        fields.name = 'Name must be 80 characters or less.';
      }
      if (department.length > 60) {
        fields.department = 'Department must be 60 characters or less.';
      }
      if (!Number.isFinite(expiresInHours) || expiresInHours < 1 || expiresInHours > 720) {
        fields.expiresInHours = 'Expiry must be between 1 and 720 hours.';
      }

      if (Object.keys(fields).length > 0) {
        return res.status(400).json({ error: 'Please check the invitation fields.', fields });
      }

      const existingUser = await userStore.findByEmail(email);
      if (existingUser) {
        return res.status(409).json({
          error: 'An account with this email already exists.',
          fields: { email: 'This email is already registered.' },
        });
      }

      const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);
      const { invite, rawToken } = await inviteStore.create({
        email,
        name,
        department,
        role,
        invitedBy: { id: req.user.id, name: req.user.name },
        expiresAt,
      });

      return res.status(201).json({
        invite,
        inviteToken: rawToken,
        invitePath: `/login?invite=${rawToken}`,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/invites/:id', async (req, res, next) => {
    try {
      if (!inviteStore) {
        return res.status(503).json({ error: 'Invitation service is not configured.' });
      }
      const result = await inviteStore.revokeById(req.params.id);
      if (result.status === 'not_found') {
        return res.status(404).json({ error: 'Invitation not found.' });
      }
      if (result.status === 'already_used') {
        return res.status(400).json({ error: 'Cannot revoke an invitation that has already been used.' });
      }
      if (result.status === 'already_revoked') {
        return res.status(400).json({ error: 'Invitation is already revoked.' });
      }
      return res.json({ invite: result.invite });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/stats', async (req, res, next) => {
    try {
      const { tzOffset, requestedDate } = parseStatsQuery(req.query);
      const [{ updates }, interns] = await Promise.all([
        updateStore.list(),
        userStore.listByRole('intern'),
      ]);
      res.json(
        computeStats({
          updates,
          interns,
          tzOffset,
          requestedDate,
          storageMode: updateStore.mode,
        })
      );
    } catch (err) {
      next(err);
    }
  });

  // ---- Mentor / intern management ----------------------------------------------------

  function toPublicUser(u) {
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      department: u.department,
      mentorId: u.mentorId || null,
      disabled: Boolean(u.disabled),
      createdAt: u.createdAt,
    };
  }

  router.get('/mentors', async (_req, res, next) => {
    try {
      const [mentors, interns] = await Promise.all([
        userStore.listByRole('mentor'),
        userStore.listByRole('intern'),
      ]);
      res.json({
        mentors: mentors.map((m) => ({
          ...toPublicUser(m),
          internCount: interns.filter((i) => i.mentorId === m.id).length,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/interns', async (_req, res, next) => {
    try {
      const [mentors, interns] = await Promise.all([
        userStore.listByRole('mentor'),
        userStore.listByRole('intern'),
      ]);
      const mentorNames = new Map(mentors.map((m) => [m.id, m.name]));
      res.json({
        interns: interns.map((i) => ({
          ...toPublicUser(i),
          mentorName: i.mentorId ? mentorNames.get(i.mentorId) || null : null,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  async function loadIntern(req, res) {
    const intern = await userStore.findById(req.params.id);
    if (!intern || intern.role !== 'intern') {
      res.status(404).json({ error: 'Intern not found.' });
      return null;
    }
    return intern;
  }

  // Assign or reassign an intern to a mentor. An intern has at most one mentor, so this
  // replaces any previous assignment.
  router.put('/interns/:id/mentor', async (req, res, next) => {
    try {
      const intern = await loadIntern(req, res);
      if (!intern) return null;

      const mentorId = typeof req.body?.mentorId === 'string' ? req.body.mentorId.trim() : '';
      if (!mentorId) {
        return res.status(400).json({
          error: 'mentorId is required. Use DELETE to unassign.',
          fields: { mentorId: 'Choose a mentor.' },
        });
      }
      const mentor = await userStore.findById(mentorId);
      if (!mentor || mentor.role !== 'mentor') {
        return res.status(400).json({
          error: 'mentorId must reference an existing mentor account.',
          fields: { mentorId: 'Selected user is not a mentor.' },
        });
      }
      if (mentor.disabled) {
        return res.status(400).json({
          error: 'Cannot assign interns to a disabled mentor.',
          fields: { mentorId: 'This mentor account is disabled.' },
        });
      }

      const updated = await userStore.updateUser(intern.id, { mentorId: mentor.id });
      return res.json({ intern: toPublicUser(updated), mentor: toPublicUser(mentor) });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/interns/:id/mentor', async (req, res, next) => {
    try {
      const intern = await loadIntern(req, res);
      if (!intern) return null;
      const updated = await userStore.updateUser(intern.id, { mentorId: null });
      return res.json({ intern: toPublicUser(updated) });
    } catch (err) {
      return next(err);
    }
  });

  // Enable / disable a mentor or intern account. Admin accounts cannot be changed here.
  router.patch('/users/:id', async (req, res, next) => {
    try {
      const target = await userStore.findById(req.params.id);
      if (!target || !['mentor', 'intern'].includes(target.role)) {
        return res.status(404).json({ error: 'User not found.' });
      }
      if (typeof req.body?.disabled !== 'boolean') {
        return res.status(400).json({
          error: 'disabled must be true or false.',
          fields: { disabled: 'Provide true or false.' },
        });
      }
      const updated = await userStore.updateUser(target.id, { disabled: req.body.disabled });
      return res.json({ user: toPublicUser(updated) });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = { createAdminRouter };
