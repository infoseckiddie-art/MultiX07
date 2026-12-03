import mongoose from 'mongoose';

const adPromoSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 1000 },
    contactLink: { type: String, default: '', trim: true },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

export const AdPromo = mongoose.model('AdPromo', adPromoSchema);
export default AdPromo;
