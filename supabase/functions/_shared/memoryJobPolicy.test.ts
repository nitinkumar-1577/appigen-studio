import { describe, expect, it } from "vitest";
import {
  shouldRetryMemoryJob,
  memoryJobRetryDelaySeconds,
  formatMemoryJobError,
  classifyMemoryJobFailureResult,
} from "./memoryJobPolicy";
describe("memory job retry policy", () => {
  it("retries while attempts remain", () => {
    expect(shouldRetryMemoryJob(0, 5)).toBe(true);
    expect(shouldRetryMemoryJob(1, 5)).toBe(true);
    expect(shouldRetryMemoryJob(4, 5)).toBe(true);
    expect(shouldRetryMemoryJob(5, 5)).toBe(false);
    expect(shouldRetryMemoryJob(6, 5)).toBe(false);
  });

  it("rejects invalid retry limits and attempts", () => {
    expect(shouldRetryMemoryJob(-1, 5)).toBe(false);
    expect(shouldRetryMemoryJob(1.5, 5)).toBe(false);
    expect(shouldRetryMemoryJob(1, 0)).toBe(false);
    expect(shouldRetryMemoryJob(1, 11)).toBe(false);
  });

  it("uses capped exponential retry delays", () => {
    expect(memoryJobRetryDelaySeconds(0)).toBe(1);
    expect(memoryJobRetryDelaySeconds(1)).toBe(2);
    expect(memoryJobRetryDelaySeconds(4)).toBe(16);
    expect(memoryJobRetryDelaySeconds(9)).toBe(512);
    expect(memoryJobRetryDelaySeconds(10)).toBe(512);
  });

  it("formats and limits error messages", () => {
    expect(formatMemoryJobError(new Error("failed"))).toBe("failed");
    expect(formatMemoryJobError("network error")).toBe("network error");
    expect(formatMemoryJobError("abcdef", 3)).toBe("abc");
    expect(formatMemoryJobError("x".repeat(1500))).toHaveLength(1200);
  });
  it("classifies failure RPC outcomes safely", () => {
  expect(classifyMemoryJobFailureResult(true, null)).toBe("recorded");
  expect(classifyMemoryJobFailureResult(false, null)).toBe("lease_lost");
  expect(classifyMemoryJobFailureResult(null, new Error("database error"))).toBe("rpc_error");
    expect(
  classifyMemoryJobFailureResult(true, new Error("database error")),
).toBe("rpc_error");

expect(classifyMemoryJobFailureResult(undefined, null)).toBe("lease_lost");
});
});
