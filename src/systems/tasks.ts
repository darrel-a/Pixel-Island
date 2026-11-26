import type { TaskCategory } from '../core/schema.ts';

export interface TaskDefinition {
  id: string;
  title: string;
  category: TaskCategory;
  isCustom?: boolean;
}

/**
 * Strip ASCII control characters from custom task names before storing.
 */
export function normalizeCustomTaskTitle(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}
