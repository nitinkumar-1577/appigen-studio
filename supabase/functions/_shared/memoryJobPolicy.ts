
export function shouldRetryMemoryJob(
  attemptsValue: unknown,
  maxAttemptsValue: unknown,
): boolean {
  const attempts = Number(attemptsValue ?? 0);
  const maxAttempts = Number(maxAttemptsValue ?? 5);

  if (!Number.isInteger(attempts) || attempts < 0) return false;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    return false;
  }

  return attempts < maxAttempts;
}

export function memoryJobRetryDelaySeconds(attemptsValue: unknown): number {
  const attempts = Number(attemptsValue ?? 0);
  if (!Number.isInteger(attempts) || attempts < 0) return 2;

  return Math.min(900, 2 ** Math.min(attempts, 9));
}

export function formatMemoryJobError(
  error: unknown,
  maxLength = 1200,
): string {
  const message = error instanceof Error ? error.message : String(error);
  const safeLimit = Math.max(1, Math.min(maxLength, 1200));
  return message.slice(0, safeLimit);
}
export function classifyMemoryJobFailureResult(
  data: unknown,
  error: unknown,
): "recorded" | "rpc_error" | "lease_lost" {
  if (error) return "rpc_error";
  return data === true ? "recorded" : "lease_lost";
}
