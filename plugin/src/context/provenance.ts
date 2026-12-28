export type WorkspaceRootProvenance =
  | 'host-provided'
  | 'hook-observed'
  | 'user-selected'
  | 'inferred'
  | 'unknown';

export const VALID_PROVENANCE_VALUES: ReadonlySet<WorkspaceRootProvenance> = new Set([
  'host-provided',
  'hook-observed',
  'user-selected',
  'inferred',
  'unknown',
]);

export const DEFAULT_HOOK_MAX_AGE_MS = 5 * 60 * 1000;

export type SelectionRole = 'active' | 'pinned';

export interface WorkspaceRootCandidate {
  root: string;
  provenance?: WorkspaceRootProvenance | string;
  conversationId?: string;
  observedAt?: number;
  validatedHost?: boolean;
  role?: SelectionRole;
}

export interface ResolveWorkspaceRootInput {
  candidates: WorkspaceRootCandidate[];
  conversationId?: string;
  selectionMode?: SelectionRole;
  inferredCwd?: string;
  nowMs?: number;
  maxHookAgeMs?: number;
}

export interface WorkspaceRootResolution {
  root: string | null;
  provenance: WorkspaceRootProvenance;
  hostVerified: boolean;
  selectionRole?: SelectionRole;
  conflict: boolean;
  staleExcluded: boolean;
  reason?: string;
}

export function normalizeProvenance(raw: unknown): WorkspaceRootProvenance {
  if (typeof raw === 'string' && VALID_PROVENANCE_VALUES.has(raw as WorkspaceRootProvenance)) {
    return raw as WorkspaceRootProvenance;
  }
  return 'unknown';
}

function normalizeRoot(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.length > 1 ? trimmed.replace(/[\\/]+$/, '') : trimmed;
}

export function isHostVerifiedProvenance(
  provenance: WorkspaceRootProvenance,
  validatedHost?: boolean
): boolean {
  return provenance === 'host-provided' && validatedHost === true;
}

export function resolveWorkspaceRootProvenance(
  input: ResolveWorkspaceRootInput
): WorkspaceRootResolution {
  const nowMs = input.nowMs ?? Date.now();
  const maxHookAgeMs = input.maxHookAgeMs ?? DEFAULT_HOOK_MAX_AGE_MS;
  const selectionMode: SelectionRole = input.selectionMode ?? 'active';

  let staleExcluded = false;
  const eligible: Array<{
    root: string;
    provenance: WorkspaceRootProvenance;
    hostVerified: boolean;
    role: SelectionRole;
  }> = [];

  for (const candidate of input.candidates) {
    const root = normalizeRoot(candidate.root);
    if (!root) continue;

    const role: SelectionRole = candidate.role ?? 'active';
    if (role !== selectionMode) continue;

    let provenance = normalizeProvenance(candidate.provenance);
    let hostVerified = false;

    if (provenance === 'host-provided') {
      if (candidate.validatedHost === true) {
        hostVerified = true;
      } else {
        // Never treat unvalidated host-provided claims as verified
        provenance = 'unknown';
      }
    } else if (provenance === 'hook-observed') {
      // Enforce conversation isolation when caller specifies a conversationId
      if (
        input.conversationId !== undefined &&
        candidate.conversationId !== input.conversationId
      ) {
        continue;
      }
      // Never silently promote stale or timestamp-less hook observations
      if (
        typeof candidate.observedAt !== 'number' ||
        !Number.isFinite(candidate.observedAt) ||
        nowMs - candidate.observedAt > maxHookAgeMs ||
        candidate.observedAt > nowMs + maxHookAgeMs
      ) {
        staleExcluded = true;
        continue;
      }
    }

    eligible.push({ root, provenance, hostVerified, role });
  }

  // Fail closed when multiple distinct roots compete within the same selection role
  const distinctRoots = new Set(eligible.map((item) => item.root));
  if (distinctRoots.size > 1) {
    return {
      root: null,
      provenance: 'unknown',
      hostVerified: false,
      selectionRole: selectionMode,
      conflict: true,
      staleExcluded,
      reason: `Conflicting ${selectionMode} workspace roots observed (${Array.from(distinctRoots).join(', ')}).`,
    };
  }

  if (eligible.length >= 1) {
    const chosen = eligible[0];
    return {
      root: chosen.root,
      provenance: chosen.provenance,
      hostVerified: chosen.hostVerified,
      selectionRole: chosen.role,
      conflict: false,
      staleExcluded,
    };
  }

  // Only active mode may fall back to indirect inferred CWD (never labeled host-verified)
  if (selectionMode === 'active' && input.inferredCwd) {
    const fallback = normalizeRoot(input.inferredCwd);
    if (fallback) {
      return {
        root: fallback,
        provenance: 'inferred',
        hostVerified: false,
        selectionRole: 'active',
        conflict: false,
        staleExcluded,
      };
    }
  }

  return {
    root: null,
    provenance: 'unknown',
    hostVerified: false,
    selectionRole: selectionMode,
    conflict: false,
    staleExcluded,
  };
}
