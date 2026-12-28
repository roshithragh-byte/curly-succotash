import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  DEFAULT_HOOK_MAX_AGE_MS,
  normalizeProvenance,
  resolveWorkspaceRootProvenance,
} from '../../src/context/provenance.ts';
import { collectWorkspaceSnapshot } from '../../src/context/snapshot.ts';
import { createBtwServer } from '../../src/server.ts';

test('P1-02: all five provenance categories obey trust rules and never mislabel non-host roots as host-verified', () => {
  const nowMs = 1_000_000;

  // 1. Validated host-provided
  const hostOk = resolveWorkspaceRootProvenance({
    candidates: [
      { root: '/repo/host', provenance: 'host-provided', validatedHost: true, role: 'active' },
    ],
    nowMs,
  });
  assert.equal(hostOk.root, '/repo/host');
  assert.equal(hostOk.provenance, 'host-provided');
  assert.equal(hostOk.hostVerified, true);
  assert.equal(hostOk.conflict, false);

  // Unvalidated host-provided must fail closed to unknown
  const hostUnvalidated = resolveWorkspaceRootProvenance({
    candidates: [
      { root: '/repo/unverified', provenance: 'host-provided', validatedHost: false, role: 'active' },
    ],
    nowMs,
  });
  assert.equal(hostUnvalidated.provenance, 'unknown');
  assert.equal(hostUnvalidated.hostVerified, false);

  // 2. Hook-observed (fresh, matching conversation)
  const hook = resolveWorkspaceRootProvenance({
    conversationId: 'conv-a',
    candidates: [
      {
        root: '/repo/hook',
        provenance: 'hook-observed',
        conversationId: 'conv-a',
        observedAt: nowMs - 1_000,
        role: 'active',
      },
    ],
    nowMs,
  });
  assert.equal(hook.root, '/repo/hook');
  assert.equal(hook.provenance, 'hook-observed');
  assert.equal(hook.hostVerified, false);

  // 3. Explicit user-selected
  const userSel = resolveWorkspaceRootProvenance({
    candidates: [
      { root: '/repo/manual', provenance: 'user-selected', role: 'active' },
    ],
    nowMs,
  });
  assert.equal(userSel.root, '/repo/manual');
  assert.equal(userSel.provenance, 'user-selected');
  assert.equal(userSel.hostVerified, false);

  // 4. Inferred CWD
  const inferred = resolveWorkspaceRootProvenance({
    candidates: [
      { root: '/plugin/root', provenance: 'inferred', role: 'active' },
    ],
    nowMs,
  });
  assert.equal(inferred.root, '/plugin/root');
  assert.equal(inferred.provenance, 'inferred');
  assert.equal(inferred.hostVerified, false);

  // 5. Missing/unknown degrades strictly to unknown
  const empty = resolveWorkspaceRootProvenance({ candidates: [], nowMs });
  assert.equal(empty.root, null);
  assert.equal(empty.provenance, 'unknown');
  assert.equal(empty.hostVerified, false);
  assert.equal(normalizeProvenance(undefined), 'unknown');
  assert.equal(normalizeProvenance('bogus'), 'unknown');
});

test('P1-02: stale hook observations and cross-conversation hooks are never promoted', () => {
  const nowMs = 10_000_000;
  const stale = resolveWorkspaceRootProvenance({
    conversationId: 'conv-a',
    candidates: [
      {
        root: '/repo/stale',
        provenance: 'hook-observed',
        conversationId: 'conv-a',
        observedAt: nowMs - DEFAULT_HOOK_MAX_AGE_MS - 1,
        role: 'active',
      },
    ],
    inferredCwd: '/fallback/cwd',
    nowMs,
  });
  assert.equal(stale.staleExcluded, true);
  assert.equal(stale.root, '/fallback/cwd');
  assert.equal(stale.provenance, 'inferred');
  assert.equal(stale.hostVerified, false);

  // Hook for another conversation must be ignored
  const otherConv = resolveWorkspaceRootProvenance({
    conversationId: 'conv-a',
    candidates: [
      {
        root: '/repo/conv-b',
        provenance: 'hook-observed',
        conversationId: 'conv-b',
        observedAt: nowMs - 100,
        role: 'active',
      },
    ],
    nowMs,
  });
  assert.equal(otherConv.root, null);
  assert.equal(otherConv.provenance, 'unknown');
  assert.equal(otherConv.hostVerified, false);
});

test('P1-02: conflicting active workspace observations fail closed instead of guessing', () => {
  const nowMs = 5_000_000;
  const conflict = resolveWorkspaceRootProvenance({
    conversationId: 'conv-a',
    candidates: [
      {
        root: '/repo/alpha',
        provenance: 'host-provided',
        validatedHost: true,
        role: 'active',
      },
      {
        root: '/repo/beta',
        provenance: 'hook-observed',
        conversationId: 'conv-a',
        observedAt: nowMs - 1_000,
        role: 'active',
      },
    ],
    nowMs,
  });
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.root, null);
  assert.equal(conflict.provenance, 'unknown');
  assert.equal(conflict.hostVerified, false);
});

test('P1-02: Active and Pinned selections stay strictly distinct', () => {
  const nowMs = 5_000_000;
  const candidates = [
    {
      root: '/repo/active-project',
      provenance: 'hook-observed' as const,
      conversationId: 'conv-a',
      observedAt: nowMs - 1_000,
      role: 'active' as const,
    },
    {
      root: '/repo/pinned-project',
      provenance: 'user-selected' as const,
      role: 'pinned' as const,
    },
  ];

  const active = resolveWorkspaceRootProvenance({
    conversationId: 'conv-a',
    candidates,
    selectionMode: 'active',
    nowMs,
  });
  assert.equal(active.root, '/repo/active-project');
  assert.equal(active.provenance, 'hook-observed');
  assert.equal(active.selectionRole, 'active');
  assert.equal(active.hostVerified, false);
  assert.equal(active.conflict, false);

  const pinned = resolveWorkspaceRootProvenance({
    conversationId: 'conv-a',
    candidates,
    selectionMode: 'pinned',
    nowMs,
  });
  assert.equal(pinned.root, '/repo/pinned-project');
  assert.equal(pinned.provenance, 'user-selected');
  assert.equal(pinned.selectionRole, 'pinned');
  assert.equal(pinned.hostVerified, false);
  assert.equal(pinned.conflict, false);
});

test('P1-02: collectWorkspaceSnapshot and btw_workspace_snapshot expose explicit non-verified provenance by default', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'btw-p102-'));
  try {
    // Direct snapshot without provenance option degrades strictly to unknown
    const direct = await collectWorkspaceSnapshot(tmpDir, async () => '');
    assert.equal(direct.cwd_provenance, 'unknown');
    assert.equal(direct.cwd_host_verified, false);

    // Server using process.cwd() fallback reports inferred, never host-verified
    const inferredServer = createBtwServer({ dataDir: path.join(tmpDir, 'd1'), env: {} });
    const c1 = new Client({ name: 'p102-c1', version: '1.0.0' });
    const [ct1, st1] = InMemoryTransport.createLinkedPair();
    await Promise.all([inferredServer.connect(st1), c1.connect(ct1)]);
    try {
      const res = await c1.callTool({ name: 'btw_workspace_snapshot', arguments: {} });
      const sc = res.structuredContent as {
        snapshot?: { cwd_provenance?: string; cwd_host_verified?: boolean };
      };
      assert.equal(sc.snapshot?.cwd_provenance, 'inferred');
      assert.equal(sc.snapshot?.cwd_host_verified, false);
    } finally {
      await Promise.all([c1.close(), inferredServer.close()]);
    }

    // Server with unvalidated options.cwd reports unknown, never host-verified
    const explicitServer = createBtwServer({
      dataDir: path.join(tmpDir, 'd2'),
      cwd: tmpDir,
      env: {},
    });
    const c2 = new Client({ name: 'p102-c2', version: '1.0.0' });
    const [ct2, st2] = InMemoryTransport.createLinkedPair();
    await Promise.all([explicitServer.connect(st2), c2.connect(ct2)]);
    try {
      const res = await c2.callTool({ name: 'btw_workspace_snapshot', arguments: {} });
      const sc = res.structuredContent as {
        snapshot?: { cwd_provenance?: string; cwd_host_verified?: boolean };
      };
      assert.equal(sc.snapshot?.cwd_provenance, 'unknown');
      assert.equal(sc.snapshot?.cwd_host_verified, false);
    } finally {
      await Promise.all([c2.close(), explicitServer.close()]);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
