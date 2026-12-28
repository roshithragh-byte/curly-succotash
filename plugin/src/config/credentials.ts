import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ProviderId } from './policy.ts';

export class CredentialConfigError extends Error {
  readonly code: 'invalid_configuration' | 'invalid_api_key';

  constructor(code: 'invalid_configuration' | 'invalid_api_key', message: string) {
    super(message);
    this.name = 'CredentialConfigError';
    this.code = code;
  }
}

function assertNotSymlink(targetPath: string, label: string): fs.Stats | null {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(targetPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return null;
    }
    throw new CredentialConfigError(
      'invalid_configuration',
      `Unable to inspect ${label}.`
    );
  }
  if (stat.isSymbolicLink()) {
    throw new CredentialConfigError(
      'invalid_configuration',
      `Refusing symbolic link for ${label}.`
    );
  }
  return stat;
}

export function validateApiKeyFormat(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length < 8 || /[\s\r\n\0]/.test(trimmed)) {
    throw new CredentialConfigError(
      'invalid_api_key',
      'API key must be at least 8 non-whitespace characters.'
    );
  }
  return trimmed;
}

interface StoredConfigShape {
  nvidiaApiKey?: string;
  apiKey?: string;
  keys?: Partial<Record<ProviderId, string>>;
}

function readConfigObject(dataDir: string, configPath: string): StoredConfigShape | null {
  const dirStat = assertNotSymlink(dataDir, 'data directory');
  if (dirStat && !dirStat.isDirectory()) {
    throw new CredentialConfigError(
      'invalid_configuration',
      'Data directory path is not a directory.'
    );
  }

  const fileStat = assertNotSymlink(configPath, 'config.json');
  if (!fileStat) {
    return null;
  }
  if (!fileStat.isFile()) {
    throw new CredentialConfigError(
      'invalid_configuration',
      'config.json must be a regular file.'
    );
  }
  if ((fileStat.mode & 0o077) !== 0) {
    throw new CredentialConfigError(
      'invalid_configuration',
      'config.json has insecure permissions; expected 0600.'
    );
  }

  const MAX_CONFIG_BYTES = 64 * 1024;
  const openFlags =
    fs.constants.O_RDONLY |
    (fs.constants.O_NOFOLLOW ?? 0) |
    (fs.constants.O_NONBLOCK ?? 0);
  let fd: number | null = null;
  let raw = '';
  try {
    fd = fs.openSync(configPath, openFlags);
    const fdStat = fs.fstatSync(fd);
    if (!fdStat.isFile()) {
      throw new CredentialConfigError(
        'invalid_configuration',
        'config.json must be a regular file.'
      );
    }
    if (fdStat.dev !== fileStat.dev || fdStat.ino !== fileStat.ino) {
      throw new CredentialConfigError(
        'invalid_configuration',
        'config.json changed while opening.'
      );
    }
    if ((fdStat.mode & 0o077) !== 0) {
      throw new CredentialConfigError(
        'invalid_configuration',
        'config.json has insecure permissions; expected 0600.'
      );
    }
    const targetLen = MAX_CONFIG_BYTES + 1;
    const buf = Buffer.alloc(targetLen);
    let total = 0;
    while (total < targetLen) {
      const n = fs.readSync(fd, buf, total, targetLen - total, total);
      if (n <= 0) break;
      total += n;
    }
    if (total > MAX_CONFIG_BYTES) {
      throw new CredentialConfigError(
        'invalid_configuration',
        'config.json exceeds maximum allowed size.'
      );
    }
    raw = buf.subarray(0, total).toString('utf8');
  } catch (err) {
    if (err instanceof CredentialConfigError) throw err;
    throw new CredentialConfigError(
      'invalid_configuration',
      'Failed to read config.json safely.'
    );
  } finally {
    if (fd !== null) {
      fs.closeSync(fd);
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CredentialConfigError(
      'invalid_configuration',
      'config.json contains malformed JSON.'
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CredentialConfigError(
      'invalid_configuration',
      'config.json must contain a JSON object.'
    );
  }

  return parsed as StoredConfigShape;
}

export function readStoredProviderApiKey(
  dataDir: string,
  configPath: string,
  provider: ProviderId = 'nvidia'
): string {
  const obj = readConfigObject(dataDir, configPath);
  if (!obj) return '';

  const fromMap = obj.keys && typeof obj.keys[provider] === 'string' ? obj.keys[provider] : '';
  if (fromMap) return fromMap.trim();

  if (provider === 'nvidia') {
    const legacy =
      typeof obj.nvidiaApiKey === 'string'
        ? obj.nvidiaApiKey
        : typeof obj.apiKey === 'string'
          ? obj.apiKey
          : '';
    return legacy.trim();
  }

  return '';
}

export function readStoredNvidiaApiKey(dataDir: string, configPath: string): string {
  return readStoredProviderApiKey(dataDir, configPath, 'nvidia');
}

export interface AtomicWriteOptions {
  injectRenameFailureForTest?: boolean;
}

export function writeStoredProviderApiKey(
  dataDir: string,
  configPath: string,
  rawKey: string,
  provider: ProviderId = 'nvidia',
  options: AtomicWriteOptions = {}
): void {
  const apiKey = validateApiKeyFormat(rawKey);

  const dirStat = assertNotSymlink(dataDir, 'data directory');
  if (!dirStat) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    assertNotSymlink(dataDir, 'data directory');
  } else if (!dirStat.isDirectory()) {
    throw new CredentialConfigError(
      'invalid_configuration',
      'Data directory path is not a directory.'
    );
  }

  // Fail closed on symlinked, non-regular, insecure (non-0600), or malformed existing config.json
  const existingObj: StoredConfigShape = readConfigObject(dataDir, configPath) ?? {};

  const nextKeys: Partial<Record<ProviderId, string>> = {
    ...(existingObj.keys ?? {}),
    [provider]: apiKey,
  };
  const nextPayload: StoredConfigShape = {
    ...existingObj,
    ...(provider === 'nvidia' ? { nvidiaApiKey: apiKey } : {}),
    keys: nextKeys,
  };

  const tmpName = `config.json.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dataDir, tmpName);
  const writeFlags =
    fs.constants.O_CREAT |
    fs.constants.O_EXCL |
    fs.constants.O_WRONLY |
    (fs.constants.O_NOFOLLOW ?? 0);

  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, writeFlags, 0o600);
    const payload = JSON.stringify(nextPayload, null, 2);
    fs.writeSync(fd, payload, 0, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;

    fs.chmodSync(tmpPath, 0o600);
    if (options.injectRenameFailureForTest) {
      throw new Error('Injected atomic rename failure');
    }
    fs.renameSync(tmpPath, configPath);
    fs.chmodSync(configPath, 0o600);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close cleanup errors
      }
    }
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Ignore temp cleanup errors
    }
    if (err instanceof CredentialConfigError) throw err;
    throw new CredentialConfigError(
      'invalid_configuration',
      'Failed to persist config.json safely.'
    );
  }
}

export function writeStoredNvidiaApiKey(
  dataDir: string,
  configPath: string,
  rawKey: string,
  options: AtomicWriteOptions = {}
): void {
  writeStoredProviderApiKey(dataDir, configPath, rawKey, 'nvidia', options);
}
