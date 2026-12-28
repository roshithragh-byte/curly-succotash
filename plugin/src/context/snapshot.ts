import fs from 'node:fs';
import { redactSecrets, stripControlChars } from '../config/redaction.ts';
import { isExcludedCredentialPath } from './path-safety.ts';
import {
  isHostVerifiedProvenance,
  normalizeProvenance,
  type WorkspaceRootProvenance,
} from './provenance.ts';

export interface WorkspaceSnapshot {
  cwd: string;
  cwd_provenance: WorkspaceRootProvenance;
  cwd_host_verified: boolean;
  git_branch: string;
  modified_files: string[];
  top_level_entries: string[];
}

export interface CollectWorkspaceSnapshotOptions {
  rootProvenance?: WorkspaceRootProvenance;
  rootHostVerified?: boolean;
}

function unquoteGitPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function isExcludedGitStatusLine(line: string): boolean {
  const statusMatch = line.match(/^([ MADRCUT?!]{1,2})\s+(.+)$/);
  const pathPart = (statusMatch ? statusMatch[2] : line).trim();
  if (!pathPart) return false;
  const renameIdx = pathPart.lastIndexOf(' -> ');
  if (renameIdx >= 0) {
    const oldPath = unquoteGitPath(pathPart.slice(0, renameIdx));
    const newPath = unquoteGitPath(pathPart.slice(renameIdx + 4));
    return isExcludedCredentialPath(oldPath) || isExcludedCredentialPath(newPath);
  }
  return isExcludedCredentialPath(unquoteGitPath(pathPart));
}

export async function collectWorkspaceSnapshot(
  cwd: string,
  runReadOnlyCmd: (cmd: string, args: string[]) => Promise<string>,
  options: CollectWorkspaceSnapshotOptions = {}
): Promise<WorkspaceSnapshot> {
  const cwdProvenance = normalizeProvenance(options.rootProvenance);
  const cwdHostVerified = isHostVerifiedProvenance(cwdProvenance, options.rootHostVerified);
  const branch = await runReadOnlyCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  const dirty = await runReadOnlyCmd('git', ['status', '--short']);

  let entries: string[] = [];
  try {
    entries = fs
      .readdirSync(cwd)
      .sort()
      .filter((name) => !isExcludedCredentialPath(name))
      .slice(0, 25)
      .map((name) => redactSecrets(stripControlChars(name)));
  } catch {
    entries = [];
  }

  const modifiedFiles = dirty
    ? dirty
        .split('\n')
        .filter((line) => line.trim().length > 0 && !isExcludedGitStatusLine(line))
        .slice(0, 15)
        .map((line) => redactSecrets(stripControlChars(line)))
    : [];

  return {
    cwd: stripControlChars(cwd),
    cwd_provenance: cwdProvenance,
    cwd_host_verified: cwdHostVerified,
    git_branch: redactSecrets(stripControlChars(branch)) || 'not a git repo',
    modified_files: modifiedFiles,
    top_level_entries: entries,
  };
}
