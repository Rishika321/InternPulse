const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Invite = require('../models/Invite');

function hashInviteToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function generateInviteToken() {
  return crypto.randomBytes(32).toString('hex');
}

function computeInviteStatus(record, nowMs = Date.now()) {
  if (record.usedAt) return 'used';
  if (record.revokedAt) return 'revoked';
  if (new Date(record.expiresAt).getTime() <= nowMs) return 'expired';
  return 'pending';
}

function sanitizeInvite(raw) {
  if (!raw) return null;
  const obj = typeof raw.toJSON === 'function' ? raw.toJSON() : { ...raw };
  const normalized = {
    id: obj.id || (obj._id ? obj._id.toString() : ''),
    email: obj.email || '',
    name: obj.name || '',
    department: obj.department || 'Engineering',
    role: obj.role || 'intern',
    invitedBy: obj.invitedBy || { id: '', name: '' },
    expiresAt: obj.expiresAt,
    usedAt: obj.usedAt || null,
    revokedAt: obj.revokedAt || null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
  normalized.status = computeInviteStatus(normalized);
  return normalized;
}

class MongoInviteStore {
  constructor() {
    this.mode = 'mongodb';
  }

  async create({
    email,
    name = '',
    department = 'Engineering',
    role = 'intern',
    invitedBy = { id: '', name: '' },
    expiresAt,
    replacePending = true,
  }) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const now = new Date();
    if (replacePending) {
      await Invite.updateMany(
        {
          email: normalizedEmail,
          usedAt: null,
          revokedAt: null,
          expiresAt: { $gt: now },
        },
        { $set: { revokedAt: now } }
      ).exec();
    }

    const rawToken = generateInviteToken();
    const tokenHash = hashInviteToken(rawToken);
    const doc = await Invite.create({
      email: normalizedEmail,
      name: String(name || '').trim(),
      department: String(department || 'Engineering').trim() || 'Engineering',
      role,
      tokenHash,
      invitedBy,
      expiresAt,
      usedAt: null,
      revokedAt: null,
    });

    return {
      invite: sanitizeInvite(doc),
      rawToken,
    };
  }

  async list() {
    const docs = await Invite.find({}).sort({ createdAt: -1, _id: -1 }).exec();
    return docs.map(sanitizeInvite);
  }

  async findByRawToken(rawToken) {
    if (!rawToken) return null;
    const tokenHash = hashInviteToken(rawToken);
    const doc = await Invite.findOne({ tokenHash }).exec();
    return doc ? sanitizeInvite(doc) : null;
  }

  async consumeByRawToken(rawToken, email) {
    if (!rawToken) return null;
    const tokenHash = hashInviteToken(rawToken);
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const now = new Date();

    const doc = await Invite.findOneAndUpdate(
      {
        tokenHash,
        email: normalizedEmail,
        usedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { new: true }
    ).exec();

    return doc ? sanitizeInvite(doc) : null;
  }

  async releaseConsumption(inviteId, expectedUsedAt) {
    if (!inviteId || !expectedUsedAt || !mongoose.Types.ObjectId.isValid(inviteId)) {
      return false;
    }
    const res = await Invite.updateOne(
      { _id: inviteId, usedAt: new Date(expectedUsedAt) },
      { $set: { usedAt: null } }
    ).exec();
    return res.modifiedCount > 0;
  }

  async revokeById(inviteId) {
    if (!inviteId || !mongoose.Types.ObjectId.isValid(inviteId)) {
      return { status: 'not_found', invite: null };
    }

    const existing = await Invite.findById(inviteId).exec();
    if (!existing) {
      return { status: 'not_found', invite: null };
    }
    if (existing.usedAt) {
      return { status: 'already_used', invite: sanitizeInvite(existing) };
    }
    if (existing.revokedAt) {
      return { status: 'already_revoked', invite: sanitizeInvite(existing) };
    }

    existing.revokedAt = new Date();
    await existing.save();
    return { status: 'revoked', invite: sanitizeInvite(existing) };
  }
}

class FileInviteStore {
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

  async create({
    email,
    name = '',
    department = 'Engineering',
    role = 'intern',
    invitedBy = { id: '', name: '' },
    expiresAt,
    replacePending = true,
  }) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const rawToken = generateInviteToken();
    const tokenHash = hashInviteToken(rawToken);
    const nowIso = new Date().toISOString();

    const record = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      name: String(name || '').trim(),
      department: String(department || 'Engineering').trim() || 'Engineering',
      role,
      tokenHash,
      invitedBy,
      expiresAt: new Date(expiresAt).toISOString(),
      usedAt: null,
      revokedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextWrite = this.writeQueue.then(async () => {
      const all = await this.readAllRaw();
      const nowMs = new Date(nowIso).getTime();
      if (replacePending) {
        for (let i = 0; i < all.length; i += 1) {
          if (
            String(all[i].email || '').toLowerCase() === normalizedEmail &&
            !all[i].usedAt &&
            !all[i].revokedAt &&
            new Date(all[i].expiresAt).getTime() > nowMs
          ) {
            all[i] = {
              ...all[i],
              revokedAt: nowIso,
              updatedAt: nowIso,
            };
          }
        }
      }

      all.push(record);
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return {
        invite: sanitizeInvite(record),
        rawToken,
      };
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async list() {
    await this.writeQueue;
    const all = await this.readAllRaw();
    const sorted = [...all].sort((a, b) => {
      const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (diff !== 0) return diff;
      return String(b.id).localeCompare(String(a.id));
    });
    return sorted.map(sanitizeInvite);
  }

  async findByRawToken(rawToken) {
    if (!rawToken) return null;
    await this.writeQueue;
    const tokenHash = hashInviteToken(rawToken);
    const all = await this.readAllRaw();
    const found = all.find((item) => item.tokenHash === tokenHash);
    return found ? sanitizeInvite(found) : null;
  }

  async consumeByRawToken(rawToken, email) {
    if (!rawToken) return null;
    const tokenHash = hashInviteToken(rawToken);
    const normalizedEmail = String(email || '').trim().toLowerCase();

    const nextWrite = this.writeQueue.then(async () => {
      const all = await this.readAllRaw();
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const idx = all.findIndex(
        (item) =>
          item.tokenHash === tokenHash &&
          String(item.email || '').toLowerCase() === normalizedEmail &&
          !item.usedAt &&
          !item.revokedAt &&
          new Date(item.expiresAt).getTime() > nowMs
      );

      if (idx === -1) return null;

      all[idx] = {
        ...all[idx],
        usedAt: nowIso,
        updatedAt: nowIso,
      };
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return sanitizeInvite(all[idx]);
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async releaseConsumption(inviteId, expectedUsedAt) {
    if (!inviteId || !expectedUsedAt) return false;
    const nextWrite = this.writeQueue.then(async () => {
      const all = await this.readAllRaw();
      const idx = all.findIndex(
        (item) => item.id === inviteId && item.usedAt === expectedUsedAt
      );
      if (idx === -1) return false;

      all[idx] = {
        ...all[idx],
        usedAt: null,
        updatedAt: new Date().toISOString(),
      };
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return true;
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async revokeById(inviteId) {
    if (!inviteId) {
      return { status: 'not_found', invite: null };
    }

    const nextWrite = this.writeQueue.then(async () => {
      const all = await this.readAllRaw();
      const idx = all.findIndex((item) => item.id === inviteId);
      if (idx === -1) {
        return { status: 'not_found', invite: null };
      }
      if (all[idx].usedAt) {
        return { status: 'already_used', invite: sanitizeInvite(all[idx]) };
      }
      if (all[idx].revokedAt) {
        return { status: 'already_revoked', invite: sanitizeInvite(all[idx]) };
      }

      const nowIso = new Date().toISOString();
      all[idx] = {
        ...all[idx],
        revokedAt: nowIso,
        updatedAt: nowIso,
      };
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return { status: 'revoked', invite: sanitizeInvite(all[idx]) };
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }
}

module.exports = {
  MongoInviteStore,
  FileInviteStore,
  hashInviteToken,
  computeInviteStatus,
};
