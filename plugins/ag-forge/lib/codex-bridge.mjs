// Lightweight local Codex rollout quota reader (read-only, zero subprocesses).
import { closeSync, fstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ROLLOUT_TAIL_BYTES = 256 * 1024;

function resolveCodexHome({ home = homedir(), env = process.env } = {}) {
  const fromEnv = typeof env?.CODEX_HOME === 'string' ? env.CODEX_HOME.trim() : '';
  return fromEnv || join(home, '.codex');
}

function listDirEntriesDesc(dirPath) {
  try {
    return readdirSync(dirPath, { withFileTypes: true })
      .sort((a, b) => b.name.localeCompare(a.name));
  } catch {
    return [];
  }
}

function readFileTailUtf8(filePath, maxBytes) {
  let fd;
  try {
    fd = openSync(filePath, 'r');
    const st = fstatSync(fd);
    if (!st.isFile() || st.size <= 0) return { text: '', truncated: false, size: 0 };
    const size = st.size;
    const startOffset = size > maxBytes ? size - maxBytes : 0;
    const readLen = size - startOffset;
    const buf = Buffer.allocUnsafe(readLen);
    let offset = 0;
    while (offset < readLen) {
      const bytesRead = readSync(fd, buf, offset, readLen - offset, startOffset + offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
    }
    let text = buf.subarray(0, offset).toString('utf8');
    const truncated = startOffset > 0;
    if (truncated) {
      const firstNewline = text.indexOf('\n');
      text = firstNewline >= 0 ? text.slice(firstNewline + 1) : '';
    }
    return { text, truncated, size };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

function normalizeCodexRateLimits(limits) {
  if (!limits) return null;
  const quota = {};
  for (const win of [limits.primary, limits.secondary]) {
    const minutes = win?.window_minutes ?? win?.windowDurationMins;
    const used = win?.used_percent ?? win?.usedPercent;
    const resetsAt = win?.resets_at ?? win?.resetsAt;
    const key = minutes === 300 ? 'fiveHour' : minutes === 10080 ? 'weekly' : '';
    if (!key || !Number.isFinite(used) || quota[key]) continue;
    quota[key] = {
      remainingFraction: Math.max(0, Math.min(1, 1 - used / 100)),
      resetsAt: Number.isFinite(resetsAt) && resetsAt > 0 ? resetsAt : null
    };
  }
  return quota.fiveHour || quota.weekly ? quota : null;
}

export function parseCodexRolloutQuota(text) {
  let latest = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.includes('rate_limits')) continue;
    try {
      const event = JSON.parse(line);
      const limits = event?.payload?.rate_limits;
      const observedAt = Date.parse(event?.timestamp);
      if (!limits || (limits.limit_id != null && limits.limit_id !== 'codex') || !Number.isFinite(observedAt) || observedAt < (latest?.observedAt ?? 0)) continue;
      const quota = normalizeCodexRateLimits(limits);
      if (quota) latest = { quota, observedAt };
    } catch { /* A rollout can end with a partially written line. */ }
  }
  return latest;
}

function readRecentCodexQuota({ home, env, now }) {
  const sessions = join(resolveCodexHome({ home, env }), 'sessions');
  const date = new Date(now);
  let latest = null;
  for (let day = 0; day < 2; day++) {
    const folder = join(sessions, String(date.getFullYear()), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'));
    const paths = listDirEntriesDesc(folder)
      .filter(entry => entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name))
      .slice(0, 12);
    for (const entry of paths) {
      const tail = readFileTailUtf8(join(folder, entry.name), ROLLOUT_TAIL_BYTES);
      const sample = tail && parseCodexRolloutQuota(tail.text);
      if (sample && sample.observedAt > (latest?.observedAt ?? 0)) latest = sample;
    }
    date.setDate(date.getDate() - 1);
  }
  return latest;
}

export function createCodexQuotaReader({ home = homedir(), env = process.env, now = Date.now } = {}) {
  const staleMs = 5 * 60_000;
  let lastScan = -Infinity;
  let sample = null;

  function current(time) {
    if (!sample || time - sample.observedAt >= staleMs) return null;
    const live = Object.entries(sample.quota).filter(([, win]) => !win.resetsAt || win.resetsAt * 1000 > time);
    return live.length ? Object.fromEntries(live) : null;
  }

  return async function readCodexQuota(opts = {}) {
    const time = now();
    if (opts.force || time - lastScan >= 60_000) {
      lastScan = time;
      const rollout = readRecentCodexQuota({ home, env, now: time });
      if (rollout && rollout.observedAt > (sample?.observedAt ?? 0)) sample = rollout;
    }
    return current(now());
  };
}
