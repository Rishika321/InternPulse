const express = require('express');
const { getVisibleOwnerIds, getVisibleInterns } = require('../access');
const { computeStats, parseStatsQuery } = require('../stats');

/**
 * Role-scoped dashboard statistics for any authenticated user.
 *   admin  -> all interns and updates
 *   mentor -> assigned interns and their updates only
 *   intern -> own updates only
 */
function createStatsRouter({ updateStore, userStore }, { authenticate }) {
  const router = express.Router();
  router.use(authenticate);

  router.get('/', async (req, res, next) => {
    try {
      const { tzOffset, requestedDate } = parseStatsQuery(req.query);
      const userIds = await getVisibleOwnerIds(req.user, userStore);
      const [{ updates }, interns] = await Promise.all([
        updateStore.list({ userIds }),
        getVisibleInterns(req.user, userStore),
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

  return router;
}

module.exports = { createStatsRouter };
