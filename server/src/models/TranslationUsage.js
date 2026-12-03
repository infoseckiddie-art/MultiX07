import mongoose from 'mongoose';

const translationUsageSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    dateKey: { type: String, required: true },
    count: { type: Number, default: 0 },
    aiCount: { type: Number, default: 0 },
    fallbackCount: { type: Number, default: 0 },
    charsTotal: { type: Number, default: 0 },
  },
  { timestamps: true }
);

translationUsageSchema.index({ userId: 1, dateKey: 1 }, { unique: true });
translationUsageSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

export const TranslationUsage = mongoose.model('TranslationUsage', translationUsageSchema);
export default TranslationUsage;
