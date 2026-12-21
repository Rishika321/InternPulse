const mongoose = require('mongoose');

const inviteSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 120,
    },
    name: {
      type: String,
      default: '',
      trim: true,
      maxlength: 80,
    },
    department: {
      type: String,
      default: 'Engineering',
      trim: true,
      maxlength: 60,
    },
    role: {
      type: String,
      // 'admin' is deliberately not allowed: no invitation can ever create an Admin account.
      enum: ['intern', 'mentor'],
      default: 'intern',
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    invitedBy: {
      id: { type: String, default: '' },
      name: { type: String, default: '' },
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

inviteSchema.index({ email: 1, createdAt: -1 });
inviteSchema.index({ expiresAt: 1 });

inviteSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.tokenHash;
    return ret;
  },
});

module.exports = mongoose.models.Invite || mongoose.model('Invite', inviteSchema);
