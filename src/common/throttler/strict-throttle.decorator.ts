import { applyDecorators, SetMetadata } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

export const STRICT_THROTTLE_NAME = 'strict';
export const STRICT_THROTTLE_KEY = 'app:strict-throttle';

// Rate limit ketat per (IP + email) untuk endpoint rawan brute force / spam:
// auth/login, verify-otp, resend-otp, forgot-password, change-password, register/*, cryptography/encrypt.
// Limit global per-IP (throttler "default") tetap berlaku di semua route.
export const StrictThrottle = (limit: number, ttlMilliseconds: number) =>
  applyDecorators(
    SetMetadata(STRICT_THROTTLE_KEY, true),
    Throttle({ [STRICT_THROTTLE_NAME]: { limit, ttl: ttlMilliseconds } }),
  );
