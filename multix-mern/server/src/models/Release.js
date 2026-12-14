import mongoose from 'mongoose';
import { defaultOsForPlatform } from '../utils/releaseStorage.js';

const semverRegex = /^[vV]?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const releaseSchema = new mongoose.Schema(
  {
    version: { type: String, required: true, trim: true },
    platform: { type: String, enum: ['windows', 'macos', 'linux'], default: 'windows', index: true },
    architecture: { type: String, default: 'x64', trim: true },
    os: {
      type: String,
      default: function defaultOs() {
        return defaultOsForPlatform(this.platform);
      },
      trim: true,
    },
    installerType: {
      type: String,
      enum: ['msi', 'exe', 'deb', 'appimage', 'dmg', 'zip', 'pkg', 'rpm', 'targz'],
      required: true,
    },
    storageType: { type: String, enum: ['local', 'external'], required: true },
    storageKey: { type: String, default: '', trim: true },
    externalUrl: { type: String, default: '', trim: true },
    fileName: { type: String, default: '', trim: true },
    downloadFileName: { type: String, default: '', trim: true },
    fileSize: { type: Number, default: 0, min: 0 },
    sha256: { type: String, default: '', trim: true, lowercase: true },
    changelog: { type: String, default: '' },
    title: { type: String, default: '', trim: true },
    summary: { type: String, default: '', trim: true },
    notesMarkdown: { type: String, default: '' },
    releaseNotes: { type: [String], default: [] },
    downloadUrl: { type: String, default: '', trim: true },
    releasedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft', index: true },
    isLatest: { type: Boolean, default: false, index: true },
    isActive: { type: Boolean, default: false, index: true },
    isMandatory: { type: Boolean, default: false },
    minSupportedVersion: { type: String, default: '', trim: true },
    downloadCount: { type: Number, default: 0, min: 0 },
    downloadInterestCount: { type: Number, default: 0, min: 0 },
    notifyEnabled: { type: Boolean, default: true },
    publishedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

releaseSchema.index({ version: 1, platform: 1 }, { unique: true });
releaseSchema.index({ platform: 1, isLatest: 1 });
releaseSchema.index({ platform: 1, isActive: 1 });
releaseSchema.index({ platform: 1, status: 1, isLatest: -1, createdAt: -1 });

releaseSchema.path('version').validate((value) => semverRegex.test(value), 'Invalid SemVer version');
releaseSchema.path('sha256').validate((value) => value === '' || /^[a-f0-9]{64}$/.test(value), 'Invalid SHA-256');

export const Release = mongoose.model('Release', releaseSchema);
export default Release;