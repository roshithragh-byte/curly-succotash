export type ContextSourceType =
  | 'manual'
  | 'workspace_snapshot'
  | 'file_excerpt'
  | 'log_snippet';

export interface ContextItem {
  id: string;
  type: ContextSourceType;
  label: string;
  content: string;
  sourcePath?: string;
  selected?: boolean;
  truncated?: boolean;
  redactedCount?: number;
}

export interface BudgetedContextResult {
  formattedText: string;
  totalBytes: number;
  truncated: boolean;
  redactedCount: number;
  includedSources: Array<{
    id: string;
    type: ContextSourceType;
    label: string;
    bytes: number;
    truncated: boolean;
    redactedCount: number;
  }>;
}
