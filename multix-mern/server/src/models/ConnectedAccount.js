import mongoose from 'mongoose';

const connectedAccountSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    platform: { type: String, default: '', trim: true, lowercase: true, maxlength: 40, index: true },
    accountName: { type: String, required: true, trim: true, maxlength: 120 },
    partitionName: { type: String, required: true, trim: true, maxlength: 120 },
    platformUrl: { type: String, default: '', trim: true, maxlength: 500 },
    legacyId: { type: Number, unique: true, sparse: true },
  },
  { timestamps: true }
);

export const ConnectedAccount = mongoose.model('ConnectedAccount', connectedAccountSchema);
export default ConnectedAccount;
