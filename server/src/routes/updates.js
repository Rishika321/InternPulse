const express = require('express');
const { VALID_STATUSES } = require('../storage/updateStore');
const {
  getVisibleOwnerIds,
  canViewUpdate,
  canModifyUpdate,
} = require('../access');

const LIMITS = {
  internName: 80,
  didToday: 2000,
  planTomorrow: 2000,
  blockers: 2000,
  feedback: 1000,
};

function validatePayload(body, fallbackName = '') {
  const errors = {};
  const rawName = typeof body?.internName === 'string' ? body.internName.trim() : '';
  const internName = rawName || String(fallbackName || '').trim();
  const didToday = typeof body?.didToday === 'string' ? body.didToday.trim() : '';
  const planTomorrow = typeof body?.planTomorrow === 'string' ? body.planTomorrow.trim() : '';
  const blockers = typeof body?.blockers === 'string' ? body.blockers.trim() : '';
  const rawStatus = typeof body?.status === 'string' ? body.status.trim() : '';
  const status = rawStatus || (blockers ? 'Blocked' : 'In Progress');

  if (!internName) {
    errors.internName = 'Intern name is required.';
  } else if (internName.length > LIMITS.internName) {
    errors.internName = `Intern name must be ${LIMITS.internName} characters or less.`;
  }

  if (!didToday) {
    errors.didToday = 'Please describe what you did today.';
  } else if (didToday.length > LIMITS.didToday) {
    errors.didToday = `Today's summary must be ${LIMITS.didToday} characters or less.`;
  }

  if (!planTomorrow) {
    errors.planTomorrow = 'Please describe what you plan for tomorrow.';
  } else if (planTomorrow.length > LIMITS.planTomorrow) {
    errors.planTomorrow = `Tomorrow's plan must be ${LIMITS.planTomorrow} characters or less.`;
  }

  if (blockers.length > LIMITS.blockers) {
    errors.blockers = `Blockers must be ${LIMITS.blockers} characters or less.`;
  }

  if (!VALID_STATUSES.includes(status)) {
    errors.status = `Status must be one of: ${VALID_STATUSES.join(', ')}.`;
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    data: { internName, didToday, planTomorrow, blockers, status },
  };
}

function createUpdatesRouter(store, userStore, { authenticate, authorize }, updateLock) {
  const router = express.Router();

  router.use(authenticate);

  // Loads an update and returns it only if the caller may view it; otherwise null.
  // Out-of-scope and non-existent records are indistinguishable (both -> 404).
  async function loadVisibleUpdate(req) {
    const update = await store.findById(req.params.id);
    if (!update) return null;
    return (await canViewUpdate(req.user, update, userStore)) ? update : null;
  }

  router.get('/', async (req, res, next) => {
    try {
      const name = typeof req.query.name === 'string' ? req.query.name : '';
      const date = typeof req.query.date === 'string' ? req.query.date : '';
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      const tzOffset = Number(req.query.tzOffset) || 0;

      // Visibility is decided by the authenticated user's role only. Query parameters
      // (name, mine, userId, internId, ...) can narrow results but never widen them.
      const userIds = await getVisibleOwnerIds(req.user, userStore);
      const result = await store.list({ name, date, status, tzOffset, userIds });

      res.json({
        updates: result.updates.map((u) => updateLock.withPermissions(req.user, u)),
        names: result.names,
        storageMode: store.mode,
      });
    } catch (err) {
      next(err);
    }
  });

  // The caller's own update for the current day (APP_TIMEZONE), or null. Must precede '/:id'.
  router.get('/today', authorize('intern'), async (req, res, next) => {
    try {
      const now = updateLock.now();
      const update = await store.findForDay(req.user.id, { now, toDayKey: updateLock.dayKey });
      res.json({
        date: updateLock.dayKey(now),
        update: update ? updateLock.withPermissions(req.user, update) : null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const update = await loadVisibleUpdate(req);
      if (!update) {
        return res.status(404).json({ error: 'Update not found.' });
      }
      return res.json({ update: updateLock.withPermissions(req.user, update) });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', authorize('intern'), async (req, res, next) => {
    try {
      // Owner and display name always come from the authenticated user's database record.
      // Any client-supplied userId / internName is ignored.
      const { isValid, errors, data } = validatePayload(
        { ...req.body, internName: '' },
        req.user.name
      );
      if (!isValid) {
        return res.status(400).json({
          error: 'Please check the highlighted fields.',
          fields: errors,
        });
      }

      const { created, update } = await store.createForDay(
        { ...data, internName: req.user.name, userId: req.user.id },
        { now: updateLock.now(), toDayKey: updateLock.dayKey }
      );

      if (!created) {
        return res.status(409).json({
          error: 'You have already submitted an update today. Edit that update instead.',
          code: 'UPDATE_EXISTS',
          update: updateLock.withPermissions(req.user, update),
        });
      }

      return res.status(201).json({
        update: updateLock.withPermissions(req.user, update),
        storageMode: store.mode,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Owner-intern restrictions (same day, no mentor comment). Admins are not restricted.
  // Returns true when a 403 has been sent.
  function rejectIfLocked(req, res, update) {
    if (req.user.role !== 'intern') return false;
    const lock = updateLock.getInternLock(update);
    if (!lock) return false;
    res.status(403).json({ error: lock.message, code: lock.code });
    return true;
  }

  // The store re-checks for a mentor comment at write time, closing the gap between check and write.
  const writeGuard = (req) => ({ blockIfMentorCommented: req.user.role === 'intern' });

  async function sendWriteFailure(req, res) {
    const latest = await loadVisibleUpdate(req);
    if (latest && rejectIfLocked(req, res, latest)) return null;
    return res.status(404).json({ error: 'Update not found.' });
  }

  async function handleEdit(req, res, next, { partial }) {
    try {
      const existing = await loadVisibleUpdate(req);
      if (!existing) {
        return res.status(404).json({ error: 'Update not found.' });
      }
      if (!canModifyUpdate(req.user, existing)) {
        return res.status(403).json({ error: 'You do not have permission to modify this update.' });
      }
      if (rejectIfLocked(req, res, existing)) return null;

      const base = partial
        ? {
            didToday: existing.didToday,
            planTomorrow: existing.planTomorrow,
            blockers: existing.blockers,
            status: existing.status,
          }
        : {};
      // Ownership fields (userId / internName) from the client are never read.
      const candidate = {
        ...base,
        ...Object.fromEntries(
          ['didToday', 'planTomorrow', 'blockers', 'status']
            .filter((k) => req.body && Object.prototype.hasOwnProperty.call(req.body, k))
            .map((k) => [k, req.body[k]])
        ),
        internName: '',
      };

      const { isValid, errors, data } = validatePayload(candidate, existing.internName || 'Intern');
      if (!isValid) {
        return res.status(400).json({
          error: 'Please check the highlighted fields.',
          fields: errors,
        });
      }

      const updated = await store.update(existing.id, {
        didToday: data.didToday,
        planTomorrow: data.planTomorrow,
        blockers: data.blockers,
        status: data.status,
      }, writeGuard(req));
      if (!updated) return await sendWriteFailure(req, res);
      return res.json({ update: updateLock.withPermissions(req.user, updated) });
    } catch (err) {
      return next(err);
    }
  }

  router.put('/:id', (req, res, next) => handleEdit(req, res, next, { partial: false }));
  router.patch('/:id', (req, res, next) => handleEdit(req, res, next, { partial: true }));

  router.delete('/:id', async (req, res, next) => {
    try {
      const existing = await loadVisibleUpdate(req);
      if (!existing) {
        return res.status(404).json({ error: 'Update not found.' });
      }
      if (!canModifyUpdate(req.user, existing)) {
        return res.status(403).json({ error: 'You do not have permission to delete this update.' });
      }
      if (rejectIfLocked(req, res, existing)) return null;
      const removed = await store.remove(existing.id, writeGuard(req));
      if (!removed) return await sendWriteFailure(req, res);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  async function handleFeedback(req, res, next) {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text) {
        return res.status(400).json({
          error: 'Feedback comment cannot be empty.',
          fields: { text: 'Please enter a feedback comment.' },
        });
      }
      if (text.length > LIMITS.feedback) {
        return res.status(400).json({
          error: `Feedback must be ${LIMITS.feedback} characters or less.`,
          fields: { text: `Feedback must be ${LIMITS.feedback} characters or less.` },
        });
      }

      // Mentors may only comment on updates from their own assigned interns.
      const visible = await loadVisibleUpdate(req);
      if (!visible) {
        return res.status(404).json({ error: 'Update not found.' });
      }

      const updated = await store.addFeedback(req.params.id, {
        text,
        authorId: req.user.id,
        authorName: req.user.name,
        authorRole: req.user.role,
      });

      if (!updated) {
        return res.status(404).json({ error: 'Update not found.' });
      }

      return res.json({ update: updateLock.withPermissions(req.user, updated) });
    } catch (err) {
      return next(err);
    }
  }

  router.post('/:id/feedback', authorize('admin', 'mentor'), handleFeedback);
  router.patch('/:id/feedback', authorize('admin', 'mentor'), handleFeedback);

  return router;
}

module.exports = {
  createUpdatesRouter,
  validatePayload,
};
