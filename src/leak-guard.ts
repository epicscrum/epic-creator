/**
 * Scans free-text (Issue titles/bodies, scratchpad notes) for machine-local paths, RFC1918
 * URLs, secret-shaped tokens, and emails before anything is published upstream.
 */

export interface LeakFinding {
  kind: string;
  match: string;
  fieldIndex: number;
}

export interface LeakScanResult {
  ok: boolean;
  findings: LeakFinding[];
}

interface LeakPattern {
  kind: string;
  regex: RegExp;
}

const LEAK_PATTERNS: readonly LeakPattern[] = [
  { kind: 'windows-drive-path', regex: /\b[A-Za-z]:[\\/][^\s"'`]*/g },
  { kind: 'unc-path', regex: /\\\\[^\s\\]+\\[^\s\\]+/g },
  {
    kind: 'unix-home-path',
    regex: /(?:\/Users\/|\/home\/|~\/|\/mnt\/[a-z]\/|file:\/\/)[^\s"'`]*/g,
  },
  {
    kind: 'local-url',
    regex:
      /\b(?:localhost|127\.0\.0\.1|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})(?::\d+)?\b/g,
  },
  {
    kind: 'secret-token',
    regex:
      /(?:\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{12,})|-----BEGIN[A-Z ]*-----)/g,
  },
  { kind: 'email', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
];

function envPrivateTerms(): string[] {
  const raw = process.env.EPICSCRUM_PRIVATE_TERMS;
  if (!raw) return [];
  return raw
    .split(',')
    .map((term) => term.trim())
    .filter(Boolean);
}

function findSubstringMatches(text: string, term: string): string[] {
  const matches: string[] = [];
  const lowerText = text.toLowerCase();
  const lowerTerm = term.toLowerCase();
  let fromIndex = 0;
  let idx = lowerText.indexOf(lowerTerm, fromIndex);
  while (idx !== -1) {
    matches.push(text.slice(idx, idx + term.length));
    fromIndex = idx + term.length;
    idx = lowerText.indexOf(lowerTerm, fromIndex);
  }
  return matches;
}

export function scanForLeaks(
  texts: readonly string[],
  extraTerms: readonly string[] = [],
): LeakScanResult {
  const findings: LeakFinding[] = [];
  const privateTerms = [...envPrivateTerms(), ...extraTerms].filter(Boolean);

  texts.forEach((text, fieldIndex) => {
    for (const { kind, regex } of LEAK_PATTERNS) {
      for (const match of text.matchAll(regex)) {
        findings.push({ kind, match: match[0], fieldIndex });
      }
    }
    for (const term of privateTerms) {
      for (const match of findSubstringMatches(text, term)) {
        findings.push({ kind: 'private-term', match, fieldIndex });
      }
    }
  });

  return { ok: findings.length === 0, findings };
}

export function assertNoLeaks(texts: readonly string[], extraTerms: readonly string[] = []): void {
  const result = scanForLeaks(texts, extraTerms);
  if (!result.ok) {
    const summary = result.findings
      .map((finding) => `${finding.kind}:"${finding.match}"@${finding.fieldIndex}`)
      .join(', ');
    throw new Error(`leak-guard detected potential private-path/secret leaks: ${summary}`);
  }
}
