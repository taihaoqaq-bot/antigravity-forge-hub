import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN_ROOT = join(REPO_ROOT, 'plugins', 'ag-forge');
const LIB_DIR = join(PLUGIN_ROOT, 'lib');

const KEYWORDS = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete',
  'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import',
  'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'static', 'super', 'switch', 'this',
  'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'async', 'from', 'as',
  'get', 'set', 'target', 'meta'
]);

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'throw', 'case', 'in', 'instanceof', 'typeof', 'void', 'delete', 'new', 'yield', 'await', 'else', 'do', 'of'
]);

const CTRL_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

function tokenize(code) {
  const tokens = [];
  const len = code.length;
  let i = 0;
  let line = 1;
  const tplBraceStack = [];
  const parenCtrlStack = [];

  const canStartRegex = () => {
    if (!tokens.length) return true;
    const prev = tokens[tokens.length - 1];
    if (prev.type === 'id') return REGEX_PREV_KEYWORDS.has(prev.value);
    if (prev.type === 'num' || prev.type === 'str' || prev.type === 'tpl' || prev.type === 'regex') return false;
    if (prev.type === 'punct') {
      if (prev.value === ']' || prev.value === '++' || prev.value === '--') return false;
      if (prev.value === ')') return Boolean(prev.ctrlClose);
      if (prev.value === '}') return !prev.isExprBlock;
      return true;
    }
    return true;
  };

  while (i < len) {
    const ch = code[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v') { i++; continue; }
    if (ch === '\n') { line++; i++; continue; }
    // Comments
    if (ch === '/' && code[i + 1] === '/') {
      i += 2;
      while (i < len && code[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    // Strings
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLine = line;
      i++;
      while (i < len && code[i] !== quote) {
        if (code[i] === '\\') { if (code[i + 1] === '\n') line++; i += 2; continue; }
        if (code[i] === '\n') line++;
        i++;
      }
      i++;
      tokens.push({ type: 'str', value: quote, line: startLine });
      continue;
    }
    // Template literal start
    if (ch === '`') {
      const startLine = line;
      i++;
      while (i < len) {
        if (code[i] === '\\') { if (code[i + 1] === '\n') line++; i += 2; continue; }
        if (code[i] === '$' && code[i + 1] === '{') {
          tokens.push({ type: 'tpl_head', value: '`', line: startLine });
          tplBraceStack.push(0);
          i += 2;
          break;
        }
        if (code[i] === '`') {
          i++;
          tokens.push({ type: 'tpl', value: '`', line: startLine });
          break;
        }
        if (code[i] === '\n') line++;
        i++;
      }
      continue;
    }
    // Template expression closing brace
    if (ch === '}' && tplBraceStack.length && tplBraceStack[tplBraceStack.length - 1] === 0) {
      tplBraceStack.pop();
      const startLine = line;
      i++;
      while (i < len) {
        if (code[i] === '\\') { if (code[i + 1] === '\n') line++; i += 2; continue; }
        if (code[i] === '$' && code[i + 1] === '{') {
          tokens.push({ type: 'tpl_mid', value: '${', line: startLine });
          tplBraceStack.push(0);
          i += 2;
          break;
        }
        if (code[i] === '`') {
          i++;
          tokens.push({ type: 'tpl', value: '`', line: startLine });
          break;
        }
        if (code[i] === '\n') line++;
        i++;
      }
      continue;
    }
    // Regex literal
    if (ch === '/' && canStartRegex()) {
      const startLine = line;
      i++;
      let inClass = false;
      while (i < len) {
        const c = code[i];
        if (c === '\\') { i += 2; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) { i++; break; }
        else if (c === '\n') break;
        i++;
      }
      while (i < len && /[a-z]/i.test(code[i])) i++;
      tokens.push({ type: 'regex', value: '//', line: startLine });
      continue;
    }
    // Numbers
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(code[i + 1] || ''))) {
      const start = i;
      i++;
      while (i < len && /[0-9a-fA-FxXoObBn._]/.test(code[i])) {
        if ((code[i] === 'e' || code[i] === 'E') && (code[i + 1] === '+' || code[i + 1] === '-')) i += 2;
        else i++;
      }
      tokens.push({ type: 'num', value: code.slice(start, i), line });
      continue;
    }
    // Identifiers
    if (/[A-Za-z_$]/.test(ch) || ch.charCodeAt(0) > 127) {
      const start = i;
      i++;
      while (i < len && (/[A-Za-z0-9_$]/.test(code[i]) || code.charCodeAt(i) > 127)) i++;
      tokens.push({ type: 'id', value: code.slice(start, i), line });
      continue;
    }
    // Multi-char punctuation
    const three = code.slice(i, i + 3);
    if (three === '...' || three === '===' || three === '!==' || three === '>>>' || three === '&&=' || three === '||=' || three === '??=' || three === '**=') {
      tokens.push({ type: 'punct', value: three, line });
      i += 3;
      continue;
    }
    const two = code.slice(i, i + 2);
    if (['=>', '?.', '++', '--', '&&', '||', '??', '==', '!=', '<=', '>=', '<<', '>>', '**', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^='].includes(two)) {
      tokens.push({ type: 'punct', value: two, line });
      i += 2;
      continue;
    }
    if (ch === '{' && tplBraceStack.length) tplBraceStack[tplBraceStack.length - 1]++;
    if (ch === '}' && tplBraceStack.length) tplBraceStack[tplBraceStack.length - 1]--;
    if (ch === '(') {
      const prev = tokens[tokens.length - 1];
      parenCtrlStack.push(prev?.type === 'id' && CTRL_PAREN_KEYWORDS.has(prev.value));
      tokens.push({ type: 'punct', value: '(', line });
      i++;
      continue;
    }
    if (ch === ')') {
      const ctrlClose = parenCtrlStack.pop() || false;
      tokens.push({ type: 'punct', value: ')', line, ctrlClose });
      i++;
      continue;
    }
    tokens.push({ type: 'punct', value: ch, line });
    i++;
  }
  return tokens;
}

/**
 * Lightweight scope + binding + same-scope synchronous TDZ analyzer for JS/ESM sources.
 * Collects lexical/function bindings across blocks, functions, arrow functions, loops, catch clauses,
 * destructuring declarations/params, and ESM imports, then verifies zero undeclared free identifiers
 * and zero same-scope synchronous references before const/let/class declaration.
 */
function analyzeScopes(code, allowedGlobals) {
  const tokens = tokenize(code);
  const n = tokens.length;

  function makeScope(parent, kind, startIdx) {
    return {
      parent,
      kind, // 'module' | 'function' | 'block'
      startIdx,
      endIdx: n,
      bindings: new Map(), // name -> { kind, declIdx, initEndIdx }
      children: [],
      refs: [] // { name, idx, line, inTypeof }
    };
  }

  function nearestFunctionScope(scope) {
    let cur = scope;
    while (cur && cur.kind === 'block') cur = cur.parent;
    return cur || scope;
  }

  function declare(scope, name, kind, declIdx, initEndIdx = declIdx) {
    if (!name || KEYWORDS.has(name)) return;
    const target = (kind === 'var' || kind === 'func') ? nearestFunctionScope(scope) : scope;
    const existing = target.bindings.get(name);
    if (!existing || declIdx < existing.declIdx) {
      target.bindings.set(name, { kind, declIdx, initEndIdx });
    }
  }

  const root = makeScope(null, 'module', 0);

  function matchClose(openIdx, openChar, closeChar) {
    let depth = 0;
    for (let k = openIdx; k < n; k++) {
      const t = tokens[k];
      if (t.type === 'punct' && t.value === openChar) depth++;
      else if (t.type === 'punct' && t.value === closeChar) {
        depth--;
        if (depth === 0) return k;
      }
    }
    return n - 1;
  }

  // Extract binding identifiers from a destructuring pattern [start, end] (inclusive)
  // Also records default value expression ranges so we still scan expressions inside defaults.
  function collectPatternBindings(start, end, scope, kind, declIdx, exprRanges) {
    let i = start;
    while (i <= end) {
      const t = tokens[i];
      if (!t) break;
      if (t.type === 'punct' && (t.value === '...' || t.value === ',')) { i++; continue; }
      if (t.type === 'punct' && t.value === '{') {
        const close = Math.min(end, matchClose(i, '{', '}'));
        let k = i + 1;
        while (k < close) {
          if (tokens[k].type === 'punct' && tokens[k].value === ',') { k++; continue; }
          if (tokens[k].type === 'punct' && tokens[k].value === '...') {
            k++;
            if (k < close && tokens[k].type === 'id') { declare(scope, tokens[k].value, kind, declIdx, close); k++; }
            continue;
          }
          // Computed property key: { [expr]: pat }
          if (tokens[k].type === 'punct' && tokens[k].value === '[') {
            const cBracket = Math.min(close - 1, matchClose(k, '[', ']'));
            exprRanges.push([k + 1, cBracket - 1]);
            k = cBracket + 1;
            if (k < close && tokens[k].type === 'punct' && tokens[k].value === ':') k++;
            const valStart = k;
            let d = 0;
            while (k < close) {
              if (tokens[k].type === 'punct' && (tokens[k].value === '{' || tokens[k].value === '[' || tokens[k].value === '(')) d++;
              else if (tokens[k].type === 'punct' && (tokens[k].value === '}' || tokens[k].value === ']' || tokens[k].value === ')')) d--;
              else if (d === 0 && tokens[k].type === 'punct' && tokens[k].value === ',') break;
              k++;
            }
            collectPatternBindings(valStart, k - 1, scope, kind, declIdx, exprRanges);
            continue;
          }
          // Key: pattern  OR  shorthand [= default]
          const keyTok = tokens[k];
          if (k + 1 < close && tokens[k + 1].type === 'punct' && tokens[k + 1].value === ':') {
            k += 2;
            const valStart = k;
            let d = 0;
            while (k < close) {
              if (tokens[k].type === 'punct' && (tokens[k].value === '{' || tokens[k].value === '[' || tokens[k].value === '(')) d++;
              else if (tokens[k].type === 'punct' && (tokens[k].value === '}' || tokens[k].value === ']' || tokens[k].value === ')')) d--;
              else if (d === 0 && tokens[k].type === 'punct' && tokens[k].value === ',') break;
              k++;
            }
            collectPatternBindings(valStart, k - 1, scope, kind, declIdx, exprRanges);
            continue;
          }
          if (keyTok.type === 'id') {
            declare(scope, keyTok.value, kind, declIdx, close);
            k++;
            if (k < close && tokens[k].type === 'punct' && tokens[k].value === '=') {
              k++;
              const defStart = k;
              let d = 0;
              while (k < close) {
                if (tokens[k].type === 'punct' && (tokens[k].value === '{' || tokens[k].value === '[' || tokens[k].value === '(')) d++;
                else if (tokens[k].type === 'punct' && (tokens[k].value === '}' || tokens[k].value === ']' || tokens[k].value === ')')) d--;
                else if (d === 0 && tokens[k].type === 'punct' && tokens[k].value === ',') break;
                k++;
              }
              exprRanges.push([defStart, k - 1]);
            }
            continue;
          }
          k++;
        }
        i = close + 1;
        if (i <= end && tokens[i].type === 'punct' && tokens[i].value === '=') {
          exprRanges.push([i + 1, end]);
          return;
        }
        continue;
      }
      if (t.type === 'punct' && t.value === '[') {
        const close = Math.min(end, matchClose(i, '[', ']'));
        let k = i + 1;
        while (k < close) {
          if (tokens[k].type === 'punct' && tokens[k].value === ',') { k++; continue; }
          const elemStart = k;
          let d = 0;
          while (k < close) {
            if (tokens[k].type === 'punct' && (tokens[k].value === '{' || tokens[k].value === '[' || tokens[k].value === '(')) d++;
            else if (tokens[k].type === 'punct' && (tokens[k].value === '}' || tokens[k].value === ']' || tokens[k].value === ')')) d--;
            else if (d === 0 && tokens[k].type === 'punct' && tokens[k].value === ',') break;
            k++;
          }
          collectPatternBindings(elemStart, k - 1, scope, kind, declIdx, exprRanges);
        }
        i = close + 1;
        if (i <= end && tokens[i].type === 'punct' && tokens[i].value === '=') {
          exprRanges.push([i + 1, end]);
          return;
        }
        continue;
      }
      if (t.type === 'id') {
        declare(scope, t.value, kind, declIdx, end);
        i++;
        if (i <= end && tokens[i].type === 'punct' && tokens[i].value === '=') {
          exprRanges.push([i + 1, end]);
          return;
        }
        continue;
      }
      i++;
    }
  }

  function isObjectLiteralOpen(braceIdx) {
    if (braceIdx === 0) return false;
    const prev = tokens[braceIdx - 1];
    if (!prev) return false;
    if (prev.type === 'punct') {
      if (prev.value === ':') {
        // Distinguish `case X: { ... }` / `default: { ... }` block statements from object/ternary colons
        if (tokens[braceIdx - 2]?.type === 'id' && tokens[braceIdx - 2].value === 'default') return false;
        let p = braceIdx - 2;
        let depth = 0;
        while (p >= 0) {
          const tk = tokens[p];
          if (tk.type === 'punct') {
            if (tk.value === ')' || tk.value === ']' || tk.value === '}') depth++;
            else if (tk.value === '(' || tk.value === '[' || tk.value === '{') {
              if (depth === 0) break;
              depth--;
            } else if (depth === 0 && (tk.value === ';' || tk.value === ',' || tk.value === '?')) {
              break;
            }
          } else if (depth === 0 && tk.type === 'id' && tk.value === 'case') {
            return false;
          }
          p--;
        }
        return true;
      }
      if (['(', '[', ',', '=', '?', '&&', '||', '??', '!', '+', '-', '*', '/', '%', '=>', '...', '==', '!=', '===', '!==', '<', '>', '<=', '>='].includes(prev.value)) {
        // Note: `() => {` is a function body, not an object literal!
        if (prev.value === '=>') return false;
        return true;
      }
      return false;
    }
    if (prev.type === 'id') {
      return ['return', 'throw', 'case', 'yield', 'await', 'of', 'in', 'new'].includes(prev.value);
    }
    return false;
  }

  function parseParamsInto(paramStart, paramEnd, fnScope, exprRanges) {
    let k = paramStart;
    while (k <= paramEnd) {
      if (tokens[k].type === 'punct' && tokens[k].value === ',') { k++; continue; }
      const pStart = k;
      let d = 0;
      while (k <= paramEnd) {
        const v = tokens[k].type === 'punct' ? tokens[k].value : '';
        if (v === '(' || v === '[' || v === '{') d++;
        else if (v === ')' || v === ']' || v === '}') d--;
        else if (d === 0 && v === ',') break;
        k++;
      }
      collectPatternBindings(pStart, k - 1, fnScope, 'param', pStart, exprRanges);
    }
  }

  function scanRange(start, end, scope) {
    let i = start;
    while (i <= end) {
      const t = tokens[i];
      if (!t) break;

      // Import declarations
      if (t.type === 'id' && t.value === 'import' && tokens[i + 1]?.value !== '(' && tokens[i + 1]?.value !== '.') {
        let k = i + 1;
        while (k <= end) {
          if (tokens[k].type === 'str') { k++; break; }
          if (tokens[k].type === 'id' && tokens[k].value === 'from') { k += 2; break; }
          if (tokens[k].type === 'punct' && tokens[k].value === '{') {
            const close = Math.min(end, matchClose(k, '{', '}'));
            let m = k + 1;
            while (m < close) {
              if (tokens[m].type === 'id') {
                if (tokens[m + 1]?.type === 'id' && tokens[m + 1].value === 'as' && tokens[m + 2]?.type === 'id') {
                  declare(root, tokens[m + 2].value, 'import', m + 2, m + 2);
                  m += 3;
                  continue;
                }
                declare(root, tokens[m].value, 'import', m, m);
              }
              m++;
            }
            k = close + 1;
            continue;
          }
          if (tokens[k].type === 'punct' && tokens[k].value === '*' && tokens[k + 1]?.value === 'as' && tokens[k + 2]?.type === 'id') {
            declare(root, tokens[k + 2].value, 'import', k + 2, k + 2);
            k += 3;
            continue;
          }
          if (tokens[k].type === 'id' && tokens[k].value !== 'type') {
            declare(root, tokens[k].value, 'import', k, k);
          }
          k++;
        }
        i = k;
        continue;
      }

      // Export { a as b } / export * from '...'
      if (t.type === 'id' && t.value === 'export') {
        if (tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '{') {
          const close = Math.min(end, matchClose(i + 1, '{', '}'));
          const isReExport = tokens[close + 1]?.type === 'id' && tokens[close + 1].value === 'from';
          if (!isReExport) {
            let m = i + 2;
            while (m < close) {
              if (tokens[m].type === 'id') {
                scope.refs.push({ name: tokens[m].value, idx: m, line: tokens[m].line, inTypeof: false });
                if (tokens[m + 1]?.value === 'as') m += 3;
                else m++;
              } else m++;
            }
          }
          i = isReExport ? close + 3 : close + 1;
          continue;
        }
        if (tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '*') {
          let k = i + 2;
          while (k <= end && tokens[k].type !== 'str') k++;
          i = k + 1;
          continue;
        }
        i++;
        continue;
      }

      // Class declarations / expressions
      if (t.type === 'id' && t.value === 'class') {
        let k = i + 1;
        let className = null;
        if (tokens[k]?.type === 'id' && tokens[k].value !== 'extends') {
          className = tokens[k].value;
          const prev = tokens[i - 1];
          const isExpr = prev && prev.type === 'punct' && ['=', '(', '[', ',', ':', '?', '=>'].includes(prev.value)
            || prev?.type === 'id' && ['return', 'default'].includes(prev.value);
          if (!isExpr) declare(scope, className, 'class', i, i);
          k++;
        }
        if (tokens[k]?.type === 'id' && tokens[k].value === 'extends') {
          k++;
          const extStart = k;
          while (k <= end && !(tokens[k].type === 'punct' && tokens[k].value === '{')) k++;
          scanRange(extStart, k - 1, scope);
        }
        if (tokens[k]?.type === 'punct' && tokens[k].value === '{') {
          const close = Math.min(end, matchClose(k, '{', '}'));
          const clsScope = makeScope(scope, 'block', k);
          clsScope.endIdx = close;
          scope.children.push(clsScope);
          if (className) declare(clsScope, className, 'class', i, i);
          // Scan class body: methods & field initializers
          let m = k + 1;
          while (m < close) {
            if (tokens[m].type === 'punct' && tokens[m].value === ';') { m++; continue; }
            if (tokens[m].type === 'id' && ['static', 'async', 'get', 'set'].includes(tokens[m].value) && tokens[m + 1]?.value !== '(' && tokens[m + 1]?.value !== '=') {
              m++;
              continue;
            }
            if (tokens[m].type === 'punct' && tokens[m].value === '*') { m++; continue; }
            // Computed method/field name
            if (tokens[m].type === 'punct' && tokens[m].value === '[') {
              const cb = Math.min(close - 1, matchClose(m, '[', ']'));
              scanRange(m + 1, cb - 1, clsScope);
              m = cb + 1;
            } else if (tokens[m].type === 'id' || tokens[m].type === 'str' || tokens[m].type === 'num') {
              m++;
            } else if (tokens[m].type === 'punct' && tokens[m].value === '#') {
              m += 2;
            } else {
              m++;
              continue;
            }
            if (m < close && tokens[m].type === 'punct' && tokens[m].value === '(') {
              const pClose = Math.min(close - 1, matchClose(m, '(', ')'));
              if (tokens[pClose + 1]?.type === 'punct' && tokens[pClose + 1].value === '{') {
                const bClose = Math.min(close - 1, matchClose(pClose + 1, '{', '}'));
                const fnScope = makeScope(clsScope, 'function', pClose + 1);
                fnScope.endIdx = bClose;
                clsScope.children.push(fnScope);
                const exprRanges = [];
                parseParamsInto(m + 1, pClose - 1, fnScope, exprRanges);
                for (const [es, ee] of exprRanges) scanRange(es, ee, fnScope);
                scanRange(pClose + 2, bClose - 1, fnScope);
                m = bClose + 1;
                continue;
              }
            }
            if (m < close && tokens[m].type === 'punct' && tokens[m].value === '=') {
              m++;
              const initStart = m;
              let d = 0;
              while (m < close) {
                const v = tokens[m].type === 'punct' ? tokens[m].value : '';
                if (v === '(' || v === '[' || v === '{') d++;
                else if (v === ')' || v === ']' || v === '}') d--;
                else if (d === 0 && v === ';') break;
                m++;
              }
              scanRange(initStart, m - 1, clsScope);
              continue;
            }
          }
          i = close + 1;
          continue;
        }
        i = k;
        continue;
      }

      // Function declarations & function expressions
      if (t.type === 'id' && t.value === 'function') {
        let k = i + 1;
        if (tokens[k]?.type === 'punct' && tokens[k].value === '*') k++;
        let fnName = null;
        if (tokens[k]?.type === 'id') {
          fnName = tokens[k].value;
          const prev = tokens[i - 1];
          const prev2 = tokens[i - 2];
          const effectivePrev = (prev?.type === 'id' && prev.value === 'async') ? prev2 : prev;
          const isExpr = effectivePrev && (
            (effectivePrev.type === 'punct' && ['=', '(', '[', ',', ':', '?', '!', '+', '-', '~', '=>', '&&', '||', '??'].includes(effectivePrev.value))
            || (effectivePrev.type === 'id' && ['return', 'throw', 'typeof', 'void', 'new'].includes(effectivePrev.value))
          );
          if (!isExpr) declare(scope, fnName, 'func', i, i);
          k++;
        }
        if (tokens[k]?.type === 'punct' && tokens[k].value === '(') {
          const pClose = Math.min(end, matchClose(k, '(', ')'));
          if (tokens[pClose + 1]?.type === 'punct' && tokens[pClose + 1].value === '{') {
            const bClose = Math.min(end, matchClose(pClose + 1, '{', '}'));
            const fnScope = makeScope(scope, 'function', pClose + 1);
            fnScope.endIdx = bClose;
            scope.children.push(fnScope);
            if (fnName) declare(fnScope, fnName, 'func', i, i);
            declare(fnScope, 'arguments', 'param', k, k);
            const exprRanges = [];
            parseParamsInto(k + 1, pClose - 1, fnScope, exprRanges);
            for (const [es, ee] of exprRanges) scanRange(es, ee, fnScope);
            scanRange(pClose + 2, bClose - 1, fnScope);
            i = bClose + 1;
            continue;
          }
        }
        i = k;
        continue;
      }

      // Arrow functions: (params) => ...
      if (t.type === 'punct' && t.value === '(') {
        const pClose = Math.min(end, matchClose(i, '(', ')'));
        if (tokens[pClose + 1]?.type === 'punct' && tokens[pClose + 1].value === '=>') {
          const fnScope = makeScope(scope, 'function', i);
          scope.children.push(fnScope);
          const exprRanges = [];
          parseParamsInto(i + 1, pClose - 1, fnScope, exprRanges);
          for (const [es, ee] of exprRanges) scanRange(es, ee, fnScope);
          if (tokens[pClose + 2]?.type === 'punct' && tokens[pClose + 2].value === '{') {
            const bClose = Math.min(end, matchClose(pClose + 2, '{', '}'));
            fnScope.endIdx = bClose;
            scanRange(pClose + 3, bClose - 1, fnScope);
            i = bClose + 1;
            continue;
          }
          // Concise arrow body: scan until matching outer delimiter at depth 0
          let k = pClose + 2;
          let d = 0;
          while (k <= end) {
            const v = tokens[k].type === 'punct' ? tokens[k].value : '';
            if (v === '(' || v === '[' || v === '{') d++;
            else if (v === ')' || v === ']' || v === '}') {
              if (d === 0) break;
              d--;
            } else if (d === 0 && (v === ',' || v === ';')) break;
            k++;
          }
          fnScope.endIdx = k - 1;
          scanRange(pClose + 2, k - 1, fnScope);
          i = k;
          continue;
        }
      }

      // Single-arg arrow function: ident => ...
      if (t.type === 'id' && !KEYWORDS.has(t.value) && tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '=>') {
        const fnScope = makeScope(scope, 'function', i);
        scope.children.push(fnScope);
        declare(fnScope, t.value, 'param', i, i);
        if (tokens[i + 2]?.type === 'punct' && tokens[i + 2].value === '{') {
          const bClose = Math.min(end, matchClose(i + 2, '{', '}'));
          fnScope.endIdx = bClose;
          scanRange(i + 3, bClose - 1, fnScope);
          i = bClose + 1;
          continue;
        }
        let k = i + 2;
        let d = 0;
        while (k <= end) {
          const v = tokens[k].type === 'punct' ? tokens[k].value : '';
          if (v === '(' || v === '[' || v === '{') d++;
          else if (v === ')' || v === ']' || v === '}') {
            if (d === 0) break;
            d--;
          } else if (d === 0 && (v === ',' || v === ';')) break;
          k++;
        }
        fnScope.endIdx = k - 1;
        scanRange(i + 2, k - 1, fnScope);
        i = k;
        continue;
      }

      // Variable declarations: const / let / var
      if (t.type === 'id' && (t.value === 'const' || t.value === 'let' || t.value === 'var')) {
        const declKind = t.value;
        let k = i + 1;
        while (k <= end) {
          const patStart = k;
          let d = 0;
          let eqIdx = -1;
          while (k <= end) {
            const v = tokens[k].type === 'punct' ? tokens[k].value : '';
            if (v === '(' || v === '[' || v === '{') d++;
            else if (v === ')' || v === ']' || v === '}') {
              if (d === 0) break;
              d--;
            } else if (d === 0) {
              if (v === '=' && eqIdx === -1) eqIdx = k;
              else if (v === ',' || v === ';') break;
              else if (tokens[k].type === 'id' && (tokens[k].value === 'in' || tokens[k].value === 'of') && eqIdx === -1) break;
            }
            k++;
          }
          const patEnd = eqIdx !== -1 ? eqIdx - 1 : k - 1;
          const exprRanges = [];
          const initEndIdx = k - 1;
          collectPatternBindings(patStart, patEnd, scope, declKind, i, exprRanges);
          for (const [es, ee] of exprRanges) scanRange(es, ee, scope);
          if (eqIdx !== -1) {
            // Scan initializer expression; note TDZ applies to declKind const/let if referenced synchronously inside initializer
            scanRange(eqIdx + 1, k - 1, scope);
          }
          // Update initEndIdx to actual end of this declarator
          for (const [, info] of scope.bindings) {
            if (info.declIdx === i && info.initEndIdx < initEndIdx) info.initEndIdx = initEndIdx;
          }
          if (k <= end && tokens[k].type === 'punct' && tokens[k].value === ',') {
            k++;
            continue;
          }
          if (k <= end && tokens[k].type === 'id' && (tokens[k].value === 'in' || tokens[k].value === 'of')) {
            k++;
            break;
          }
          if (k <= end && tokens[k].type === 'punct' && tokens[k].value === ';') k++;
          break;
        }
        i = k;
        continue;
      }

      // for (...) loop gets its own block scope for const/let loop vars
      if (t.type === 'id' && t.value === 'for') {
        let k = i + 1;
        if (tokens[k]?.type === 'id' && tokens[k].value === 'await') k++;
        if (tokens[k]?.type === 'punct' && tokens[k].value === '(') {
          const pClose = Math.min(end, matchClose(k, '(', ')'));
          const loopScope = makeScope(scope, 'block', k);
          scope.children.push(loopScope);
          scanRange(k + 1, pClose - 1, loopScope);
          if (tokens[pClose + 1]?.type === 'punct' && tokens[pClose + 1].value === '{') {
            const bClose = Math.min(end, matchClose(pClose + 1, '{', '}'));
            loopScope.endIdx = bClose;
            scanRange(pClose + 2, bClose - 1, loopScope);
            i = bClose + 1;
            continue;
          }
          // Single-statement loop body: scan until ';' (respecting nesting)
          let bEnd = pClose + 1;
          let d = 0;
          while (bEnd <= end) {
            const v = tokens[bEnd].type === 'punct' ? tokens[bEnd].value : '';
            if (v === '(' || v === '[' || v === '{') d++;
            else if (v === ')' || v === ']' || v === '}') {
              if (d === 0) break;
              d--;
              if (d === 0 && v === '}') { bEnd++; break; }
            } else if (d === 0 && v === ';') { bEnd++; break; }
            bEnd++;
          }
          loopScope.endIdx = bEnd - 1;
          scanRange(pClose + 1, bEnd - 1, loopScope);
          i = bEnd;
          continue;
        }
      }

      // catch (err) { ... }
      if (t.type === 'id' && t.value === 'catch') {
        let k = i + 1;
        const catchScope = makeScope(scope, 'block', i);
        scope.children.push(catchScope);
        if (tokens[k]?.type === 'punct' && tokens[k].value === '(') {
          const pClose = Math.min(end, matchClose(k, '(', ')'));
          const exprRanges = [];
          collectPatternBindings(k + 1, pClose - 1, catchScope, 'let', k, exprRanges);
          for (const [es, ee] of exprRanges) scanRange(es, ee, catchScope);
          k = pClose + 1;
        }
        if (tokens[k]?.type === 'punct' && tokens[k].value === '{') {
          const bClose = Math.min(end, matchClose(k, '{', '}'));
          catchScope.endIdx = bClose;
          scanRange(k + 1, bClose - 1, catchScope);
          i = bClose + 1;
          continue;
        }
        i = k;
        continue;
      }

      // Braces: either object literal or block statement
      if (t.type === 'punct' && t.value === '{') {
        const close = Math.min(end, matchClose(i, '{', '}'));
        if (isObjectLiteralOpen(i)) {
          // Object literal: handle `key: val`, shorthand `{ key }`, methods `foo(a){...}`, getters/setters, computed `[k]: v`
          let m = i + 1;
          while (m < close) {
            if (tokens[m].type === 'punct' && tokens[m].value === ',') { m++; continue; }
            if (tokens[m].type === 'punct' && tokens[m].value === '...') {
              m++;
              const sStart = m;
              let d = 0;
              while (m < close) {
                const v = tokens[m].type === 'punct' ? tokens[m].value : '';
                if (v === '(' || v === '[' || v === '{') d++;
                else if (v === ')' || v === ']' || v === '}') d--;
                else if (d === 0 && v === ',') break;
                m++;
              }
              scanRange(sStart, m - 1, scope);
              continue;
            }
            // async / get / set method modifiers
            if (tokens[m].type === 'id' && ['async', 'get', 'set'].includes(tokens[m].value) && tokens[m + 1] && !(tokens[m + 1].type === 'punct' && (tokens[m + 1].value === ':' || tokens[m + 1].value === ',' || tokens[m + 1].value === '('))) {
              m++;
            }
            if (tokens[m]?.type === 'punct' && tokens[m].value === '*') m++;
            // Computed key `[expr]`
            if (tokens[m]?.type === 'punct' && tokens[m].value === '[') {
              const cb = Math.min(close - 1, matchClose(m, '[', ']'));
              scanRange(m + 1, cb - 1, scope);
              m = cb + 1;
            } else if (tokens[m]?.type === 'id' || tokens[m]?.type === 'str' || tokens[m]?.type === 'num') {
              // Shorthand property: `{ foo }` or `{ foo, bar }` (not followed by `:` or `(`)
              if (tokens[m].type === 'id' && tokens[m + 1]?.value !== ':' && tokens[m + 1]?.value !== '(') {
                if (!KEYWORDS.has(tokens[m].value)) {
                  scope.refs.push({ name: tokens[m].value, idx: m, line: tokens[m].line, inTypeof: false });
                }
                m++;
                continue;
              }
              m++;
            } else {
              m++;
              continue;
            }
            // Method shorthand: `name(params) { body }`
            if (m < close && tokens[m].type === 'punct' && tokens[m].value === '(') {
              const pClose = Math.min(close - 1, matchClose(m, '(', ')'));
              if (tokens[pClose + 1]?.type === 'punct' && tokens[pClose + 1].value === '{') {
                const bClose = Math.min(close - 1, matchClose(pClose + 1, '{', '}'));
                const fnScope = makeScope(scope, 'function', pClose + 1);
                fnScope.endIdx = bClose;
                scope.children.push(fnScope);
                const exprRanges = [];
                parseParamsInto(m + 1, pClose - 1, fnScope, exprRanges);
                for (const [es, ee] of exprRanges) scanRange(es, ee, fnScope);
                scanRange(pClose + 2, bClose - 1, fnScope);
                m = bClose + 1;
                continue;
              }
            }
            // Normal property: `key: value`
            if (m < close && tokens[m].type === 'punct' && tokens[m].value === ':') {
              m++;
              const vStart = m;
              let d = 0;
              while (m < close) {
                const v = tokens[m].type === 'punct' ? tokens[m].value : '';
                if (v === '(' || v === '[' || v === '{') d++;
                else if (v === ')' || v === ']' || v === '}') d--;
                else if (d === 0 && v === ',') break;
                m++;
              }
              scanRange(vStart, m - 1, scope);
              continue;
            }
          }
          i = close + 1;
          continue;
        }
        // Regular block statement
        const blkScope = makeScope(scope, 'block', i);
        blkScope.endIdx = close;
        scope.children.push(blkScope);
        scanRange(i + 1, close - 1, blkScope);
        i = close + 1;
        continue;
      }

      // Identifier references
      if (t.type === 'id' && !KEYWORDS.has(t.value)) {
        const prev = tokens[i - 1];
        const next = tokens[i + 1];
        const isMemberProp = prev?.type === 'punct' && (prev.value === '.' || prev.value === '?.');
        const isLabelDecl = next?.type === 'punct' && next.value === ':' && (
          !prev || (prev.type === 'punct' && (prev.value === ';' || prev.value === '{' || prev.value === '}'))
        );
        const isLabelRef = prev?.type === 'id' && (prev.value === 'break' || prev.value === 'continue');
        if (!isMemberProp && !isLabelDecl && !isLabelRef) {
          const inTypeof = prev?.type === 'id' && prev.value === 'typeof';
          scope.refs.push({ name: t.value, idx: i, line: t.line, inTypeof });
        }
      }
      i++;
    }
  }

  scanRange(0, n - 1, root);

  const undeclared = [];
  const tdzViolations = [];

  function resolve(scope, name) {
    let cur = scope;
    let crossedFunction = false;
    while (cur) {
      if (cur.bindings.has(name)) {
        return { scope: cur, info: cur.bindings.get(name), crossedFunction };
      }
      if (cur.kind === 'function') crossedFunction = true;
      cur = cur.parent;
    }
    return null;
  }

  function walkScope(scope) {
    for (const ref of scope.refs) {
      const hit = resolve(scope, ref.name);
      if (!hit) {
        if (!ref.inTypeof && !allowedGlobals.has(ref.name)) {
          undeclared.push({ name: ref.name, line: ref.line });
        }
        continue;
      }
      // Same-scope synchronous TDZ check (not inside a deferred nested function)
      if (!hit.crossedFunction && (hit.info.kind === 'const' || hit.info.kind === 'let' || hit.info.kind === 'class')) {
        if (ref.idx < hit.info.declIdx) {
          tdzViolations.push({ name: ref.name, line: ref.line, declLine: tokens[hit.info.declIdx]?.line });
        }
      }
    }
    for (const child of scope.children) walkScope(child);
  }

  walkScope(root);
  return { undeclared, tdzViolations };
}

const STANDARD_GLOBALS = new Set([
  // ECMAScript builtins
  'globalThis', 'undefined', 'NaN', 'Infinity', 'eval', 'isFinite', 'isNaN', 'parseFloat', 'parseInt',
  'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent', 'Object', 'Function', 'Boolean',
  'Symbol', 'Error', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError',
  'AggregateError', 'Number', 'BigInt', 'Math', 'Date', 'String', 'RegExp', 'Array', 'Int8Array',
  'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array',
  'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'Map', 'Set', 'WeakMap', 'WeakSet',
  'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Atomics', 'JSON', 'Promise', 'Reflect', 'Proxy',
  'Intl', 'FinalizationRegistry', 'WeakRef', 'structuredClone', 'atob', 'btoa',
  // Browser / DOM / Electron / Node runtime globals
  'window', 'self', 'document', 'location', 'history', 'navigator', 'screen', 'console', 'performance',
  'crypto', 'fetch', 'Headers', 'Request', 'Response', 'URL', 'URLSearchParams', 'Blob', 'File',
  'FileReader', 'FormData', 'AbortController', 'AbortSignal', 'Event', 'CustomEvent', 'MouseEvent',
  'KeyboardEvent', 'PointerEvent', 'ClipboardEvent', 'DataTransfer', 'EventTarget', 'Node', 'Element',
  'HTMLElement', 'SVGElement', 'DocumentFragment', 'Text', 'Comment', 'NodeFilter', 'TreeWalker',
  'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'DOMParser', 'XMLSerializer',
  'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'getComputedStyle', 'matchMedia',
  'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
  'queueMicrotask', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'TextEncoder',
  'TextDecoder', 'ReadableStream', 'WritableStream', 'TransformStream', 'WebSocket', 'Worker',
  'Image', 'Audio', 'Option', 'CSS', 'CSSStyleSheet', 'Selection', 'Range', 'ClipboardItem',
  'VisualViewport', 'createImageBitmap', 'DOMRect', 'DOMMatrix', 'OffscreenCanvas', 'Path2D',
  'chrome', 'React', 'ReactDOM', 'createFileRoute', 'process', 'Buffer', 'require', 'module', 'exports',
  '__dirname', '__filename', 'alert', 'confirm', 'prompt', 'getSelection'
]);

function extractSiblingBundleExports() {
  const siblings = [
    'native-ssh-paste.mjs',
    'native-sidebar-drop.mjs',
    'native-client.js'
  ];
  const names = new Set();
  for (const file of siblings) {
    const src = readFileSync(join(LIB_DIR, file), 'utf8');
    for (const m of src.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) {
      names.add(m[1]);
    }
  }
  return names;
}

const NATIVE_BUNDLE_ALIASES = new Set([
  'B', 'HC', 'IC', 'JC', 'KC', 'GC', 'Uy', 'XP', 'UP', 'TP', 'VP', 'dq', 'k0', 'Sy', 'kT', 'lT', 'mT',
  'nT', 'um', 'HU', 'I', 'tc', 'Wb', 'IJ', 'LN', 'VD', 'Wz', 'YF', 'MUa', 'Gy', 'Shd', 'createProjectMsg',
  ...extractSiblingBundleExports()
]);

test('static analyzer self-check: catches missing declaration and same-scope TDZ regressions (overviewHostPanel class)', () => {
  const uiSrc = readFileSync(join(LIB_DIR, 'native-ui.js'), 'utf8');
  const declLine = "const overviewHostPanel = document.querySelector('[data-testid=\"overview-panel\"]');";
  assert.ok(uiSrc.includes(declLine), 'native-ui.js must contain overviewHostPanel declaration');

  const brokenMissing = uiSrc.replace(declLine, '// deleted declaration');
  const missingRes = analyzeScopes(brokenMissing, new Set([...STANDARD_GLOBALS, ...NATIVE_BUNDLE_ALIASES]));
  assert.ok(
    missingRes.undeclared.some(item => item.name === 'overviewHostPanel'),
    'analyzer must detect undeclared overviewHostPanel if its declaration is accidentally deleted'
  );

  const syntheticTdz = `(() => {
    function mount() {
      const res = resolveOverviewHost(overviewHostPanel);
      const overviewHostPanel = document.querySelector('[data-testid="overview-panel"]');
      return res;
    }
    function resolveOverviewHost(x) { return x; }
    mount();
  })();`;
  const tdzRes = analyzeScopes(syntheticTdz, STANDARD_GLOBALS);
  assert.ok(
    tdzRes.tdzViolations.some(item => item.name === 'overviewHostPanel'),
    'analyzer must detect same-scope synchronous TDZ reference before const declaration'
  );
});

test('zero undeclared free identifiers and zero same-scope TDZ across core native runtime modules', () => {
  const browserFiles = [
    'native-ui.js',
    'native-panels.js',
    'native-client.js',
    'native-i18n.js',
    'native-bindings.js'
  ];
  const browserAllowed = new Set([...STANDARD_GLOBALS, ...NATIVE_BUNDLE_ALIASES]);
  for (const file of browserFiles) {
    const src = readFileSync(join(LIB_DIR, file), 'utf8');
    const { undeclared, tdzViolations } = analyzeScopes(src, browserAllowed);
    assert.deepEqual(
      undeclared,
      [],
      `Undeclared free identifiers in ${file}: ${JSON.stringify(undeclared.slice(0, 10))}`
    );
    assert.deepEqual(
      tdzViolations,
      [],
      `Same-scope TDZ violations in ${file}: ${JSON.stringify(tdzViolations.slice(0, 10))}`
    );
  }

  const hostSrc = readFileSync(join(LIB_DIR, 'native-host.mjs'), 'utf8');
  const hostRes = analyzeScopes(hostSrc, STANDARD_GLOBALS);
  assert.deepEqual(
    hostRes.undeclared,
    [],
    `Undeclared free identifiers in native-host.mjs: ${JSON.stringify(hostRes.undeclared.slice(0, 10))}`
  );
  assert.deepEqual(
    hostRes.tdzViolations,
    [],
    `Same-scope TDZ violations in native-host.mjs: ${JSON.stringify(hostRes.tdzViolations.slice(0, 10))}`
  );
});

test('docs, manifests, and latest changelog contain zero retired feature dead references or forbidden middle-dot', () => {
  const docFiles = [
    'README.md',
    'SECURITY.md',
    'THIRD_PARTY_NOTICES.md',
    'marketplace.json',
    'plugins/ag-forge/README.md',
    'plugins/ag-forge/plugin.json',
    'plugins/ag-forge/package.json',
    'plugins/ag-forge/sidecars/forge-panel/sidecar.json'
  ];
  const forbiddenPatterns = [
    /theme-presets/i,
    /护眼主题/,
    /eye-care theme/i,
    /branch-session/i,
    /fork-session/i,
    /无损分支会话/,
    /无损会话分支/,
    /13\s*语/,
    /13\s*种界面语言/,
    /13-language/i,
    /3\s*内置\s*Skills/i,
    /AG_FORGE_COMPAT_REV/,
    /extensions-manager/i,
    /external-agent-mcp/i,
    /技能安全体检/,
    /三语原生汉化/
  ];

  for (const rel of docFiles) {
    const content = readFileSync(join(REPO_ROOT, rel), 'utf8');
    for (const rx of forbiddenPatterns) {
      assert.equal(rx.test(content), false, `${rel} still contains retired reference matching ${rx}`);
    }
    assert.equal(content.includes('\u00b7'), false, `${rel} must not contain forbidden middle-dot U+00B7`);
  }

  // Latest CHANGELOG sections + core Chinese docs & maintain.ps1 must contain zero U+00B7
  const changelog = readFileSync(join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
  const latestSections = changelog.split('## [v2.3.7]')[0] || '';
  assert.ok(latestSections.includes('## [v2.5.0]'), 'CHANGELOG.md must include v2.5.0 section at top');
  assert.equal(latestSections.includes('\u00b7'), false, 'CHANGELOG.md latest sections must not contain middle-dot U+00B7');

  for (const rel of [
    'plugins/ag-forge/rules/AGENTS.md',
    'plugins/ag-forge/skills/ag-dev-forge/references/03-review-and-antiexcuse.md',
    'host/maintain.ps1'
  ]) {
    const content = readFileSync(join(REPO_ROOT, rel), 'utf8');
    assert.equal(content.includes('\u00b7'), false, `${rel} must not contain middle-dot U+00B7`);
  }
});
