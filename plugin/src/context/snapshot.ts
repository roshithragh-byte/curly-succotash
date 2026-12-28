import fs from 'node:fs';
import { redactSecrets, stripControlChars } from '../config/redaction.ts';
import { isExcludedCredentialPath } from './path-safety.ts';

export interface WorkspaceSnapshot {
  cwd: string;
  git_branch: string;
  modified_files: string[];
  top_level_entries: string[];
}

export async function collectWorkspaceSnapshot(
  cwd: string,
  runReadOnlyCmd: (cmd: string, args: string[]) => Promise<string>
): Promise<WorkspaceSnapshot> {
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
        .slice(0, 15)
        .map((line) => redactSecrets(stripControlChars(line)))
    : [];

  return {
    cwd: stripControlChars(cwd),
    git_branch: redactSecrets(stripControlChars(branch)) || 'not a git repo',
    modified_files: modifiedFiles,
    top_level_entries: entries,
  };
}
