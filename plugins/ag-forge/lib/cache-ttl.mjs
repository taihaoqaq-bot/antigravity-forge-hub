/**
 * Prompt Cache TTL window estimator & task-level quota share calculator.
 * Pure functions shared between host/tests and client telemetry popovers.
 */
export const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
export const CACHE_COOLING_THRESHOLD_MS = 90 * 1000;

export function formatCountdownMmSs(remainingMs) {
  const sec = Math.max(0, Math.ceil(Number(remainingMs || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function computeCacheTtlState({
  lastActivityMs = 0,
  nowMs = Date.now(),
  ttlMs = DEFAULT_CACHE_TTL_MS,
  hasCachedContext = true
} = {}) {
  const ts = Number(lastActivityMs);
  if (!hasCachedContext || !Number.isFinite(ts) || ts <= 0) {
    return {
      status: 'unknown',
      remainingMs: 0,
      ratio: 0,
      countdown: '--:--'
    };
  }
  const elapsed = Math.max(0, Number(nowMs) - ts);
  const remainingMs = Math.max(0, ttlMs - elapsed);
  const ratio = ttlMs > 0 ? Math.max(0, Math.min(1, remainingMs / ttlMs)) : 0;
  const status = remainingMs <= 0
    ? 'cold'
    : remainingMs <= CACHE_COOLING_THRESHOLD_MS
      ? 'cooling'
      : 'warm';
  return {
    status,
    remainingMs,
    ratio,
    countdown: formatCountdownMmSs(remainingMs)
  };
}

/**
 * Estimate what percentage of the active weekly/5h quota budget a single session consumed
 * using observed quota checkpoints (cost-per-percent calibration) when available.
 */
export function estimateSessionQuotaShare({
  sessionCostUsd = 0,
  quotaCheckpoints = [],
  fallbackWeeklyBudgetUsd = 120
} = {}) {
  const cost = Number(sessionCostUsd);
  if (!Number.isFinite(cost) || cost <= 0) {
    return { pct: 0, calibrated: false, budgetUsd: fallbackWeeklyBudgetUsd };
  }

  let budgetUsd = Number(fallbackWeeklyBudgetUsd) > 0 ? Number(fallbackWeeklyBudgetUsd) : 120;
  let calibrated = false;

  if (Array.isArray(quotaCheckpoints) && quotaCheckpoints.length >= 2) {
    const valid = quotaCheckpoints.filter(
      cp => cp && Number.isFinite(Number(cp.fraction)) && Number.isFinite(Number(cp.observedCost))
    );
    if (valid.length >= 2) {
      const first = valid[0];
      const last = valid[valid.length - 1];
      const deltaFrac = Number(first.fraction) - Number(last.fraction);
      const deltaCost = Number(last.observedCost) - Number(first.observedCost);
      if (deltaFrac >= 0.01 && deltaCost > 0.05) {
        const impliedBudget = deltaCost / deltaFrac;
        if (Number.isFinite(impliedBudget) && impliedBudget >= 5 && impliedBudget <= 5000) {
          budgetUsd = impliedBudget;
          calibrated = true;
        }
      }
    }
  }

  const pct = Math.min(100, Math.max(0, (cost / budgetUsd) * 100));
  return {
    pct: Number(pct.toFixed(pct >= 10 ? 1 : 2)),
    calibrated,
    budgetUsd: Number(budgetUsd.toFixed(2))
  };
}
