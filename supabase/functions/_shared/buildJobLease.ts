export const isBuildJobLeaseCurrent = (
  job: {
    status?: unknown;
    lease_token?: unknown;
    lease_until?: unknown;
  } | null | undefined,
  leaseToken: string,
  now = Date.now(),
) => {
  if (
    !job ||
    job.status !== "running" ||
    typeof leaseToken !== "string" ||
    !leaseToken ||
    job.lease_token !== leaseToken ||
    typeof job.lease_until !== "string"
  ) {
    return false;
  }

  const leaseExpiresAt = Date.parse(job.lease_until);
  return Number.isFinite(leaseExpiresAt) && leaseExpiresAt > now;
};
