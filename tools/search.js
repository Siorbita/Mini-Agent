import fs from 'node:fs/promises';
import path from 'node:path';
import { safePath, shouldIgnore, PROJECT_ROOT } from './security.js';

const MAX_RESULTS = 500;
const bounded = (value, fallback = MAX_RESULTS) => Math.max(1, Math.min(Number(value) || fallback, MAX_RESULTS));

async function walkFiles(dir, visit) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (shouldIgnore(entry.name)) continue;
    const resolved = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (await walkFiles(resolved, visit)) return true;
    } else if (await visit(resolved)) return true;
  }
  return false;
}

// When the pattern starts with a literal directory path, skip unrelated trees.
function literalSearchRoot(pattern, searchRoot) {
  const normalized = String(pattern || '').replaceAll('\\', '/');
  if (path.resolve(searchRoot) !== PROJECT_ROOT || !normalized.includes('/') || normalized.startsWith('/')) return searchRoot;
  const wildcard = normalized.search(/[?*]/);
  const literalPrefix = wildcard < 0 ? normalized : normalized.slice(0, wildcard);
  const directoryPrefix = literalPrefix.slice(0, literalPrefix.lastIndexOf('/'));
  if (!directoryPrefix) return searchRoot;
  return safePath(path.join(path.relative(PROJECT_ROOT, searchRoot), directoryPrefix));
}

function wildcardRegex(pattern) {
  const normalized = String(pattern || '').replaceAll('\\', '/');
  let source = '^';
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i];
    if (char === '*') {
      if (normalized[i + 1] === '*') { source += '.*'; i += 1; }
      else source += '[^/]*';
    } else if (char === '?') source += '[^/]';
    else source += /[|\\^$+?.(){}\[\]]/.test(char) ? `\\${char}` : char;
  }
  return new RegExp(`${source}$`, 'i');
}

function literalRegex(value) {
  return new RegExp(String(value).replaceAll('\\', '\\\\').replaceAll('[', '\\[').replaceAll(']', '\\]'), 'i');
}

export const searchTools = {
  glob: async ({ pattern, search_dir = '.', max_results = MAX_RESULTS }) => {
    try {
      const regex = wildcardRegex(pattern);
      const limit = bounded(max_results);
      const root = safePath(search_dir);
      const walkRoot = literalSearchRoot(pattern, root);
      const normalizedPattern = String(pattern || '').replaceAll('\\', '/');
      const basenamePattern = normalizedPattern.startsWith('**/') ? wildcardRegex(normalizedPattern.slice(3)) : null;
      const matches = [];

      await walkFiles(walkRoot, async (filePath) => {
        const relative = path.relative(PROJECT_ROOT, filePath).replaceAll(path.sep, '/');
        if (regex.test(relative) || regex.test(path.basename(relative)) || basenamePattern?.test(path.basename(relative))) {
          matches.push(relative);
          return matches.length > limit;
        }
        return false;
      });

      const truncated = matches.length > limit;
      if (truncated) matches.pop();
      return JSON.stringify({ matches, count: matches.length, truncated });
    } catch (error) {
      return JSON.stringify({ error: error.message });
    }
  },

  grep: async ({ query, search_dir = '.', file_pattern, max_results = MAX_RESULTS, context = 0 }) => {
    try {
      let searchRegex;
      try { searchRegex = new RegExp(String(query), 'i'); }
      catch { searchRegex = literalRegex(query); }
      const fileRegex = file_pattern ? wildcardRegex(file_pattern) : null;
      const limit = bounded(max_results);
      const contextLines = Math.max(0, Math.min(Number(context) || 0, 20));
      const results = [];

      await walkFiles(safePath(search_dir), async (filePath) => {
        const relative = path.relative(PROJECT_ROOT, filePath).replaceAll(path.sep, '/');
        if (fileRegex && !fileRegex.test(relative) && !fileRegex.test(path.basename(relative))) return false;
        let lines;
        try { lines = (await fs.readFile(filePath, 'utf8')).split(/\r?\n/); }
        catch { return false; }
        for (const [index, line] of lines.entries()) {
          if (!searchRegex.test(line)) continue;
          const from = Math.max(0, index - contextLines);
          const to = Math.min(lines.length, index + contextLines + 1);
          results.push({
            file: relative,
            line: index + 1,
            content: line.trim(),
            context: lines.slice(from, to).map((value, offset) => ({ line: from + offset + 1, content: value })),
          });
          if (results.length >= limit) return true;
        }
        return false;
      });

      return JSON.stringify({ matches: results, total_matches: results.length, truncated: results.length === limit });
    } catch (error) {
      return JSON.stringify({ error: `Búsqueda fallida: ${error.message}` });
    }
  },
};
