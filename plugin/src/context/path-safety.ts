import fs from 'node:fs';
import path from 'node:path';
import { redactSecretsWithReport, stripControlChars } from '../config/redaction.ts';
import type { ContextItem } from './types.ts';

export class PathSafetyError extends Error {
  readonly code:
    | 'invalid_path'
    | 'path_traversal'
    | 'excluded_credential_file'
    | 'unsafe_file';

  constructor(
    code:
      | 'invalid_path'
      | 'path_traversal'
      | 'excluded_credential_file'
      | 'unsafe_file',
    message: string
  ) {
    super(message);
    this.name = 'PathSafetyError';
    this.code = code;
  }
}

const EXCLUDED_BASENAMES = new Set([
  '.env',
  '.npmrc',
  '.netrc',
  '.pypirc',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  'credentials.json',
  'secrets.json',
  'service-account.json',
]);

const EXCLUDED_EXTENSIONS = new Set(['.pem', '.key', '.p12', '.pfx', '.kdbx', '.jks']);

export function isExcludedCredentialPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/').toLowerCase();
  const base = path.posix.basename(normalized);
  if (EXCLUDED_BASENAMES.has(base)) return true;
  if (base.startsWith('.env.')) return true;
  if (base.startsWith('id_rsa.') || base.startsWith('id_ed25519.')) return true;
  const ext = path.posix.extname(base);
  if (EXCLUDED_EXTENSIONS.has(ext)) return true;
  if (normalized === '.git/config' || normalized.endsWith('/.git/config')) return true;
  if (normalized.includes('/.ssh/') || normalized.startsWith('.ssh/')) return true;
  return false;
}

function resolveSafeWorkspaceFileInternal(
  workspaceRoot: string,
  requestedPath: string
): { absPath: string; relPath: string; stat: fs.Stats } {
  const trimmed = requestedPath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    throw new PathSafetyError('invalid_path', 'File path must be a non-empty relative path.');
  }
  if (path.isAbsolute(trimmed)) {
    throw new PathSafetyError('path_traversal', 'Absolute file paths are not allowed.');
  }

  let realRoot: string;
  try {
    realRoot = fs.realpathSync(workspaceRoot);
  } catch {
    throw new PathSafetyError('unsafe_file', 'Workspace root is not accessible.');
  }

  const candidate = path.resolve(realRoot, trimmed);
  const relCandidate = path.relative(realRoot, candidate);
  if (!relCandidate || relCandidate.startsWith('..') || path.isAbsolute(relCandidate)) {
    throw new PathSafetyError('path_traversal', 'Path escapes the workspace root.');
  }

  if (isExcludedCredentialPath(relCandidate)) {
    throw new PathSafetyError(
      'excluded_credential_file',
      `Access to credential/key file "${relCandidate}" is denied.`
    );
  }

  let realTarget: string;
  try {
    realTarget = fs.realpathSync(candidate);
  } catch {
    throw new PathSafetyError('unsafe_file', `File "${relCandidate}" does not exist or is unreadable.`);
  }

  const realRel = path.relative(realRoot, realTarget);
  if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
    throw new PathSafetyError('path_traversal', 'Symlink target escapes the workspace root.');
  }

  if (isExcludedCredentialPath(realRel)) {
    throw new PathSafetyError(
      'excluded_credential_file',
      `Access to credential/key file "${realRel}" is denied.`
    );
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(realTarget);
  } catch {
    throw new PathSafetyError('unsafe_file', `File "${realRel}" does not exist or is unreadable.`);
  }
  if (!stat.isFile()) {
    throw new PathSafetyError('unsafe_file', `Target "${realRel}" is not a regular file.`);
  }

  return { absPath: realTarget, relPath: realRel.replace(/\\/g, '/'), stat };
}

export function resolveSafeWorkspaceFile(
  workspaceRoot: string,
  requestedPath: string
): { absPath: string; relPath: string } {
  const { absPath, relPath } = resolveSafeWorkspaceFileInternal(workspaceRoot, requestedPath);
  return { absPath, relPath };
}

export const MAX_EXCERPT_FILE_BYTES = 16 * 1024;
export const MAX_EXCERPT_LINES = 200;

export function readSafeFileExcerpt(
  workspaceRoot: string,
  requestedPath: string,
  options: { startLine?: number; endLine?: number; maxBytes?: number } = {}
): ContextItem {
  const { absPath, relPath, stat: preStat } = resolveSafeWorkspaceFileInternal(
    workspaceRoot,
    requestedPath
  );
  const requestedMax = options.maxBytes ?? MAX_EXCERPT_FILE_BYTES;
  const maxBytes = Number.isFinite(requestedMax)
    ? Math.max(1, Math.min(Math.floor(requestedMax), MAX_EXCERPT_FILE_BYTES))
    : MAX_EXCERPT_FILE_BYTES;

  const targetLen = maxBytes + 1;
  const buf = Buffer.alloc(targetLen);
  const openFlags =
    fs.constants.O_RDONLY |
    (fs.constants.O_NOFOLLOW ?? 0) |
    (fs.constants.O_NONBLOCK ?? 0);

  let fd: number;
  try {
    fd = fs.openSync(absPath, openFlags);
  } catch {
    throw new PathSafetyError('unsafe_file', `Unable to open file "${relPath}" safely.`);
  }

  let bytesRead = 0;
  try {
    const fdStat = fs.fstatSync(fd);
    if (!fdStat.isFile()) {
      throw new PathSafetyError('unsafe_file', `Target "${relPath}" is not a regular file.`);
    }
    if (fdStat.dev !== preStat.dev || fdStat.ino !== preStat.ino) {
      throw new PathSafetyError('unsafe_file', `Target "${relPath}" changed while opening.`);
    }

    // Bounded loop read: handles growth, shrinkage, zero-byte files, and partial reads
    while (bytesRead < targetLen) {
      const n = fs.readSync(fd, buf, bytesRead, targetLen - bytesRead, bytesRead);
      if (n <= 0) break;
      bytesRead += n;
    }
  } finally {
    fs.closeSync(fd);
  }

  const slice = buf.subarray(0, bytesRead);
  if (slice.includes(0)) {
    throw new PathSafetyError('unsafe_file', `Binary file "${relPath}" cannot be attached as text.`);
  }

  let fileTruncated = bytesRead > maxBytes;
  const rawText = slice.subarray(0, Math.min(bytesRead, maxBytes)).toString('utf8');
  const lines = rawText.split(/\r?\n/);

  const startLine = Math.max(1, options.startLine ?? 1);
  const requestedEnd = options.endLine ?? startLine + MAX_EXCERPT_LINES - 1;
  const clampedEnd = Math.min(lines.length, startLine + MAX_EXCERPT_LINES - 1, Math.max(startLine, requestedEnd));
  if (clampedEnd < lines.length || (options.endLine !== undefined && options.endLine > clampedEnd)) {
    fileTruncated = true;
  }

  const excerptRaw = lines.slice(startLine - 1, clampedEnd).join('\n');
  const cleaned = stripControlChars(excerptRaw);
  const { text, redactedCount } = redactSecretsWithReport(cleaned);

  return {
    id: `file:${relPath}:${startLine}-${clampedEnd}`,
    type: 'file_excerpt',
    label: `File: ${relPath} (L${startLine}-L${clampedEnd})`,
    sourcePath: relPath,
    content: text,
    selected: true,
    truncated: fileTruncated,
    redactedCount,
  };
}
