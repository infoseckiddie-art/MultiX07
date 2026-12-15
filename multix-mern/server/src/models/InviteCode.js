import mongoose from 'mongoose';

const inviteCodeSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    planSlug: { type: String, required: true, default: 'pro', index: true },
    maxDevices: { type: Number, default: 1 },
    durationDays: { type: Number, default: 30, min: 1, max: 3650 },
    isUsed: { type: Boolean, default: false, index: true },
    usedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    legacyId: { type: Number, unique: true, sparse: true },
  },
  { timestamps: true }
);

export const InviteCode = mongoose.model('InviteCode', inviteCodeSchema);
export default InviteCode;
