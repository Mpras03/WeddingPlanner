import type { Request } from 'express';

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

// FE memanggil backend lewat proxy Next (/backend-api), jadi IP asli user ada di
// x-forwarded-for (entri pertama), bukan req.ip.
export function getRequestMeta(request: Request): RequestMeta {
  const forwarded = request.headers['x-forwarded-for'];
  const forwardedIp = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
    ?.split(',')[0]
    ?.trim();
  const ipAddress =
    forwardedIp || request.ip || request.socket?.remoteAddress || null;
  const userAgent = request.headers['user-agent'] ?? null;
  return {
    ipAddress: ipAddress ? ipAddress.slice(0, 45) : null,
    userAgent,
  };
}
