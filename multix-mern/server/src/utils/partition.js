import { randomToken } from './ids.js';

function partitionSegment(value) {
  const segment = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 24);
  return segment || 'account';
}

export function generatePartitionName(userId, platform = '') {
  return `persist:user_${String(userId)}_${partitionSegment(platform)}_${randomToken(8)}`;
}
