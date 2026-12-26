export const GMP_QUOTA_EVENT = 'gmp-quota-exceeded';

export function isGmpQuotaError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const code = String(rec.code ?? rec.status ?? '');
    if (
      code === 'RESOURCE_EXHAUSTED' ||
      code === 'OVER_QUERY_LIMIT' ||
      code === '429'
    ) {
      return true;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429')
  );
}

export function reportIfGmpQuotaError(err: unknown): boolean {
  if (isGmpQuotaError(err)) {
    window.dispatchEvent(new CustomEvent(GMP_QUOTA_EVENT));
    return true;
  }
  return false;
}
