const SCHEME_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const ENCODED_FORBIDDEN_PATTERN = /%2f|%5c|%2e/i;
const MAX_DECODE_PASSES = 3;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isUnsafeCandidate(candidate: string): boolean {
  if (
    hasControlChars(candidate) ||
    candidate.includes('\\') ||
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    SCHEME_PREFIX_PATTERN.test(candidate)
  ) {
    return true;
  }

  const pathname = candidate.split(/[?#]/, 1)[0] ?? '';
  if (
    ENCODED_FORBIDDEN_PATTERN.test(pathname) ||
    SCHEME_PREFIX_PATTERN.test(pathname) ||
    pathname.split('/').includes('..')
  ) {
    return true;
  }

  return false;
}

/**
 * Validates a `?next=` redirect target so post-login navigation stays strictly on-origin
 * and never loops back to `/login`. Returns `'/'` on any suspicious or malformed input.
 */
export function sanitizeRedirectTarget(next: string | null): string {
  if (!next) {
    return '/';
  }

  let current = next;
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass++) {
    if (isUnsafeCandidate(current)) {
      return '/';
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return '/';
    }

    if (decoded === current) {
      break;
    }
    current = decoded;
  }

  if (isUnsafeCandidate(current)) {
    return '/';
  }

  let parsed: URL;
  try {
    parsed = new URL(next, 'http://localhost');
  } catch {
    return '/';
  }

  if (
    parsed.origin !== 'http://localhost' ||
    !parsed.pathname.startsWith('/') ||
    parsed.pathname.startsWith('//')
  ) {
    return '/';
  }

  const normalizedPathname = parsed.pathname.replace(/\/+$/, '') || '/';
  if (normalizedPathname === '/login') {
    return '/';
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
