import type { Request } from 'express';

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

// IP klien diambil dari req.ip. Header X-Forwarded-For TIDAK dibaca langsung (bisa dipalsukan siapa saja);
// Express hanya mempercayainya lewat setting `trust proxy` (main.ts, env TRUST_PROXY, default "loopback"),
// yaitu bila request datang dari proxy tepercaya seperti proxy Next.js (/backend-api).
export function getRequestMeta(request: Request): RequestMeta {
  const ipAddress = request.ip || request.socket?.remoteAddress || null;
  const userAgent = request.headers['user-agent'] ?? null;
  return {
    ipAddress: ipAddress ? ipAddress.slice(0, 45) : null,
    userAgent: userAgent ? userAgent.slice(0, 500) : null,
  };
}
