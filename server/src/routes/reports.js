const express = require('express');
const { getDateKey } = require('../storage/updateStore');

function shiftDateKey(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function escapeCsvCell(value) {
  let str = String(value ?? '');
  // Guard against spreadsheet formula injection
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

function formatUpdatesAsCsv(updates, tzOffset = 0) {
  const headers = [
    'Date',
    'Timestamp (ISO)',
    'Intern Name',
    'Status',
    'Did Today',
    'Plan Tomorrow',
    'Blockers',
    'Admin Feedback',
  ];

  const rows = updates.map((u) => {
    const feedbackText = (u.comments || [])
      .map((c) => `${c.authorName}: ${c.text}`)
      .join(' | ');
    return [
      getDateKey(u.createdAt, tzOffset),
      u.createdAt || '',
      u.internName || '',
      u.status || 'In Progress',
      u.didToday || '',
      u.planTomorrow || '',
      u.blockers || '',
      feedbackText,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return `\uFEFF${headers.map(escapeCsvCell).join(',')}\r\n${rows.join('\r\n')}\r\n`;
}

function createReportsRouter(updateStore, { authenticate }) {
  const router = express.Router();

  router.use(authenticate);

  router.get('/export', async (req, res, next) => {
    try {
      const range = req.query.range === 'weekly' ? 'weekly' : 'daily';
      const tzOffset = Number(req.query.tzOffset) || 0;
      const name = typeof req.query.name === 'string' ? req.query.name : '';
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      const targetDate =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
          ? req.query.date
          : getDateKey(new Date(), tzOffset);

      const listParams = {
        name,
        status,
        tzOffset,
      };

      if (range === 'daily') {
        listParams.date = targetDate;
      } else {
        listParams.fromDate = shiftDateKey(targetDate, -6);
        listParams.toDate = targetDate;
      }

      const result = await updateStore.list(listParams);
      let updates = result.updates;

      // Role-based access: non-admin users can only export their own updates
      if (req.user.role !== 'admin') {
        const userId = req.user.id;
        const userNameLower = req.user.name.toLowerCase();
        updates = updates.filter(
          (item) =>
            (item.userId && item.userId === userId) ||
            String(item.internName || '').toLowerCase() === userNameLower
        );
      }

      const csv = formatUpdatesAsCsv(updates, tzOffset);
      const filename =
        range === 'daily'
          ? `intern-updates-daily-${targetDate}.csv`
          : `intern-updates-weekly-${shiftDateKey(targetDate, -6)}-to-${targetDate}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = {
  createReportsRouter,
  formatUpdatesAsCsv,
};
