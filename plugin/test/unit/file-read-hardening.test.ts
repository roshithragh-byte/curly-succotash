import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CredentialConfigError,
  readStoredProviderApiKey,
} from '../../src/config/credentials.ts';
import {
  MAX_EXCERPT_FILE_BYTES,
  PathSafetyError,
  readSafeFileExcerpt,
} from '../../src/context/path-safety.ts';

function withTempWorkspace(fn: (rootDir: string, outsideDir: string) => void | Promise<void>) {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-p202-'));
  const rootDir = path.join(baseDir, 'repo');
  const outsideDir = path.join(baseDir, 'outside');
  fs.mkdirSync(rootDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });
  try {
    return Promise.resolve(fn(rootDir, outsideDir)).finally(() => {
      fs.rmSync(baseDir, { recursive: true, force: true });
    });
  } catch (err) {
    fs.rmSync(baseDir, { recursive: true, force: true });
    throw err;
  }
}

test('P2-02: FIFO paths are rejected promptly without hanging (excerpt & credentials)', async () => {
  await withTempWorkspace((rootDir) => {
    const fifoPath = path.join(rootDir, 'named.pipe');
    execFileSync('mkfifo', [fifoPath]);

    // Run in a short-timeout child process so a blocking open() fails deterministically instead of hanging
    const scriptUrl = new URL('../../src/context/path-safety.ts', import.meta.url).href;
    const res = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { readSafeFileExcerpt, PathSafetyError } from ${JSON.stringify(scriptUrl)};
         try {
           readSafeFileExcerpt(${JSON.stringify(rootDir)}, 'named.pipe');
           process.exit(2);
         } catch (err) {
           if (err instanceof PathSafetyError && err.code === 'unsafe_file') process.exit(0);
           console.error(err);
           process.exit(3);
         }`,
      ],
      { timeout: 1500, encoding: 'utf8' }
    );

    assert.equal(
      res.signal,
      null,
      `FIFO open/read hung and was killed by signal ${res.signal}`
    );
    assert.equal(res.status, 0, `Expected clean unsafe_file rejection, got status=${res.status} stderr=${res.stderr}`);

    // Also verify credentials.ts rejects a FIFO config.json without hanging
    const credDir = path.join(rootDir, 'cred-data');
    fs.mkdirSync(credDir, { mode: 0o700 });
    const credFifo = path.join(credDir, 'config.json');
    execFileSync('mkfifo', [credFifo]);
    fs.chmodSync(credFifo, 0o600);
    assert.throws(
      () => readStoredProviderApiKey(credDir, credFifo, 'nvidia'),
      (e: unknown) => e instanceof CredentialConfigError && e.code === 'invalid_configuration'
    );
  });
});

test('P2-02: regular files, oversized files, directories, symlinks, missing files, and redaction', async () => {
  await withTempWorkspace((rootDir, outsideDir) => {
    fs.mkdirSync(path.join(rootDir, 'subdir'));
    fs.writeFileSync(path.join(rootDir, 'ok.ts'), 'export const k = "nvapi-FakeFixture12345";\n', 'utf8');
    fs.writeFileSync(path.join(rootDir, 'big.txt'), 'A'.repeat(MAX_EXCERPT_FILE_BYTES + 2048), 'utf8');
    fs.writeFileSync(path.join(outsideDir, 'ext.txt'), 'OUTSIDE', 'utf8');
    fs.symlinkSync(path.join(outsideDir, 'ext.txt'), path.join(rootDir, 'escape-link.txt'));
    fs.symlinkSync(path.join(rootDir, 'ok.ts'), path.join(rootDir, 'internal-link.ts'));

    // Regular file + redaction intact
    const ok = readSafeFileExcerpt(rootDir, 'ok.ts');
    assert.equal(ok.type, 'file_excerpt');
    assert.equal(ok.content.includes('FakeFixture12345'), false);
    assert.ok(ok.content.includes('[REDACTED_NVIDIA_KEY]'));

    // Oversized file bounded and marked truncated
    const big = readSafeFileExcerpt(rootDir, 'big.txt');
    assert.equal(big.truncated, true);
    assert.ok(Buffer.byteLength(big.content, 'utf8') <= MAX_EXCERPT_FILE_BYTES);

    // Directory rejected
    assert.throws(
      () => readSafeFileExcerpt(rootDir, 'subdir'),
      (e: unknown) => e instanceof PathSafetyError && e.code === 'unsafe_file'
    );

    // Escaping symlink rejected
    assert.throws(
      () => readSafeFileExcerpt(rootDir, 'escape-link.txt'),
      (e: unknown) => e instanceof PathSafetyError && e.code === 'path_traversal'
    );

    // Internal symlink follows existing policy (resolves safely inside root)
    const internal = readSafeFileExcerpt(rootDir, 'internal-link.ts');
    assert.equal(internal.sourcePath, 'ok.ts');

    // Missing file rejected cleanly
    assert.throws(
      () => readSafeFileExcerpt(rootDir, 'does-not-exist.ts'),
      (e: unknown) => e instanceof PathSafetyError && e.code === 'unsafe_file'
    );
  });
});

test('P2-02: fstatSync rejects replaced object (dev/ino mismatch) and non-regular opened fd', async () => {
  await withTempWorkspace((rootDir) => {
    fs.writeFileSync(path.join(rootDir, 'swap.txt'), 'original\n', 'utf8');
    const origFstat = fs.fstatSync;
    let fstatCalled = false;
    try {
      // Simulate path replacement between resolveSafeWorkspaceFile and openSync
      (fs as { fstatSync: typeof fs.fstatSync }).fstatSync = ((fd: number, opts?: unknown) => {
        fstatCalled = true;
        const st = origFstat(fd, opts as never);
        return Object.assign(Object.create(Object.getPrototypeOf(st)), st, {
          ino: Number(st.ino) + 99999,
        });
      }) as typeof fs.fstatSync;

      assert.throws(
        () => readSafeFileExcerpt(rootDir, 'swap.txt'),
        (e: unknown) => e instanceof PathSafetyError && e.code === 'unsafe_file'
      );
      assert.equal(fstatCalled, true, 'readSafeFileExcerpt must validate opened fd via fstatSync');
    } finally {
      (fs as { fstatSync: typeof fs.fstatSync }).fstatSync = origFstat;
    }

    // Simulate non-regular fd returned on open
    try {
      (fs as { fstatSync: typeof fs.fstatSync }).fstatSync = ((fd: number, opts?: unknown) => {
        const st = origFstat(fd, opts as never);
        return Object.assign(Object.create(Object.getPrototypeOf(st)), st, {
          isFile: () => false,
        });
      }) as typeof fs.fstatSync;

      assert.throws(
        () => readSafeFileExcerpt(rootDir, 'swap.txt'),
        (e: unknown) => e instanceof PathSafetyError && e.code === 'unsafe_file'
      );
    } finally {
      (fs as { fstatSync: typeof fs.fstatSync }).fstatSync = origFstat;
    }
  });
});

test('P2-02: bounded loop handles file growth, file shrinkage, partial reads, and closes fd on read error', async () => {
  await withTempWorkspace((rootDir) => {
    const filePath = path.join(rootDir, 'grow.txt');
    const payload = 'G'.repeat(MAX_EXCERPT_FILE_BYTES + 1024);
    fs.writeFileSync(filePath, payload, 'utf8');

    const origStat = fs.statSync;
    const origRead = fs.readSync;
    const origClose = fs.closeSync;

    // 1. File grows after initial stat (stale size: 4 bytes vs actual > 16 KB)
    try {
      (fs as { statSync: typeof fs.statSync }).statSync = ((p: fs.PathLike, opts?: unknown) => {
        const st = origStat(p, opts as never);
        if (String(p).endsWith('grow.txt')) {
          return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: 4 });
        }
        return st;
      }) as typeof fs.statSync;

      const grown = readSafeFileExcerpt(rootDir, 'grow.txt');
      assert.equal(grown.truncated, true);
      assert.ok(Buffer.byteLength(grown.content, 'utf8') <= MAX_EXCERPT_FILE_BYTES);
      assert.ok(Buffer.byteLength(grown.content, 'utf8') > 4, 'Must read past stale small stat.size');
    } finally {
      (fs as { statSync: typeof fs.statSync }).statSync = origStat;
    }

    // 2. File shrinks during reading (actual 5 bytes, stale stat says 100)
    const shrinkPath = path.join(rootDir, 'shrink.txt');
    fs.writeFileSync(shrinkPath, 'hello', 'utf8');
    try {
      (fs as { statSync: typeof fs.statSync }).statSync = ((p: fs.PathLike, opts?: unknown) => {
        const st = origStat(p, opts as never);
        if (String(p).endsWith('shrink.txt')) {
          return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: 100 });
        }
        return st;
      }) as typeof fs.statSync;

      const shrunk = readSafeFileExcerpt(rootDir, 'shrink.txt');
      assert.equal(shrunk.content, 'hello');
      assert.equal(shrunk.truncated, false);
    } finally {
      (fs as { statSync: typeof fs.statSync }).statSync = origStat;
    }

    // 3. Partial reads accumulate cleanly and read error closes fd without returning partial excerpt
    let calls = 0;
    let closedFd = false;
    try {
      (fs as { readSync: typeof fs.readSync }).readSync = ((
        fd: number,
        buf: NodeJS.ArrayBufferView,
        offset: number,
        length: number,
        position: number | null
      ) => {
        calls++;
        if (calls === 1) {
          return origRead(fd, buf, offset, Math.min(2, length), position);
        }
        throw Object.assign(new Error('Simulated I/O error'), { code: 'EIO' });
      }) as typeof fs.readSync;
      (fs as { closeSync: typeof fs.closeSync }).closeSync = ((fd: number) => {
        closedFd = true;
        return origClose(fd);
      }) as typeof fs.closeSync;

      assert.throws(
        () => readSafeFileExcerpt(rootDir, 'shrink.txt'),
        (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'EIO'
      );
      assert.equal(closedFd, true, 'fd must be closed on read error');
    } finally {
      (fs as { readSync: typeof fs.readSync }).readSync = origRead;
      (fs as { closeSync: typeof fs.closeSync }).closeSync = origClose;
    }
  });
});

test('P2-02 boundary: exactly 16 KiB is complete; 16 KiB + 1 byte is truncated; multi-chunk partial reads bounded', async () => {
  await withTempWorkspace((rootDir) => {
    // 1. Exactly 16 KiB (single line, no newline -> avoids line-count truncation)
    const exactFile = path.join(rootDir, 'exact.txt');
    fs.writeFileSync(exactFile, 'X'.repeat(MAX_EXCERPT_FILE_BYTES), 'utf8');
    const exact = readSafeFileExcerpt(rootDir, 'exact.txt');
    assert.equal(Buffer.byteLength(exact.content, 'utf8'), MAX_EXCERPT_FILE_BYTES);
    assert.equal(exact.truncated, false);

    // 2. 16 KiB + 1 byte
    const plusOneFile = path.join(rootDir, 'plus-one.txt');
    fs.writeFileSync(plusOneFile, 'Y'.repeat(MAX_EXCERPT_FILE_BYTES + 1), 'utf8');
    const plusOne = readSafeFileExcerpt(rootDir, 'plus-one.txt');
    assert.equal(Buffer.byteLength(plusOne.content, 'utf8'), MAX_EXCERPT_FILE_BYTES);
    assert.equal(plusOne.truncated, true);

    // 3. Multi-chunk partial reads reaching exactly maxBytes (not truncated) vs maxBytes + 1 (truncated)
    const origRead = fs.readSync;
    const origClose = fs.closeSync;
    const smallFile = path.join(rootDir, 'chunked.txt');
    fs.writeFileSync(smallFile, 'abcdefgh', 'utf8');
    let closedCount = 0;
    try {
      (fs as { readSync: typeof fs.readSync }).readSync = ((
        fd: number,
        buf: NodeJS.ArrayBufferView,
        offset: number,
        length: number,
        position: number | null
      ) => origRead(fd, buf, offset, Math.min(3, length), position)) as typeof fs.readSync;
      (fs as { closeSync: typeof fs.closeSync }).closeSync = ((fd: number) => {
        closedCount++;
        return origClose(fd);
      }) as typeof fs.closeSync;

      const atLimit = readSafeFileExcerpt(rootDir, 'chunked.txt', { maxBytes: 8 });
      assert.equal(atLimit.content, 'abcdefgh');
      assert.equal(atLimit.truncated, false);

      const overLimit = readSafeFileExcerpt(rootDir, 'chunked.txt', { maxBytes: 7 });
      assert.equal(overLimit.content, 'abcdefg');
      assert.equal(overLimit.truncated, true);
      assert.equal(closedCount, 2);
    } finally {
      (fs as { readSync: typeof fs.readSync }).readSync = origRead;
      (fs as { closeSync: typeof fs.closeSync }).closeSync = origClose;
    }

    // 4. Mid-read growth beyond limit with stale fstat.size
    const origFstat = fs.fstatSync;
    try {
      (fs as { fstatSync: typeof fs.fstatSync }).fstatSync = ((fd: number, opts?: unknown) => {
        const st = origFstat(fd, opts as never);
        return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: 100 });
      }) as typeof fs.fstatSync;

      const grown = readSafeFileExcerpt(rootDir, 'plus-one.txt');
      assert.equal(Buffer.byteLength(grown.content, 'utf8'), MAX_EXCERPT_FILE_BYTES);
      assert.equal(grown.truncated, true);

      // 5. Mid-read shrinkage (stale fstat says 100, real file is 8 bytes)
      const shrunk = readSafeFileExcerpt(rootDir, 'chunked.txt');
      assert.equal(shrunk.content, 'abcdefgh');
      assert.equal(shrunk.truncated, false);
    } finally {
      (fs as { fstatSync: typeof fs.fstatSync }).fstatSync = origFstat;
    }
  });
});
