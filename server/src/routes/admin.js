const express = require('express');
const { getDateKey, VALID_STATUSES } = require('../storage/updateStore');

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

function createAdminRouter({ updateStore, userStore }, { authenticate, authorize }) {
  const router = express.Router();

  router.use(authenticate, authorize('admin'));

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
