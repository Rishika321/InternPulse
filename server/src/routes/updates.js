const express = require('express');
const { VALID_STATUSES } = require('../storage/updateStore');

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

function createUpdatesRouter(store, { authenticate, authorize }) {
  const router = express.Router();

  router.use(authenticate);

  router.get('/', async (req, res, next) => {
    try {
      const name = typeof req.query.name === 'string' ? req.query.name : '';
      const date = typeof req.query.date === 'string' ? req.query.date : '';
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      const tzOffset = Number(req.query.tzOffset) || 0;
      const mine = req.query.mine === 'true';

      const result = await store.list({ name, date, status, tzOffset });
      let updates = result.updates;

      if (mine) {
        const userId = req.user.id;
        const userNameLower = req.user.name.toLowerCase();
        updates = updates.filter(
          (item) =>
            (item.userId && item.userId === userId) ||
            String(item.internName || '').toLowerCase() === userNameLower
        );
      }

      res.json({
        updates,
        names: result.names,
        storageMode: store.mode,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const { isValid, errors, data } = validatePayload(req.body, req.user?.name);
      if (!isValid) {
        return res.status(400).json({
          error: 'Please check the highlighted fields.',
          fields: errors,
        });
      }

      const created = await store.create({
        ...data,
        userId: req.user?.id || '',
      });

      return res.status(201).json({
        update: created,
        storageMode: store.mode,
      });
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

      const updated = await store.addFeedback(req.params.id, {
        text,
        authorId: req.user.id,
        authorName: req.user.name,
        authorRole: req.user.role,
      });

      if (!updated) {
        return res.status(404).json({ error: 'Update not found.' });
      }

      return res.json({ update: updated });
    } catch (err) {
      return next(err);
    }
  }

  router.post('/:id/feedback', authorize('admin'), handleFeedback);
  router.patch('/:id/feedback', authorize('admin'), handleFeedback);

  return router;
}

module.exports = {
  createUpdatesRouter,
  validatePayload,
};
