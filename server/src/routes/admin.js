const express = require('express');
const { getDateKey, VALID_STATUSES } = require('../storage/updateStore');

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function shiftDateKey(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatDayShort(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

function formatDayLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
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
      const rawHours = req.body?.expiresInHours;
      const expiresInHours =
        rawHours === undefined || rawHours === null || rawHours === '' ? 72 : Number(rawHours);

      const fields = {};
      if (!email || !isValidEmail(email)) {
        fields.email = 'Please enter a valid intern email address.';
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
        role: 'intern',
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
      const tzOffset = Number(req.query.tzOffset) || 0;
      const requestedDate =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
          ? req.query.date
          : getDateKey(new Date(), tzOffset);

      const [{ updates }, interns] = await Promise.all([
        updateStore.list(),
        userStore.listByRole('intern'),
      ]);

      const todayUpdates = updates.filter(
        (u) => getDateKey(u.createdAt, tzOffset) === requestedDate
      );

      const statusBreakdown = {
        Completed: 0,
        'In Progress': 0,
        Blocked: 0,
      };
      const todayStatusBreakdown = {
        Completed: 0,
        'In Progress': 0,
        Blocked: 0,
      };

      for (const u of updates) {
        const st = VALID_STATUSES.includes(u.status) ? u.status : 'In Progress';
        statusBreakdown[st] += 1;
      }

      for (const u of todayUpdates) {
        const st = VALID_STATUSES.includes(u.status) ? u.status : 'In Progress';
        todayStatusBreakdown[st] += 1;
      }

      // Track per-intern submission stats and pending status for targetDate
      const internSummaries = interns.map((intern) => {
        const internNameLower = intern.name.toLowerCase();
        const internUpdates = updates.filter(
          (u) =>
            (u.userId && u.userId === intern.id) ||
            String(u.internName || '').toLowerCase() === internNameLower
        );
        const todaysForIntern = internUpdates.filter(
          (u) => getDateKey(u.createdAt, tzOffset) === requestedDate
        );

        return {
          id: intern.id,
          name: intern.name,
          email: intern.email,
          department: intern.department || 'Engineering',
          submittedToday: todaysForIntern.length > 0,
          todayCount: todaysForIntern.length,
          todayStatus: todaysForIntern[0]?.status || null,
          totalUpdates: internUpdates.length,
          lastSubmittedAt: internUpdates[0]?.createdAt || null,
        };
      });

      const pendingInterns = internSummaries.filter((i) => !i.submittedToday);

      // Build last 7 days activity (oldest -> requestedDate)
      const weeklyDays = [];
      for (let offset = -6; offset <= 0; offset += 1) {
        const dayKey = shiftDateKey(requestedDate, offset);
        const dayUpdates = updates.filter((u) => getDateKey(u.createdAt, tzOffset) === dayKey);
        weeklyDays.push({
          date: dayKey,
          shortLabel: formatDayShort(dayKey),
          label: formatDayLabel(dayKey),
          total: dayUpdates.length,
          completed: dayUpdates.filter((u) => u.status === 'Completed').length,
          inProgress: dayUpdates.filter((u) => u.status === 'In Progress').length,
          blocked: dayUpdates.filter((u) => u.status === 'Blocked').length,
        });
      }

      const weeklySubmissions = weeklyDays.reduce((acc, d) => acc + d.total, 0);

      res.json({
        date: requestedDate,
        totalInterns: interns.length,
        dailySubmissions: todayUpdates.length,
        submittedInternsToday: interns.length - pendingInterns.length,
        pendingUpdates: pendingInterns.length,
        weeklySubmissions,
        totalUpdates: updates.length,
        statusBreakdown,
        todayStatusBreakdown,
        weeklyActivity: weeklyDays,
        pendingInterns,
        interns: internSummaries,
        recentUpdates: updates.slice(0, 8),
        storageMode: updateStore.mode,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createAdminRouter };
