import mongoose from 'mongoose';

const otpRateLimitSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, default: 0 },
    windowStart: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

otpRateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpRateLimit = mongoose.model('OtpRateLimit', otpRateLimitSchema);
export default OtpRateLimit;
