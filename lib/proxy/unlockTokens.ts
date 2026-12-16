/**
 * The upstream API issues one unlock token per imported template, shaped
 * `<templateId>.<hmac>`, and it only honours the FIRST `templateviral_unlocked`
 * cookie it receives. Forwarding a list therefore hides the token that matters
 * behind whichever token was stored first, and `/api/t/<id>` answers 404 for a
 * template that was imported a moment earlier.
 *
 * Everything here keeps the bridge cookie as a comma list (oldest first) and
 * picks exactly the token the request needs, newest first.
 */
export interface UnlockToken {
  templateId: string;
  value: string;
}

const TOKEN_SHAPE = /^[a-zA-Z0-9_.:-]+$/;
const MAX_STORED_TOKENS = 20;
const MAX_FORWARDED_WITHOUT_ID = 4;

function toUnlockToken(value: string): UnlockToken | null {
  const trimmed = value.trim();
  if (!TOKEN_SHAPE.test(trimmed)) return null;
  const separator = trimmed.indexOf('.');
  if (separator < 1) return null;
  return { templateId: trimmed.slice(0, separator), value: trimmed };
}

export function parseUnlockTokens(raw: string | undefined): UnlockToken[] {
  if (!raw) return [];
  const tokens: UnlockToken[] = [];
  for (const entry of raw.split(',')) {
    const token = toUnlockToken(entry);
    if (token) tokens.push(token);
  }
  return tokens.slice(-MAX_STORED_TOKENS);
}

/** Newly issued tokens replace older ones for the same template, keeping issue order. */
export function mergeUnlockTokens(existing: UnlockToken[], incoming: string[]): UnlockToken[] {
  const byTemplate = new Map<string, UnlockToken>();
  for (const token of existing) byTemplate.set(token.templateId, token);
  for (const value of incoming) {
    const token = toUnlockToken(value);
    if (!token) continue;
    byTemplate.delete(token.templateId);
    byTemplate.set(token.templateId, token);
  }
  return Array.from(byTemplate.values()).slice(-MAX_STORED_TOKENS);
}

/**
 * Tokens to forward for one request. With a template id only that template's
 * token is sent, so a stale token can never shadow it; without one (the import
 * endpoint) the newest few are forwarded.
 */
export function selectUnlockTokens(tokens: UnlockToken[], templateId?: string): UnlockToken[] {
  const newestFirst = [...tokens].reverse();
  if (!templateId) return newestFirst.slice(0, MAX_FORWARDED_WITHOUT_ID);
  return newestFirst.filter((token) => token.templateId === templateId);
}

/** Removes any stored unlock token for a template ID (used when upstream rejects it with 404). */
export function removeUnlockToken(existing: UnlockToken[], templateId: string): UnlockToken[] {
  return existing.filter((token) => token.templateId !== templateId);
}
