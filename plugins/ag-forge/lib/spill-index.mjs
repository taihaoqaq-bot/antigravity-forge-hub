/**
 * Zero-dependency BM25 snippet retriever for oversized command logs and spill files.
 * Inspired by local sandboxed context-compression workflows without native binary deps.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_INDEX_FILE_BYTES = 16 * 1024 * 1024;

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9_\u4e00-\u9fff]+/u)
    .filter(tok => tok.length >= 2);
}

/**
 * Rank and extract compact matching line windows from raw text using lightweight BM25 scoring.
 */
export function searchSpillText(rawText, query, {
  maxResults = 6,
  contextLines = 2,
  maxChars = 2400
} = {}) {
  const text = String(rawText || '');
  const lines = text.split(/\r?\n/);
  const qRaw = String(query || '').trim();
  if (!qRaw) {
    return {
      query: '',
      totalLines: lines.length,
      totalBytes: Buffer.byteLength(text, 'utf8'),
      matches: [],
      rendered: ''
    };
  }

  const qTerms = [...new Set(tokenize(qRaw))];
  const qLower = qRaw.toLowerCase();
  const docTokens = lines.map(line => tokenize(line));
  const N = Math.max(1, lines.length);
  const avgLen = Math.max(1, docTokens.reduce((sum, arr) => sum + arr.length, 0) / N);

  const df = new Map();
  for (const term of qTerms) {
    let count = 0;
    for (const toks of docTokens) {
      if (toks.includes(term)) count++;
    }
    df.set(term, count);
  }

  const k1 = 1.2;
  const b = 0.75;
  const scored = [];
  for (let i = 0; i < lines.length; i++) {
    const lineLower = lines[i].toLowerCase();
    const toks = docTokens[i];
    let score = 0;

    if (lineLower.includes(qLower)) score += 6;
    for (const term of qTerms) {
      let tf = 0;
      for (const tok of toks) {
        if (tok === term) tf++;
      }
      if (!tf) continue;
      const docFreq = df.get(term) || 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (toks.length / avgLen))));
    }

    if (score > 0) {
      scored.push({ lineIdx: i, score });
    }
  }

  scored.sort((a, bItem) => bItem.score - a.score || a.lineIdx - bItem.lineIdx);

  // Merge overlapping windows while preserving top ranked hits
  const picked = [];
  const covered = new Set();
  for (const hit of scored) {
    if (picked.length >= maxResults) break;
    if (covered.has(hit.lineIdx)) continue;
    const start = Math.max(0, hit.lineIdx - contextLines);
    const end = Math.min(lines.length - 1, hit.lineIdx + contextLines);
    for (let j = start; j <= end; j++) covered.add(j);
    picked.push({
      startLine: start + 1,
      endLine: end + 1,
      matchLine: hit.lineIdx + 1,
      score: Number(hit.score.toFixed(2)),
      snippet: lines.slice(start, end + 1).map((l, off) => `${start + off + 1}: ${l}`).join('\n')
    });
  }

  let rendered = `[spill-index] query="${qRaw}" hits=${scored.length} showing=${picked.length} totalLines=${lines.length}\n`;
  for (const block of picked) {
    const chunk = `--- L${block.startLine}-L${block.endLine} (score=${block.score}) ---\n${block.snippet}\n`;
    if (rendered.length + chunk.length > maxChars) {
      rendered += `... (truncated at ${maxChars} chars)\n`;
      break;
    }
    rendered += chunk;
  }

  return {
    query: qRaw,
    totalLines: lines.length,
    totalBytes: Buffer.byteLength(text, 'utf8'),
    totalHits: scored.length,
    matches: picked,
    rendered: rendered.trimEnd()
  };
}

export function searchSpillFile(filePath, query, options = {}) {
  const abs = resolve(String(filePath || ''));
  if (!existsSync(abs)) {
    throw new Error(`Log or spill file not found: ${abs}`);
  }
  const st = statSync(abs);
  if (!st.isFile()) {
    throw new Error(`Path is not a file: ${abs}`);
  }
  if (st.size > MAX_INDEX_FILE_BYTES) {
    throw new Error(`File exceeds ${MAX_INDEX_FILE_BYTES} byte limit: ${st.size} bytes`);
  }
  const raw = readFileSync(abs, 'utf8');
  return { file: abs, ...searchSpillText(raw, query, options) };
}

function isDirectEntry() {
  try {
    return resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1] || '').toLowerCase();
  } catch {
    return false;
  }
}

if (isDirectEntry()) {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const pos = args.filter(a => a !== '--json');
  const [filePath, ...qParts] = pos;
  const query = qParts.join(' ').trim();
  if (!filePath || !query) {
    console.error('Usage: ag-run.cmd search-log <filePath> <query> [--json]');
    process.exit(1);
  }
  try {
    const res = searchSpillFile(filePath, query);
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(res.rendered || `[spill-index] No matches for "${query}" in ${res.file} (${res.totalLines} lines)`);
    }
  } catch (err) {
    console.error(err?.message || String(err));
    process.exit(1);
  }
}
