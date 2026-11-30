import mongoose from 'mongoose';

const releaseSchema = new mongoose.Schema(
  {
    version: { type: String, required: true, unique: true, trim: true },
    title: { type: String, default: '', trim: true },
    summary: { type: String, default: '', trim: true },
    notesMarkdown: { type: String, default: '' },
    releasedAt: { type: Date, default: Date.now, index: true },
    isLatest: { type: Boolean, default: false, index: true },
    downloadAvailable: { type: Boolean, default: false },
    downloadUrl: { type: String, default: '' },
    downloadInterestCount: { type: Number, default: 0 },
    notifyEnabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const Release = mongoose.model('Release', releaseSchema);
export default Release;
