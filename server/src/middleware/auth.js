const jwt = require('jsonwebtoken');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'internpulse-dev-secret-change-in-prod';
}

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

function createAuthMiddleware(userStore) {
  async function authenticate(req, res, next) {
    const header = req.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    try {
      const payload = jwt.verify(match[1], getJwtSecret());
      const user = await userStore.findById(payload.sub);
      if (!user) {
        return res.status(401).json({ error: 'Session is no longer valid. Please log in again.' });
      }
      req.user = user;
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired session token.' });
    }
  }

  function authorize(...allowedRoles) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({
          error: 'You do not have permission to perform this action.',
        });
      }
      return next();
    };
  }

  return { authenticate, authorize };
}

module.exports = {
  signToken,
  createAuthMiddleware,
};
