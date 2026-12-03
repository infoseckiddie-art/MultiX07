import mongoose from 'mongoose';

const desktopSessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    jti: { type: String, required: true, unique: true },
    deviceIdHash: { type: String, required: true, index: true },
    deviceName: { type: String, default: '', trim: true, maxlength: 120 },
    platform: { type: String, default: '', trim: true, maxlength: 40 },
    appVersion: { type: String, default: '', trim: true, maxlength: 40 },
    lastActiveAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

desktopSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
desktopSessionSchema.index({ user: 1, deviceIdHash: 1, revokedAt: 1 });

export const DesktopSession = mongoose.model('DesktopSession', desktopSessionSchema);
export default DesktopSession;
