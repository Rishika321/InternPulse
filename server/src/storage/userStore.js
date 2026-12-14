const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, _id, __v, ...rest } = user;
  return {
    id: rest.id || (_id ? _id.toString() : ''),
    name: rest.name,
    email: rest.email,
    role: rest.role || 'intern',
    department: rest.department || 'Engineering',
    createdAt: rest.createdAt,
    updatedAt: rest.updatedAt,
  };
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

  async listByRole(role) {
    const filter = role ? { role } : {};
    const docs = await User.find(filter).sort({ name: 1 }).exec();
    return docs.map((d) => d.toJSON());
  }

  async create({ name, email, passwordHash, role = 'intern', department = 'Engineering' }) {
    const doc = await User.create({
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      passwordHash,
      role,
      department: String(department || 'Engineering').trim(),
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

  async updatePassword(id, passwordHash) {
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

      all[idx] = {
        ...all[idx],
        passwordHash,
        updatedAt: new Date().toISOString(),
      };
      await fs.writeFile(this.filePath, JSON.stringify(all, null, 2) + '\n', 'utf8');
      return sanitizeUser(all[idx]);
    });

    this.writeQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async listByRole(role) {
    const all = await this.readAll();
    const filtered = role ? all.filter((u) => u.role === role) : all;
    return filtered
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

async function seedInitialUsersIfEmpty(userStore) {
  const existingCount = await userStore.count();
  if (existingCount > 0) {
    return false;
  }

  const adminHash = await bcrypt.hash('Admin@123', 10);
  const internHash = await bcrypt.hash('Intern@123', 10);

  const initialUsers = [
    {
      name: 'Sarah Jenkins',
      email: 'admin@company.com',
      passwordHash: adminHash,
      role: 'admin',
      department: 'Engineering Management',
    },
    {
      name: 'Aarav Patel',
      email: 'aarav@company.com',
      passwordHash: internHash,
      role: 'intern',
      department: 'Frontend',
    },
    {
      name: 'Maya Lin',
      email: 'maya@company.com',
      passwordHash: internHash,
      role: 'intern',
      department: 'Backend',
    },
    {
      name: 'Liam Chen',
      email: 'liam@company.com',
      passwordHash: internHash,
      role: 'intern',
      department: 'Platform',
    },
  ];

  for (const user of initialUsers) {
    await userStore.create(user);
  }
  return true;
}

module.exports = {
  MongoUserStore,
  FileUserStore,
  seedInitialUsersIfEmpty,
};
