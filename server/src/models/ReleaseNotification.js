import mongoose from 'mongoose';

const releaseNotificationSchema = new mongoose.Schema(
  {
    release: { type: mongoose.Schema.Types.ObjectId, ref: 'Release', required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

releaseNotificationSchema.index({ release: 1, email: 1 }, { unique: true });

export const ReleaseNotification = mongoose.model(
  'ReleaseNotification',
  releaseNotificationSchema
);
export default ReleaseNotification;
