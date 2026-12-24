import type { CompatibilityIssue } from '@open-northland/net-protocol';
import { compatibilityIssueText } from '../../net/relay-reason.js';

/** Each member and file that differs, in the player's language: another release reads as its
 *  version, not as different game files. */
export function compatibilityIssuesText(issues: readonly CompatibilityIssue[]): string {
  return issues.map((issue) => compatibilityIssueText(issue)).join('; ');
}
