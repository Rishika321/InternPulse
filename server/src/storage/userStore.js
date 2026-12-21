const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const ROLES = ['admin', 'mentor', 'intern'];
// Fields an admin-facing "updateUser" call may change. Everything else is immutable here.
const MUTABLE_USER_FIELDS = ['mentorId', 'disabled'];

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, _id, __v, ...rest } = user;
  return {
    id: rest.id || (_id ? _id.toString() : ''),
    name: rest.name,
    email: rest.email,
    role: rest.role || 'intern',
    department: rest.department || 'Engineering',
    mentorId: rest.mentorId ? String(rest.mentorId) : null,
    disabled: Boolean(rest.disabled),
    createdAt: rest.createdAt,
    updatedAt: rest.updatedAt,
  };
}

function pickMutable(patch) {
  const out = {};
  for (const key of MUTABLE_USER_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(patch || {}, key)) {
      out[key] = patch[key];
    }
  }
  return out;
}

class MongoUserStore {
  constructor() {
    this.mode = 'mongodb';
  }

  async count() {
    return User.countDocuments().exec();
  }

  async findByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    const doc = await User.findOne({ email: normalized }).exec();
    if (!doc) return null;
    const obj = doc.toObject();
    return {
      ...sanitizeUser(obj),
      passwordHash: obj.passwordHash,
    };
  }

  async findById(id) {
    if (!id) return null;
    const doc = await User.findById(id).exec().catch(() => null);
    return doc ? doc.toJSON() : null;
  }

  async findByIdWithPassword(id) {
    if (!id) return null;
    const doc = await User.findById(id).exec().catch(() => null);
    if (!doc) return null;
    const obj = doc.toObject();
    return {
      ...sanitizeUser(obj),
      passwordHash: obj.passwordHash,
    };
  }

  async updatePassword(id, passwordHash) {
    if (!id) return null;
    const doc = await User.findByIdAndUpdate(
      id,
      { passwordHash },
      { new: true, runValidators: true }
    )
      .exec()
      .catch(() => null);
    return doc ? doc.toJSON() : null;
  }

  async updateUser(id, patch) {
    if (!id) return null;
    const changes = pickMutable(patch);
    const doc = await User.findByIdAndUpdate(id, { $set: changes }, { new: true, runValidators: true })
      .exec()
      .catch(() => null);
    return doc ? doc.toJSON() : null;
  }

  async listByRole(role) {
    const filter = role ? { role } : {};
    const docs = await User.find(filter).sort({ name: 1 }).exec();
    return docs.map((d) => d.toJSON());
  }

  async listByMentor(mentorId) {
    if (!mentorId) return [];
    const docs = await User.find({ role: 'intern', mentorId })
      .sort({ name: 1 })
      .exec()
      .catch(() => []);
    return docs.map((d) => d.toJSON());
  }

  async create({ name, email, passwordHash, role = 'intern', department = 'Engineering' }) {
    const doc = await User.create({
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      passwordHash,
      role,
      department: String(department || 'Engineering').trim(),
      mentorId: null,
    });
    return doc.toJSON();
  }
}

class FileUserStore {
  constructor(filePath) {
    this.mode = 'file';
    this.filePath = filePath;
    this.writeQueue = Promise.resolve();
  }

  async ensureFile() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      await fs.access(this.filePath);
    } catch {
      await fs.writeFile(this.filePath, '[]\n', 'utf8');
    }
  }

  async readAll() {
    await this.writeQueue;
    await this.ensureFile();
    const raw = await fs.readFile(this.filePath, 'utf8');
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async count() {
    const all = await this.readAll();
    return all.length;
  }

  async findByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    const all = await this.readAll();
    const found = all.find((u) => String(u.email || '').toLowerCase() === normalized);
    if (!found) return null;
    return {
      ...sanitizeUser(found),
      passwordHash: found.passwordHash,
    };
  }

  async findById(id) {
    if (!id) return null;
    const all = await this.readAll();
    const found = all.find((u) => u.id === id);
    return found ? sanitizeUser(found) : null;
  }

  async findByIdWithPassword(id) {
    if (!id) return null;
    const all = await this.readAll();
    const found = all.find((u) => u.id === id);
    if (!found) return null;
    return {
      ...sanitizeUser(found),
      passwordHash: found.passwordHash,
    };
  }

  async mutate(id, apply) {
    if (!id) return null;
    const nextWrite = this.writeQueue.then(async () => {
      await this.ensureFile();
      const raw = await fs.readFile(this.filePath, 'utf8');
      let all = [];
      try {
        const parsed = JSON.parse(raw);
        all = Array.isArray(parsed) ? parsed : [];
      } catch {
        all = [];
      }
      const idx = all.findIndex((u) => u.id === id);
      if (idx === -1) return null;

      all[idx] = { ...apply(all[idx]), updatedAt: new Date().toISOString() };
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return sanitizeUser(all[idx]);
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async updatePassword(id, passwordHash) {
    return this.mutate(id, (user) => ({ ...user, passwordHash }));
  }

  async updateUser(id, patch) {
    const changes = pickMutable(patch);
    return this.mutate(id, (user) => ({ ...user, ...changes }));
  }

  async listByRole(role) {
    const all = await this.readAll();
    const filtered = role ? all.filter((u) => u.role === role) : all;
    return filtered
      .map(sanitizeUser)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async listByMentor(mentorId) {
    if (!mentorId) return [];
    const all = await this.readAll();
    return all
      .filter((u) => u.role === 'intern' && u.mentorId && String(u.mentorId) === String(mentorId))
      .map(sanitizeUser)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async create({ name, email, passwordHash, role = 'intern', department = 'Engineering' }) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const now = new Date().toISOString();
    const record = {
      id: crypto.randomUUID(),
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash,
      role,
      department: String(department || 'Engineering').trim(),
      mentorId: null,
      disabled: false,
      createdAt: now,
      updatedAt: now,
    };

    const nextWrite = this.writeQueue.then(async () => {
      await this.ensureFile();
      const raw = await fs.readFile(this.filePath, 'utf8');
      let all = [];
      try {
        const parsed = JSON.parse(raw);
        all = Array.isArray(parsed) ? parsed : [];
      } catch {
        all = [];
      }
      if (all.some((u) => String(u.email || '').toLowerCase() === normalizedEmail)) {
        const dupErr = new Error('Email already exists');
        dupErr.code = 11000;
        throw dupErr;
      }
      all.push(record);
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return sanitizeUser(record);
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }
}

/**
 * Securely provisions the single initial admin from environment variables.
 *
 * - No password is ever hardcoded; ADMIN_PASSWORD is read from the environment only.
 * - Only the bcrypt hash is stored. The password is never logged or returned.
 * - If an admin already exists, nothing is changed (an existing admin password is never
 *   overwritten or reset by this function).
 */
async function provisionAdminFromEnv(userStore, env = process.env, logger = console) {
  const email = String(env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = typeof env.ADMIN_PASSWORD === 'string' ? env.ADMIN_PASSWORD : '';
  const name = String(env.ADMIN_NAME || '').trim() || 'Administrator';

  const admins = await userStore.listByRole('admin');
  if (admins.length > 0) {
    return { status: 'admin-exists' };
  }

  if (!email || !password) {
    logger.warn(
      '[auth] No admin account exists and ADMIN_EMAIL / ADMIN_PASSWORD are not set. ' +
        'Set them in the environment to provision the initial admin.'
    );
    return { status: 'not-configured' };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    logger.warn('[auth] ADMIN_EMAIL is not a valid email address; admin not provisioned.');
    return { status: 'invalid-config' };
  }
  if (password.length < 8) {
    logger.warn('[auth] ADMIN_PASSWORD must be at least 8 characters; admin not provisioned.');
    return { status: 'invalid-config' };
  }

  const existing = await userStore.findByEmail(email);
  if (existing) {
    logger.warn('[auth] ADMIN_EMAIL belongs to an existing non-admin account; admin not provisioned.');
    return { status: 'email-in-use' };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await userStore.create({
    name,
    email,
    passwordHash,
    role: 'admin',
    department: 'Administration',
  });
  logger.log(`[auth] Initial admin account provisioned for ${email}.`);
  return { status: 'created' };
}

module.exports = {
  ROLES,
  MongoUserStore,
  FileUserStore,
  provisionAdminFromEnv,
};
