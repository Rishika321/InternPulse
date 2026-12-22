const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Update = require('../models/Update');
const { MongoUserStore, FileUserStore, provisionAdminFromEnv } = require('./userStore');
const { MongoInviteStore, FileInviteStore } = require('./inviteStore');

const VALID_STATUSES = Update.UPDATE_STATUSES || ['Completed', 'In Progress', 'Blocked'];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeNameList(names) {
  const seen = new Map();
  for (const raw of names) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );
}

function inferStatus(record) {
  if (VALID_STATUSES.includes(record?.status)) {
    return record.status;
  }
  return record?.blockers && String(record.blockers).trim() ? 'Blocked' : 'In Progress';
}

function normalizeUpdateRecord(raw) {
  if (!raw) return null;
  const obj = typeof raw.toJSON === 'function' ? raw.toJSON() : { ...raw };
  return {
    id: obj.id || (obj._id ? obj._id.toString() : ''),
    userId: obj.userId || '',
    internName: obj.internName || '',
    didToday: obj.didToday || '',
    planTomorrow: obj.planTomorrow || '',
    blockers: obj.blockers || '',
    status: inferStatus(obj),
    comments: Array.isArray(obj.comments)
      ? obj.comments.map((c) => ({
          id: c.id || (c._id ? c._id.toString() : ''),
          text: c.text || '',
          authorId: c.authorId || '',
          authorName: c.authorName || 'Admin',
          authorRole: c.authorRole || 'admin',
          createdAt: c.createdAt,
        }))
      : [],
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

/**
 * Computes UTC Date bounds [start, end) for a YYYY-MM-DD calendar date.
 * tzOffsetMinutes matches JS Date.prototype.getTimezoneOffset() (UTC - local, in minutes).
 */
function getDayBounds(dateStr, tzOffsetMinutes = 0) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const offset = Number.isFinite(Number(tzOffsetMinutes)) ? Number(tzOffsetMinutes) : 0;

  const startMs = Date.UTC(year, month, day, 0, 0, 0, 0) + offset * 60 * 1000;
  const endMs = startMs + 24 * 60 * 60 * 1000;
  return {
    start: new Date(startMs),
    end: new Date(endMs),
  };
}

function getDateKey(dateInput, tzOffsetMinutes = 0) {
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '';
  const offset = Number.isFinite(Number(tzOffsetMinutes)) ? Number(tzOffsetMinutes) : 0;
  const shifted = new Date(date.getTime() - offset * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Only these fields may be changed through update(); ownership (userId) is never editable.
const EDITABLE_UPDATE_FIELDS = ['didToday', 'planTomorrow', 'blockers', 'status'];

function pickUpdateFields(patch) {
  const out = {};
  for (const key of EDITABLE_UPDATE_FIELDS) {
    if (patch && Object.prototype.hasOwnProperty.call(patch, key)) {
      out[key] = patch[key];
    }
  }
  return out;
}

const hasMentorComment = (record) =>
  (record.comments || []).some((c) => c.authorRole === 'mentor');

const mongoWriteFilter = (id, { blockIfMentorCommented } = {}) => ({
  _id: id,
  ...(blockIfMentorCommented ? { 'comments.authorRole': { $ne: 'mentor' } } : {}),
});

class MongoUpdateStore {
  constructor() {
    this.mode = 'mongodb';
  }

  async create({ userId = '', internName, didToday, planTomorrow, blockers = '', status = 'In Progress' }) {
    const doc = await Update.create({
      userId,
      internName,
      didToday,
      planTomorrow,
      blockers,
      status: VALID_STATUSES.includes(status) ? status : 'In Progress',
      comments: [],
    });
    return normalizeUpdateRecord(doc);
  }

  /**
   * `userIds` scopes results to updates owned by those users:
   *   - null / undefined: no scoping (callers must only do this for admins)
   *   - array: only updates whose userId is in the array (empty array => nothing)
   * Legacy updates with no userId never match an array scope.
   */
  async list({
    name = '',
    date = '',
    status = '',
    fromDate = '',
    toDate = '',
    tzOffset = 0,
    userIds = null,
  } = {}) {
    const conditions = [];
    const scopeConditions = [];
    if (Array.isArray(userIds)) {
      const ids = userIds.map(String).filter(Boolean);
      scopeConditions.push({ userId: { $in: ids } });
      conditions.push({ userId: { $in: ids } });
    }
    const trimmedName = String(name || '').trim();
    if (trimmedName) {
      conditions.push({ internName: { $regex: escapeRegex(trimmedName), $options: 'i' } });
    }

    const trimmedStatus = String(status || '').trim();
    if (VALID_STATUSES.includes(trimmedStatus)) {
      if (trimmedStatus === 'In Progress') {
        conditions.push({
          $or: [
            { status: 'In Progress' },
            { status: { $exists: false }, blockers: { $in: ['', null] } },
          ],
        });
      } else if (trimmedStatus === 'Blocked') {
        conditions.push({
          $or: [
            { status: 'Blocked' },
            { status: { $exists: false }, blockers: { $nin: ['', null] } },
          ],
        });
      } else {
        conditions.push({ status: trimmedStatus });
      }
    }

    if (date) {
      const bounds = getDayBounds(date, tzOffset);
      if (bounds) {
        conditions.push({ createdAt: { $gte: bounds.start, $lt: bounds.end } });
      }
    } else if (fromDate || toDate) {
      const range = {};
      if (fromDate) {
        const startBounds = getDayBounds(fromDate, tzOffset);
        if (startBounds) range.$gte = startBounds.start;
      }
      if (toDate) {
        const endBounds = getDayBounds(toDate, tzOffset);
        if (endBounds) range.$lt = endBounds.end;
      }
      if (Object.keys(range).length > 0) {
        conditions.push({ createdAt: range });
      }
    }

    const query = conditions.length > 0 ? { $and: conditions } : {};

    const [docs, rawNames] = await Promise.all([
      Update.find(query).sort({ createdAt: -1, _id: -1 }).exec(),
      Update.distinct('internName', scopeConditions.length ? { $and: scopeConditions } : {}).exec(),
    ]);

    return {
      updates: docs.map(normalizeUpdateRecord),
      names: normalizeNameList(rawNames),
    };
  }

  async findById(id) {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await Update.findById(id).exec();
    return doc ? normalizeUpdateRecord(doc) : null;
  }

  async update(id, patch, guard) {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const changes = pickUpdateFields(patch);
    const doc = await Update.findOneAndUpdate(
      mongoWriteFilter(id, guard),
      { $set: changes },
      { new: true, runValidators: true }
    ).exec();
    return doc ? normalizeUpdateRecord(doc) : null;
  }

  async remove(id, guard) {
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    const doc = await Update.findOneAndDelete(mongoWriteFilter(id, guard)).exec();
    return Boolean(doc);
  }

  async addFeedback(updateId, { text, authorId = '', authorName, authorRole = 'admin' }) {
    if (!mongoose.Types.ObjectId.isValid(updateId)) {
      return null;
    }
    const doc = await Update.findByIdAndUpdate(
      updateId,
      {
        $push: {
          comments: {
            text: String(text).trim(),
            authorId,
            authorName,
            authorRole,
            createdAt: new Date(),
          },
        },
      },
      { new: true, runValidators: true }
    ).exec();

    return doc ? normalizeUpdateRecord(doc) : null;
  }
}

class FileUpdateStore {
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

  async readAllRaw() {
    await this.ensureFile();
    const raw = await fs.readFile(this.filePath, 'utf8');
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async create({ userId = '', internName, didToday, planTomorrow, blockers = '', status = 'In Progress' }) {
    const now = new Date().toISOString();
    const record = {
      id: crypto.randomUUID(),
      userId,
      internName,
      didToday,
      planTomorrow,
      blockers,
      status: VALID_STATUSES.includes(status) ? status : 'In Progress',
      comments: [],
      createdAt: now,
      updatedAt: now,
    };

    const nextWrite = this.writeQueue.then(async () => {
      const all = await this.readAllRaw();
      all.push(record);
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return normalizeUpdateRecord(record);
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async list({
    name = '',
    date = '',
    status = '',
    fromDate = '',
    toDate = '',
    tzOffset = 0,
    userIds = null,
  } = {}) {
    await this.writeQueue;
    let all = (await this.readAllRaw()).map(normalizeUpdateRecord);
    if (Array.isArray(userIds)) {
      const allowed = new Set(userIds.map(String).filter(Boolean));
      all = all.filter((item) => item.userId && allowed.has(item.userId));
    }
    const sorted = [...all].sort((a, b) => {
      const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (diff !== 0) return diff;
      return String(b.id).localeCompare(String(a.id));
    });

    const trimmedName = String(name || '').trim().toLowerCase();
    const trimmedStatus = String(status || '').trim();
    const dayBounds = date ? getDayBounds(date, tzOffset) : null;
    const fromBounds = !date && fromDate ? getDayBounds(fromDate, tzOffset) : null;
    const toBounds = !date && toDate ? getDayBounds(toDate, tzOffset) : null;

    const updates = sorted.filter((item) => {
      if (trimmedName && !String(item.internName || '').toLowerCase().includes(trimmedName)) {
        return false;
      }
      if (VALID_STATUSES.includes(trimmedStatus) && item.status !== trimmedStatus) {
        return false;
      }
      const createdMs = new Date(item.createdAt).getTime();
      if (dayBounds) {
        if (createdMs < dayBounds.start.getTime() || createdMs >= dayBounds.end.getTime()) {
          return false;
        }
      } else {
        if (fromBounds && createdMs < fromBounds.start.getTime()) {
          return false;
        }
        if (toBounds && createdMs >= toBounds.end.getTime()) {
          return false;
        }
      }
      return true;
    });

    const names = normalizeNameList(sorted.map((item) => item.internName));
    return { updates, names };
  }

  async findById(id) {
    await this.writeQueue;
    const all = await this.readAllRaw();
    const found = all.find((item) => item.id === id);
    return found ? normalizeUpdateRecord(found) : null;
  }

  async update(id, patch, { blockIfMentorCommented = false } = {}) {
    const changes = pickUpdateFields(patch);
    const nextWrite = this.writeQueue.then(async () => {
      const all = await this.readAllRaw();
      const idx = all.findIndex((item) => item.id === id);
      if (idx === -1) return null;
      if (blockIfMentorCommented && hasMentorComment(all[idx])) return null;
      all[idx] = { ...all[idx], ...changes, updatedAt: new Date().toISOString() };
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return normalizeUpdateRecord(all[idx]);
    });
    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async remove(id, { blockIfMentorCommented = false } = {}) {
    const nextWrite = this.writeQueue.then(async () => {
      const all = await this.readAllRaw();
      const next = all.filter(
        (item) => item.id !== id || (blockIfMentorCommented && hasMentorComment(item))
      );
      if (next.length === all.length) return false;
      await fs.writeFile(this.filePath, JSON.stringify(next, null, 2) + '\n', 'utf8');
      return true;
    });
    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async addFeedback(updateId, { text, authorId = '', authorName, authorRole = 'admin' }) {
    const nextWrite = this.writeQueue.then(async () => {
      const all = await this.readAllRaw();
      const idx = all.findIndex((item) => item.id === updateId);
      if (idx === -1) return null;

      const comment = {
        id: crypto.randomUUID(),
        text: String(text).trim(),
        authorId,
        authorName,
        authorRole,
        createdAt: new Date().toISOString(),
      };

      const existingComments = Array.isArray(all[idx].comments) ? all[idx].comments : [];
      all[idx] = {
        ...all[idx],
        comments: [...existingComments, comment],
        updatedAt: new Date().toISOString(),
      };

      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return normalizeUpdateRecord(all[idx]);
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }
}

async function createStores({
  mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/intern_updates',
  storageMode = (process.env.STORAGE_MODE || 'auto').toLowerCase(),
  dataFilePath = path.resolve(__dirname, '../../data/updates.json'),
  usersFilePath = path.resolve(__dirname, '../../data/users.json'),
  invitesFilePath = path.resolve(__dirname, '../../data/invites.json'),
  provisionAdmin = true,
} = {}) {
  let updateStore;
  let userStore;
  let inviteStore;

  if (storageMode === 'file') {
    updateStore = new FileUpdateStore(dataFilePath);
    userStore = new FileUserStore(usersFilePath);
    inviteStore = new FileInviteStore(invitesFilePath);
  } else {
    try {
      await mongoose.connect(mongoUri, {
        serverSelectionTimeoutMS: 2500,
      });
      updateStore = new MongoUpdateStore();
      userStore = new MongoUserStore();
      inviteStore = new MongoInviteStore();
    } catch (err) {
      if (storageMode === 'mongodb') {
        throw err;
      }
      console.warn(
        `[storage] MongoDB unavailable (${err.message}); using local JSON file stores in ${path.dirname(dataFilePath)}`
      );
      updateStore = new FileUpdateStore(dataFilePath);
      userStore = new FileUserStore(usersFilePath);
      inviteStore = new FileInviteStore(invitesFilePath);
    }
  }

  if (provisionAdmin) {
    // Initial admin comes from ADMIN_EMAIL / ADMIN_PASSWORD env vars only. Never overwrites an existing admin.
    await provisionAdminFromEnv(userStore);
  }

  return { updateStore, userStore, inviteStore };
}

async function createStore(options = {}) {
  const { updateStore } = await createStores({ ...options, provisionAdmin: false });
  return updateStore;
}

module.exports = {
  createStore,
  createStores,
  FileUpdateStore,
  MongoUpdateStore,
  getDayBounds,
  getDateKey,
  VALID_STATUSES,
};
