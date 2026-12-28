import net from 'node:net';

export type ProviderId = 'nvidia' | 'openrouter' | 'huggingface';

export const PROVIDER_ALLOWLIST: Record<ProviderId, { baseUrl: string; hosts: Set<string> }> = {
  nvidia: {
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    hosts: new Set(['integrate.api.nvidia.com']),
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    hosts: new Set(['openrouter.ai']),
  },
  huggingface: {
    baseUrl: 'https://router.huggingface.co/v1',
    hosts: new Set(['router.huggingface.co', 'huggingface.co']),
  },
};

export class SsrfPolicyError extends Error {
  readonly code = 'ssrf_blocked' as const;

  constructor(message: string) {
    super(message);
    this.name = 'SsrfPolicyError';
  }
}

function isPrivateOrLoopbackIp(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === 'localhost' || clean.endsWith('.localhost')) return true;

  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (ipVersion === 6) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('fe80')) return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrLoopbackIp(clean.slice('::ffff:'.length));
    }
    return false;
  }
  return false;
}

export function validateProviderEndpoint(provider: ProviderId, rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfPolicyError(`Invalid endpoint URL for provider "${provider}".`);
  }

  if (parsed.protocol !== 'https:') {
    throw new SsrfPolicyError(`Provider "${provider}" requires HTTPS endpoint.`);
  }
  if (parsed.username || parsed.password) {
    throw new SsrfPolicyError('Endpoint URL must not contain embedded credentials.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isPrivateOrLoopbackIp(hostname)) {
    throw new SsrfPolicyError(`Blocked private or loopback endpoint host "${hostname}".`);
  }

  const allowed = PROVIDER_ALLOWLIST[provider];
  if (!allowed.hosts.has(hostname)) {
    throw new SsrfPolicyError(`Endpoint host "${hostname}" is not allowlisted for "${provider}".`);
  }

  return parsed.toString();
}
