/** Public repository that receives contributions, reports and sync fixes. */
export const REPO_URL = 'https://github.com/sraphaz/SacredChants';

/** URL that opens one of the forms in `.github/ISSUE_TEMPLATE/`. */
export function newIssueUrl(template: string): string {
  return `${REPO_URL}/issues/new?template=${encodeURIComponent(template)}`;
}
