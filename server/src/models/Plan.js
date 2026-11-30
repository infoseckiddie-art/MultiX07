import mongoose from 'mongoose';

const planSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    subtitle: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0, default: 0 },
    currency: { type: String, default: 'MMK' },
    period: { type: String, default: 'month' },
    features: { type: [String], default: [] },
    maxAccounts: { type: Number, default: 3 },
    maxDevices: { type: Number, default: 1 },
    isFeatured: { type: Boolean, default: false },
    badgeText: { type: String, default: '' },
    buttonText: { type: String, default: 'Choose plan' },
    buttonVariant: { type: String, enum: ['primary', 'outline', 'success'], default: 'outline' },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

export const Plan = mongoose.model('Plan', planSchema);
export default Plan;
