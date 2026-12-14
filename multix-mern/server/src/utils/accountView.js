export const MASKED_PARTITION_LABEL = '••••••••••••••••';

export function toWebAccount(account = {}) {
  const safe = typeof account.toObject === 'function' ? account.toObject() : { ...account };

  delete safe.partition;
  delete safe.partitionName;
  delete safe.sessionKey;
  delete safe.sessionPartition;

  return { ...safe, partitionLabel: MASKED_PARTITION_LABEL };
}

export function toWebAccounts(accounts = []) {
  return accounts.map(toWebAccount);
}
