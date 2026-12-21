const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 120,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ['intern', 'mentor', 'admin'],
      default: 'intern',
    },
    department: {
      type: String,
      default: 'Engineering',
      trim: true,
      maxlength: 60,
    },
    // Only meaningful for interns. Must reference an existing user whose role is 'mentor'
    // (enforced in the admin assignment route). null = unassigned.
    mentorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // Disabled accounts cannot log in or use an existing token.
    disabled: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ role: 1 });
userSchema.index({ mentorId: 1 });

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.passwordHash;
    ret.mentorId = ret.mentorId ? ret.mentorId.toString() : null;
    ret.disabled = Boolean(ret.disabled);
    return ret;
  },
});

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
