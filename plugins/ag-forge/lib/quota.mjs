import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWriteJson } from './atomic-fs.mjs';
import { estimateCost } from './pricing.mjs';

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TIMELINE_ENTRIES = 256;
const MAX_CHECKPOINTS = 16;
const RESET_TIME_JITTER_MS = 60_000;
const CYCLE_START_OVERLAP_MS = 15 * 60_000;

function normalizeEmail(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : '';
}

function quotaBucketPoolKey(groupName = '', bucketId = '') {
  const combined = `${groupName} ${bucketId}`;
  if (/argon/i.test(combined)) return 'argon';
  if (/claude|gpt|\b3p\b/i.test(combined)) return 'claude';
  if (/gemini/i.test(combined)) return 'gemini';
  return '';
}

function requestQuotaPoolKey(modelLabel = '', hasArgonPool = false) {
  const raw = String(modelLabel || '');
  if (/claude|gpt/i.test(raw)) return 'claude';
  if (hasArgonPool && /argon/i.test(raw)) return 'argon';
  if (/gemini|orchestrator/i.test(raw)) return 'gemini';
  return '';
}

function hasUnmeasuredDrop(prev, cur) {
  if (cur.observedRequests < prev.observedRequests || cur.observedTokens !== prev.observedTokens) return false;
  const drop = prev.fraction - cur.fraction;
  return (drop > 0.005 && (cur.observedTokens === 0 || cur.zeroRequestDrop === true))
    || (drop >= 0.02 && cur.atMs - prev.atMs >= 60_000);
}

function readUnpricedTokens(checkpoint) {
  if (Number.isFinite(checkpoint.unpricedTokens)) return checkpoint.unpricedTokens;
  return (checkpoint.unpricedRequests ?? 0) === 0 ? 0 : null;
}

function hasPricingCoverage(tokens, requests, unpricedTokens, unpricedRequests) {
  if (unpricedRequests < 0 || unpricedRequests > requests) return false;
  if (unpricedTokens == null) return unpricedRequests <= requests * 0.05;
  return unpricedTokens >= 0 && unpricedTokens <= tokens * 0.1;
}

export function createQuotaTracker(directory) {
  const path = join(directory, 'quota-samples.json');
  const timelinePath = join(directory, 'account-timeline.json');
  let history = [];
  let timeline = [];
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (Array.isArray(parsed)) history = parsed.filter(s => s && typeof s.id === 'string' && Number.isFinite(s.resetTimeMs));
  } catch {}
  try {
    const parsed = JSON.parse(readFileSync(timelinePath, 'utf8'));
    if (Array.isArray(parsed)) {
      const sorted = parsed
        .map(entry => ({ email: normalizeEmail(entry?.email), sinceMs: Number(entry?.sinceMs) }))
        .filter(entry => entry.email && Number.isFinite(entry.sinceMs) && entry.sinceMs >= 0)
        .sort((a, b) => a.sinceMs - b.sinceMs);
      for (const entry of sorted) {
        if (!timeline.length || timeline[timeline.length - 1].email !== entry.email) timeline.push(entry);
      }
      timeline = timeline.slice(-MAX_TIMELINE_ENTRIES);
    }
  } catch {}

  const saveTimeline = () => {
    atomicWriteJson(timelinePath, timeline);
  };

  function collapseTimeline(entries) {
    const out = [];
    for (const entry of entries) {
      if (!entry?.email || !Number.isFinite(entry.sinceMs) || entry.sinceMs < 0) continue;
      if (!out.length || out[out.length - 1].email !== entry.email) {
        out.push({ email: entry.email, sinceMs: entry.sinceMs });
      }
    }
    return out.slice(-MAX_TIMELINE_ENTRIES);
  }

  function backfillHistoricalTimeline() {
    if (timeline.length > 0 && timeline[0].sinceMs === 0) return;
    const obs = [];
    let savedAccountCount = 0;
    for (const entry of history) {
      if (!entry || typeof entry.id !== 'string' || !entry.id.includes('::')) continue;
      const email = normalizeEmail(entry.id.slice(0, entry.id.indexOf('::')));
      const atMs = Number(entry.lastAt);
      if (email && Number.isFinite(atMs) && atMs > 0) obs.push({ email, atMs });
    }
    try {
      const parsed = JSON.parse(readFileSync(join(directory, 'accounts.json'), 'utf8'));
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.accounts)) {
        const real = parsed.accounts.filter(a => a && a.source !== 'preview' && !String(a.id || '').startsWith('preview-') && normalizeEmail(a.email));
        savedAccountCount = real.length;
        for (const acct of real) {
          const email = normalizeEmail(acct.email);
          for (const ts of [acct.lastUsedAtMs, acct.syncedAtMs]) {
            if (Number.isFinite(ts) && ts > 0) obs.push({ email, atMs: ts });
          }
        }
      }
    } catch {}
    if (!obs.length) return;
    const distinctEmails = new Set(obs.map(o => o.email));
    for (const entry of timeline) distinctEmails.add(entry.email);
    if (distinctEmails.size <= 1 && savedAccountCount <= 1) return;
    const cutoff = timeline.length ? timeline[0].sinceMs : Infinity;
    const earlier = obs.filter(o => o.atMs < cutoff).sort((a, b) => a.atMs - b.atMs);
    if (!earlier.length) return;
    const merged = collapseTimeline([
      ...earlier.map(o => ({ email: o.email, sinceMs: o.atMs })),
      ...timeline
    ]);
    if (merged.length && (merged.length !== timeline.length || merged[0].sinceMs !== timeline[0]?.sinceMs || merged[0].email !== timeline[0]?.email)) {
      timeline = merged;
      saveTimeline();
    }
  }
  backfillHistoricalTimeline();

  function recordAccount(email, now = Date.now(), { knownAccountCount = 0 } = {}) {
    const normalized = normalizeEmail(email);
    if (!normalized) return timeline.slice();
    const ts = Number.isFinite(now) ? now : Date.now();
    if (!timeline.length) {
      timeline.push({ email: normalized, sinceMs: knownAccountCount > 1 ? ts : 0 });
      saveTimeline();
      return timeline.slice();
    }
    const last = timeline[timeline.length - 1];
    if (last.email === normalized) return timeline.slice();
    const sinceMs = ts > last.sinceMs ? ts : last.sinceMs + 1;
    timeline.push({ email: normalized, sinceMs });
    if (timeline.length > MAX_TIMELINE_ENTRIES) timeline = timeline.slice(-MAX_TIMELINE_ENTRIES);
    saveTimeline();
    return timeline.slice();
  }

  function emailAt(timestampMs) {
    if (!Number.isFinite(timestampMs) || !timeline.length) return '';
    for (let i = timeline.length - 1; i >= 0; i--) {
      if (timestampMs >= timeline[i].sinceMs) return timeline[i].email;
    }
    return '';
  }

  function accounts() {
    const seen = new Set();
    const out = [];
    for (let i = timeline.length - 1; i >= 0; i--) {
      const email = timeline[i].email;
      if (email && !seen.has(email)) {
        seen.add(email);
        out.push(email);
      }
    }
    return out;
  }

  return {
    recordAccount,
    emailAt,
    accounts,
    timeline() {
      return timeline.map(entry => ({ ...entry }));
    },
    observe(groups, requests, rates, now = Date.now(), accountKey = '', options = {}) {
      if (!Array.isArray(groups) || groups.length > 10) throw Error('额度数据无效');
      const capturedAtMs = Number.isFinite(options?.capturedAtMs) && options.capturedAtMs > 0
        ? Math.min(now, Math.floor(options.capturedAtMs))
        : now;
      const scope = normalizeEmail(accountKey);
      if (scope) recordAccount(scope, now, { knownAccountCount: Number(options?.knownAccountCount) || 0 });
      const distinctEmails = new Set(timeline.map(entry => entry.email));
      const hasExplicitEmails = Array.isArray(requests) && requests.some(req => Boolean(normalizeEmail(req?.accountEmail)));
      const resolveAccountEmail = typeof options?.resolveAccountEmail === 'function' ? options.resolveAccountEmail : null;
      const sharedQuotaPool = Boolean(options?.sharedQuotaPool);
      const isolateByAccount = !sharedQuotaPool && Boolean(scope && (resolveAccountEmail || distinctEmails.size > 1 || hasExplicitEmails || (timeline.length > 0 && timeline[0].sinceMs > 0)));
      const pricingMode = options?.pricingMode === 'standard' ? 'standard' : 'promo';
      const hasArgonPool = groups.some(g =>
        Array.isArray(g?.buckets) && g.buckets.some(b => b && b.disabled !== true && quotaBucketPoolKey(g?.displayName || '', b?.bucketId || '') === 'argon')
      );
      const result = [];
      for (const group of groups) {
        for (const bucket of group.buckets || []) {
          const fraction = bucket.remainingFraction;
          if (typeof fraction !== 'number' || fraction < 0 || fraction > 1 || typeof bucket.bucketId !== 'string') continue;
          const id = bucket.bucketId, historyId = scope ? `${scope}::${id}` : id, resetTimeMs = bucket.resetTimeMs;
          const poolKey = quotaBucketPoolKey(group?.displayName || '', id);
          const isWeekly = bucket.window === 'weekly' || /weekly/i.test(id);
          const windowMs = isWeekly ? SEVEN_DAYS_MS : FIVE_HOURS_MS;
          let cycleStartMs = Number.isFinite(resetTimeMs) ? resetTimeMs - windowMs : now - windowMs;
          let clampedLastFullAt = 0;

          if (fraction >= 1) {
            const markerIdx = history.findIndex(s => s && s.id === historyId && s.fullMarker === true);
            const prevMarker = markerIdx >= 0 ? history[markerIdx] : null;
            if (!Number.isFinite(prevMarker?.lastFullAt) || capturedAtMs > prevMarker.lastFullAt) {
              const markerResetMs = Math.max(
                Number.isFinite(resetTimeMs) ? resetTimeMs : 0,
                Number.isFinite(prevMarker?.resetTimeMs) ? prevMarker.resetTimeMs : 0,
                capturedAtMs + windowMs
              );
              const markerRecord = { id: historyId, fullMarker: true, active: false, lastFullAt: capturedAtMs, resetTimeMs: markerResetMs };
              if (markerIdx >= 0) history.splice(markerIdx, 1);
              history.push(markerRecord);
            }
          }

          if (Number.isFinite(resetTimeMs) && fraction < 1) {
            // A small overlap with the nominal start can be old-cycle data, and nearby
            // reset times can be readings of the same cycle. Neither is evidence of an early reset.
            const previous = history
              .filter(s => s.id === historyId && s.active &&
                s.resetTimeMs > cycleStartMs + CYCLE_START_OVERLAP_MS &&
                s.resetTimeMs < resetTimeMs - RESET_TIME_JITTER_MS &&
                Number.isFinite(s.lastAt) && s.lastAt > cycleStartMs &&
                s.lastAt < s.resetTimeMs && s.lastAt <= now)
              .sort((a, b) => b.resetTimeMs - a.resetTimeMs)[0];
            if (previous) cycleStartMs = previous.lastAt;
          }
          if (fraction < 1) {
            const fullMarker = history.find(s => s && s.id === historyId && s.fullMarker === true && Number.isFinite(s.lastFullAt));
            if (fullMarker && fullMarker.lastFullAt > cycleStartMs && fullMarker.lastFullAt < now) {
              cycleStartMs = fullMarker.lastFullAt;
              clampedLastFullAt = fullMarker.lastFullAt;
            }
          }

          const delta = 1 - fraction;
          let estimateUsd = null, estimateTokens = null, observedCost = 0, observedTokens = 0, count = 0;
          let unpricedRequests = 0, unpricedTokens = 0;
          let earliestRequestMs = cycleStartMs;
          const cycleEntries = [];
          if (delta > 0 && poolKey) {
            for (const request of requests) {
              if (requestQuotaPoolKey(request.model, hasArgonPool) !== poolKey) continue;
              const billedAt = Number.isFinite(request.timestampMs)
                ? request.timestampMs + (Number.isFinite(request.durationMs) && request.durationMs > 0 ? request.durationMs : 0)
                : null;
              if (billedAt == null || billedAt <= cycleStartMs || billedAt > now) continue;
              if (!sharedQuotaPool && scope && request.isSshPeer && !normalizeEmail(request.accountEmail)) continue;
              if (isolateByAccount) {
                const reqEmail = normalizeEmail(request.accountEmail)
                  || (resolveAccountEmail ? normalizeEmail(resolveAccountEmail(request)) : emailAt(billedAt));
                if (reqEmail !== scope) continue;
              }
              const { inputTokens, cacheReadTokens, outputTokens } = request;
              const tokens = [inputTokens, cacheReadTokens, outputTokens]
                .reduce((sum, value) => sum + (Number.isFinite(value) && value > 0 ? value : 0), 0);
              const free = tokens === 0 || request.safetyMonitor === true || request.costUsd === 0;
              const estimatedCost = free ? 0 : estimateCost(request, rates, { pricingMode });
              const cost = Number.isFinite(estimatedCost) ? estimatedCost : null;
              if (!free && Number.isFinite(request.timestampMs)) earliestRequestMs = Math.min(earliestRequestMs, request.timestampMs);
              cycleEntries.push({ billedAt, cost, tokens });
              observedCost += cost ?? 0;
              observedTokens += tokens;
              count++;
              if (cost == null) {
                unpricedRequests++;
                unpricedTokens += tokens;
              }
            }
          }
          const measureUntil = limitMs => {
            let cpCost = 0, cpTokens = 0, cpCount = 0, cpUnpriced = 0, cpUnpricedTokens = 0;
            for (const entry of cycleEntries) {
              if (entry.billedAt <= limitMs) {
                cpCost += entry.cost ?? 0;
                cpTokens += entry.tokens;
                cpCount++;
                if (entry.cost == null) {
                  cpUnpriced++;
                  cpUnpricedTokens += entry.tokens;
                }
              }
            }
            return { observedCost: cpCost, observedTokens: cpTokens, observedRequests: cpCount, unpricedRequests: cpUnpriced, unpricedTokens: cpUnpricedTokens };
          };

          const currentCp = {
            atMs: now,
            fraction,
            observedCost,
            observedTokens,
            observedRequests: count,
            unpricedRequests,
            unpricedTokens,
            pricingMode,
            ...(sharedQuotaPool ? { sharedQuotaPool: true } : {})
          };

          let checkpoints = [];
          let pendingCheckpoint = null;
          let untrackedRemoteGap = false;
          let evictedGaps = [];
          let modesCanDiffer = false;
          let currentIdx = -1;
          if (Number.isFinite(resetTimeMs) && fraction < 1) {
            currentIdx = history.findIndex(s => s && !s.fullMarker && s.id === historyId && s.resetTimeMs === resetTimeMs);
            const previous = currentIdx >= 0 ? history[currentIdx] : null;
            const existing = (previous?.clampedLastFullAt || 0) === clampedLastFullAt ? previous : null;
            const storedCheckpoints = Array.isArray(existing?.checkpoints) ? existing.checkpoints : [];
            // Prices use request start dates, even for a request that finished in this cycle.
            modesCanDiffer = Array.isArray(rates) && rates.some(rate => rate?.until && rate.next &&
              requestQuotaPoolKey(rate.model, hasArgonPool) === poolKey &&
              earliestRequestMs < Date.parse(rate.until) && ['input', 'cache', 'output'].some(key => rate[key] !== rate.next[key]));
            const recoverCheckpoint = cp => {
              if (!cp || !Number.isFinite(cp.atMs) || !Number.isFinite(cp.fraction) ||
                  !Number.isFinite(cp.observedCost) || !Number.isFinite(cp.observedTokens) ||
                  !Number.isFinite(cp.observedRequests) || (cp.sharedQuotaPool && !sharedQuotaPool)) return null;
              const recomputed = measureUntil(cp.atMs);
              if (recomputed.observedTokens >= cp.observedTokens && recomputed.observedRequests >= cp.observedRequests) {
                return { ...cp, ...recomputed, pricingMode, ...(sharedQuotaPool ? { sharedQuotaPool: true } : {}) };
              }
              return cp;
            };
            checkpoints = storedCheckpoints.map(recoverCheckpoint).filter(Boolean);
            const storedGaps = Array.isArray(existing?.evictedGaps) ? existing.evictedGaps : [];
            const timedGaps = storedGaps.filter(gap => Number.isFinite(gap?.afterMs) &&
              Number.isFinite(gap.throughMs) && gap.afterMs < gap.throughMs);
            // Old locks may have lost their timestamps. Preserve those locks until the cycle resets.
            untrackedRemoteGap = Boolean(existing?.untrackedRemoteGap ||
              timedGaps.length < storedGaps.length || (existing?.remoteGapLocked && !storedGaps.length) ||
              (existing?.hasRemoteGap && (!checkpoints.length || checkpoints.length < storedCheckpoints.length)));
            evictedGaps = timedGaps.filter(gap => !cycleEntries.some(entry =>
              entry.tokens > 0 && entry.billedAt > gap.afterMs && entry.billedAt <= gap.throughMs));
            const lastCp = checkpoints[checkpoints.length - 1];
            // Keep the most recent skipped reading outside the history buffer. It can
            // become a boundary if the next reading reveals an actual remote drop.
            const storedPending = existing?.pendingCheckpoint;
            const pending = lastCp && storedPending?.atMs > lastCp.atMs && storedPending.atMs < now
              ? recoverCheckpoint(storedPending)
              : null;
            const pendingGap = pending && fraction < lastCp.fraction && hasUnmeasuredDrop(pending, currentCp);
            if (!lastCp) {
              checkpoints.push(currentCp);
            } else if (pendingGap || hasUnmeasuredDrop(lastCp, currentCp)) {
              // Keep both boundaries so late requests can be attributed to this drop.
              // Preserve the smaller threshold if only the prefix is backfilled.
              if (pendingGap) checkpoints.push(pending);
              checkpoints.push(observedTokens === 0 ? { ...currentCp, zeroRequestDrop: true } : currentCp);
            } else if (
              count > 0 && count >= lastCp.observedRequests && observedTokens >= lastCp.observedTokens &&
              (lastCp.fraction - fraction >= 0.005 ||
                (fraction < lastCp.fraction && count > lastCp.observedRequests))
            ) {
              checkpoints.push(currentCp);
            } else if (count > 0 && count >= lastCp.observedRequests && observedTokens >= lastCp.observedTokens) {
              // Repeated identical readings retain the original timestamp for the gap threshold.
              pendingCheckpoint = pending && pending.fraction === fraction &&
                pending.observedRequests === count && pending.observedTokens === observedTokens
                ? pending
                : currentCp;
            }
          }

          const evictedCount = Math.max(0, checkpoints.length - MAX_CHECKPOINTS);
          const activeCheckpoints = checkpoints.slice(evictedCount);
          let effectiveObservedRequests = count;
          let effectiveObservedCost = observedCost;
          let effectiveUnpricedRequests = unpricedRequests;
          let effectiveDelta = delta;
          let hasRemoteGap = untrackedRemoteGap || evictedGaps.length > 0;
          if (delta > 0) {
            // Keep the time bounds of unresolved drops when their checkpoints roll out.
            const points = checkpoints.slice();
            const lastPoint = points[points.length - 1];
            if (!lastPoint || lastPoint.atMs < now || lastPoint.fraction !== fraction || lastPoint.observedRequests !== count || lastPoint.observedTokens !== observedTokens) {
              points.push(currentCp);
            }
            if (points[0].fraction < 0.995 && points[0].observedTokens === 0) {
              hasRemoteGap = true;
              if (evictedCount > 0) evictedGaps.push({ afterMs: cycleStartMs, throughMs: points[0].atMs });
            }
            let historyRegressed = false;
            for (let i = 1; i < points.length; i++) {
              const prev = points[i - 1], cur = points[i];
              if (i > evictedCount && (cur.observedRequests < prev.observedRequests || cur.observedTokens < prev.observedTokens)) {
                historyRegressed = true;
              }
              if (hasUnmeasuredDrop(prev, cur)) {
                hasRemoteGap = true;
                if (i <= evictedCount) evictedGaps.push({ afterMs: prev.atMs, throughMs: cur.atMs });
              }
            }
            points.splice(0, evictedCount);

            let segDelta = 0, segCost = 0, segTokens = 0, segReqs = 0;
            let segUnpriced = 0, segUnpricedTokens = 0, segCoverageTokens = 0;
            let segCostUsable = true;
            // Even when old prices cannot be recomputed, the checkpoint still measures usage.
            const hasMatchingPriceBasis = cp => !modesCanDiffer || (cp.pricingMode || 'promo') === pricingMode;
            // Preserve the measured prefix when a later scan loses local history (without a known remote gap).
            if (historyRegressed && !hasRemoteGap && points[0].observedRequests > 0) {
              segDelta = 1 - points[0].fraction;
              const matchingPriceBasis = hasMatchingPriceBasis(points[0]);
              segCost = matchingPriceBasis ? points[0].observedCost : 0;
              segTokens = points[0].observedTokens;
              segReqs = points[0].observedRequests;
              segUnpriced = points[0].unpricedRequests ?? 0;
              const prefixUnpricedTokens = readUnpricedTokens(points[0]);
              segUnpricedTokens = prefixUnpricedTokens ?? 0;
              segCoverageTokens = prefixUnpricedTokens == null ? 0 : segTokens;
              segCostUsable = matchingPriceBasis &&
                (prefixUnpricedTokens != null || hasPricingCoverage(segTokens, segReqs, null, segUnpriced));
            }
            let runStart = points[0];
            for (let i = 1; i <= points.length; i++) {
              const runEnd = points[i - 1], next = points[i];
              // Split on history regression and drops without local token usage.
              if (next && next.observedRequests >= runEnd.observedRequests && next.observedTokens >= runEnd.observedTokens &&
                (next.observedTokens > runEnd.observedTokens || next.fraction >= runEnd.fraction)) continue;

              // Net the whole run so intermediate bounces cancel and local spend stays included.
              const dFrac = runStart.fraction - runEnd.fraction;
              const dTok = runEnd.observedTokens - runStart.observedTokens;
              const dReqs = runEnd.observedRequests - runStart.observedRequests;
              if (dFrac > 0 && dReqs > 0 && dTok > 0) {
                segDelta += dFrac;
                segTokens += dTok;
                segReqs += dReqs;
                const matchingPriceBasis = hasMatchingPriceBasis(runStart) && hasMatchingPriceBasis(runEnd);
                const dCost = matchingPriceBasis ? runEnd.observedCost - runStart.observedCost : 0;
                segCost += dCost;
                const dUnpriced = (runEnd.unpricedRequests ?? 0) - (runStart.unpricedRequests ?? 0);
                const startUnpricedTokens = readUnpricedTokens(runStart), endUnpricedTokens = readUnpricedTokens(runEnd);
                const dUnpricedTokens = startUnpricedTokens == null || endUnpricedTokens == null
                  ? null : endUnpricedTokens - startUnpricedTokens;
                segUnpriced += dUnpriced;
                if (!matchingPriceBasis || dCost < 0 || dUnpriced < 0 || dUnpriced > dReqs) segCostUsable = false;
                if (dUnpricedTokens == null) {
                  if (!hasPricingCoverage(dTok, dReqs, null, dUnpriced)) segCostUsable = false;
                } else if (dUnpricedTokens >= 0 && dUnpricedTokens <= dTok) {
                  segUnpricedTokens += dUnpricedTokens;
                  segCoverageTokens += dTok;
                } else {
                  segCostUsable = false;
                }
              }
              runStart = next;
            }
            const hasValidIncremental = segDelta >= 0.01 && segReqs >= 3 && segTokens > 0;
            if (hasValidIncremental) {
              effectiveObservedRequests = segReqs;
              effectiveObservedCost = segCost;
              effectiveUnpricedRequests = segUnpriced;
              effectiveDelta = segDelta;
              // Extrapolate the priced spend over the observed drop without guessing missing rates.
              if (segCostUsable && segCost > 0 && hasPricingCoverage(segCoverageTokens, segReqs, segUnpricedTokens, segUnpriced)) {
                estimateUsd = segCost / segDelta;
              }
              estimateTokens = segTokens / segDelta;
            } else if (hasRemoteGap || historyRegressed) {
              effectiveObservedRequests = segReqs;
              effectiveObservedCost = segCost;
              effectiveUnpricedRequests = segUnpriced;
              effectiveDelta = segDelta;
            } else if (delta >= 0.01 && count >= 3 && observedTokens > 0) {
              if (observedCost > 0 && hasPricingCoverage(observedTokens, count, unpricedTokens, unpricedRequests)) {
                estimateUsd = observedCost / delta;
              }
              estimateTokens = observedTokens / delta;
            }
          }

          if (Number.isFinite(resetTimeMs) && fraction < 1) {
            if (evictedGaps.length > MAX_CHECKPOINTS) {
              evictedGaps = evictedGaps.slice(-MAX_CHECKPOINTS);
              untrackedRemoteGap = true;
            }
            const record = {
              id: historyId,
              resetTimeMs,
              active: true,
              lastAt: now,
              checkpoints: activeCheckpoints,
              ...(clampedLastFullAt > 0 ? { clampedLastFullAt } : {}),
              ...(pendingCheckpoint ? { pendingCheckpoint } : {}),
              ...(hasRemoteGap ? { hasRemoteGap: true } : {}),
              ...(untrackedRemoteGap || evictedGaps.length ? { remoteGapLocked: true } : {}),
              ...(untrackedRemoteGap ? { untrackedRemoteGap: true } : {}),
              ...(evictedGaps.length ? { evictedGaps } : {})
            };
            if (currentIdx >= 0) history[currentIdx] = record;
            else history.push(record);
          }

          const confidence = estimateUsd == null ? 'unknown' : (effectiveDelta >= 0.05 && effectiveObservedRequests >= 8 ? 'medium' : 'low');
          result.push({
            bucketId: id,
            cycleStartMs,
            resetTimeMs: Number.isFinite(resetTimeMs) ? resetTimeMs : null,
            estimateUsd,
            estimateTokens,
            remainingTokens: estimateTokens == null ? null : estimateTokens * fraction,
            remainingUsd: estimateUsd == null ? null : estimateUsd * fraction,
            confidence,
            observedRequests: effectiveObservedRequests,
            observedCostUsd: effectiveObservedCost,
            unpricedRequests: effectiveUnpricedRequests,
            ...(estimateUsd != null && effectiveUnpricedRequests > 0 ? { partialPricing: true } : {})
          });
        }
      }
      history = history.filter(s => s.resetTimeMs > now - SEVEN_DAYS_MS).slice(-96);
      atomicWriteJson(path, history);
      return { estimates: result };
    },
    samples(accountKey = '', now = Date.now()) {
      const scope = normalizeEmail(accountKey);
      const active = history.filter(s => s && s.active && Number.isFinite(s.resetTimeMs) && s.resetTimeMs > now - SEVEN_DAYS_MS);
      const hasScopedEntries = active.some(s => s.id.includes('::'));
      const scoped = scope ? active.filter(s => s.id.startsWith(`${scope}::`)) : [];
      const chosen = scoped.length ? scoped : (!scope || !hasScopedEntries ? active.filter(s => !s.id.includes('::')) : []);
      const latestByBucket = new Map();
      for (const entry of chosen) {
        const bucketId = entry.id.includes('::') ? entry.id.slice(entry.id.indexOf('::') + 2) : entry.id;
        if (!bucketId) continue;
        const prev = latestByBucket.get(bucketId);
        const curLastAt = Number.isFinite(entry.lastAt) ? entry.lastAt : 0;
        const prevLastAt = Number.isFinite(prev?.lastAt) ? prev.lastAt : 0;
        if (!prev || curLastAt > prevLastAt || (curLastAt === prevLastAt && entry.resetTimeMs > prev.resetTimeMs)) {
          latestByBucket.set(bucketId, {
            bucketId,
            resetTimeMs: entry.resetTimeMs,
            lastAt: Number.isFinite(entry.lastAt) ? entry.lastAt : null
          });
        }
      }
      return [...latestByBucket.values()];
    }
  };
}
