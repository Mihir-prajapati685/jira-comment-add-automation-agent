/**
 * sanitizer.js
 * Removes secrets, keys, passwords from git diffs
 * before sending to AI. Security is non-negotiable.
 */

// Files that should NEVER be sent to AI
const BLOCKED_FILES = [
  ".env",
  ".env.local",
  ".env.production",
  ".env.staging",
  "secrets.json",
  "credentials.json",
  "private_key.pem",
  "id_rsa",
  "*.pem",
  "*.key",
];

// Regex patterns that look like secrets
const SECRET_PATTERNS = [
  // API Keys (generic)
  /(['"`]?(?:api[_-]?key|apikey)['"`]?\s*[:=]\s*)(['"`]?)([a-zA-Z0-9\-_]{20,})(['"`]?)/gi,

  // Passwords
  /(['"`]?(?:password|passwd|pwd|secret)['"`]?\s*[:=]\s*)(['"`]?)(\S{6,})(['"`]?)/gi,

  // JWT tokens
  /eyJ[a-zA-Z0-9\-_]+\.[a-zA-Z0-9\-_]+\.[a-zA-Z0-9\-_]+/g,

  // AWS keys
  /(?:AKIA|ASIA)[A-Z0-9]{16}/g,

  // Private key blocks
  /-----BEGIN[A-Z\s]+PRIVATE KEY-----[\s\S]*?-----END[A-Z\s]+PRIVATE KEY-----/g,

  // Connection strings with passwords
  /(?:mongodb|mysql|postgres|redis):\/\/[^:]+:[^@]+@/gi,

  // Bearer tokens
  /Bearer\s+[a-zA-Z0-9\-_\.]{20,}/gi,

  // Generic long hex strings (potential secrets)
  /\b[a-fA-F0-9]{40,}\b/g,

  // Groq/OpenAI/Anthropic style keys
  /(?:gsk|sk-|xai-|claude-)[a-zA-Z0-9\-_]{20,}/g,
];

/**
 * Check if a diff section belongs to a blocked file
 */
function isBlockedFile(diffChunk) {
  return BLOCKED_FILES.some((blocked) => {
    // Handle wildcard patterns like *.pem
    if (blocked.startsWith("*")) {
      const ext = blocked.slice(1); // e.g. ".pem"
      return diffChunk.includes(`a/${ext}`) || diffChunk.includes(ext);
    }
    return diffChunk.includes(`a/${blocked}`) || diffChunk.includes(`b/${blocked}`);
  });
}

/**
 * Split diff into per-file chunks
 */
function splitDiffByFile(diff) {
  // Split on "diff --git" markers
  const chunks = diff.split(/(?=diff --git)/);
  return chunks.filter(Boolean);
}

/**
 * Remove secret patterns from a string
 */
function redactSecrets(text) {
  let sanitized = text;

  for (const pattern of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, (match, ...groups) => {
      // For keyed patterns (api_key = "value"), keep the key name
      if (groups.length >= 3 && typeof groups[0] === "string") {
        return `${groups[0]}${groups[1]}[REDACTED]${groups[3] || ""}`;
      }
      return "[REDACTED]";
    });
  }

  return sanitized;
}

/**
 * Main sanitize function
 * Takes raw git diff, returns safe version for AI
 */
function sanitizeDiff(rawDiff) {
  if (!rawDiff) return null;

  const chunks = splitDiffByFile(rawDiff);
  const safeChunks = [];
  let blockedCount = 0;

  for (const chunk of chunks) {
    if (isBlockedFile(chunk)) {
      blockedCount++;
      safeChunks.push(
        `[BLOCKED: Sensitive file excluded from AI context]\n`
      );
      continue;
    }

    // Redact any secrets found in allowed files
    safeChunks.push(redactSecrets(chunk));
  }

  const result = safeChunks.join("\n");

  return {
    sanitizedDiff: result,
    blockedFiles: blockedCount,
    wasModified: blockedCount > 0 || result !== rawDiff,
  };
}

module.exports = { sanitizeDiff };