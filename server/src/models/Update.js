const mongoose = require('mongoose');

const UPDATE_STATUSES = ['Completed', 'In Progress', 'Blocked'];

const commentSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    authorId: {
      type: String,
      default: '',
    },
    authorName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    authorRole: {
      type: String,
      enum: ['intern', 'mentor', 'admin'],
      default: 'admin',
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

commentSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret._id ? ret._id.toString() : ret.id;
    delete ret._id;
    return ret;
  },
});

const updateSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      default: '',
    },
    internName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    didToday: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    planTomorrow: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    blockers: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    status: {
      type: String,
      enum: UPDATE_STATUSES,
      default: 'In Progress',
    },
    comments: {
      type: [commentSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

updateSchema.index({ createdAt: -1 });
updateSchema.index({ internName: 1 });
updateSchema.index({ status: 1 });
updateSchema.index({ userId: 1 });

updateSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    if (!UPDATE_STATUSES.includes(ret.status)) {
      ret.status = ret.blockers && String(ret.blockers).trim() ? 'Blocked' : 'In Progress';
    }
    if (!Array.isArray(ret.comments)) {
      ret.comments = [];
    }
    return ret;
  },
});

const Update = mongoose.models.Update || mongoose.model('Update', updateSchema);
Update.UPDATE_STATUSES = UPDATE_STATUSES;

module.exports = Update;
