import mongoose from 'mongoose';

const otpTokenSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, index: true },
    otpHash: { type: String, required: true },
    purpose: {
      type: String,
      enum: ['register', 'reset_password', 'change_email'],
      required: true,
      index: true,
    },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

otpTokenSchema.index({ email: 1, purpose: 1, usedAt: 1 });
otpTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpToken = mongoose.model('OtpToken', otpTokenSchema);
export default OtpToken;
