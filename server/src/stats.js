const { getDateKey, VALID_STATUSES } = require('./storage/updateStore');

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

function parseStatsQuery(query) {
  const tzOffset = Number(query.tzOffset) || 0;
  const requestedDate =
    typeof query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date)
      ? query.date
      : getDateKey(new Date(), tzOffset);
  return { tzOffset, requestedDate };
}

/**
 * Builds dashboard statistics from an already-scoped set of updates and interns.
 * Updates are attributed to interns strictly by userId (never by name).
 */
function computeStats({ updates, interns, tzOffset, requestedDate, storageMode }) {
  const todayUpdates = updates.filter((u) => getDateKey(u.createdAt, tzOffset) === requestedDate);

  const statusBreakdown = { Completed: 0, 'In Progress': 0, Blocked: 0 };
  const todayStatusBreakdown = { Completed: 0, 'In Progress': 0, Blocked: 0 };

  for (const u of updates) {
    const st = VALID_STATUSES.includes(u.status) ? u.status : 'In Progress';
    statusBreakdown[st] += 1;
  }
  for (const u of todayUpdates) {
    const st = VALID_STATUSES.includes(u.status) ? u.status : 'In Progress';
    todayStatusBreakdown[st] += 1;
  }

  const internSummaries = interns.map((intern) => {
    const internUpdates = updates.filter((u) => u.userId && u.userId === intern.id);
    const todaysForIntern = internUpdates.filter(
      (u) => getDateKey(u.createdAt, tzOffset) === requestedDate
    );

    return {
      id: intern.id,
      name: intern.name,
      email: intern.email,
      department: intern.department || 'Engineering',
      mentorId: intern.mentorId || null,
      submittedToday: todaysForIntern.length > 0,
      todayCount: todaysForIntern.length,
      todayStatus: todaysForIntern[0]?.status || null,
      totalUpdates: internUpdates.length,
      lastSubmittedAt: internUpdates[0]?.createdAt || null,
    };
  });

  const pendingInterns = internSummaries.filter((i) => !i.submittedToday);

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

  return {
    date: requestedDate,
    totalInterns: interns.length,
    dailySubmissions: todayUpdates.length,
    submittedInternsToday: interns.length - pendingInterns.length,
    pendingUpdates: pendingInterns.length,
    weeklySubmissions: weeklyDays.reduce((acc, d) => acc + d.total, 0),
    totalUpdates: updates.length,
    statusBreakdown,
    todayStatusBreakdown,
    weeklyActivity: weeklyDays,
    pendingInterns,
    interns: internSummaries,
    recentUpdates: updates.slice(0, 8),
    storageMode,
  };
}

module.exports = { computeStats, parseStatsQuery, shiftDateKey };
