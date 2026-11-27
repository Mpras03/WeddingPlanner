import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PasswordResetTokenService } from './password-reset-token.service';

const JWT_SECRET = 'unit-test-jwt-secret-0123456789-0123456789';

function build(resetMinutes = 10) {
  const jwt = new JwtService({ secret: JWT_SECRET });
  const config = new ConfigService({
    JWT_SECRET,
    OTP_RESET_SESSION_MINUTES: resetMinutes,
  });
  return { jwt, service: new PasswordResetTokenService(jwt, config) };
}

describe('PasswordResetTokenService', () => {
  it('issue + verify mengembalikan userId dan otpId', async () => {
    const { service } = build();
    const token = await service.issue(7, 42);
    await expect(service.verify(token)).resolves.toEqual({
      userId: 7,
      otpId: 42,
    });
  });

  it('M8: token TIDAK valid sebagai access token (secret berbeda)', async () => {
    const { service, jwt } = build();
    const token = await service.issue(7, 42);
    expect(() => jwt.verify(token, { secret: JWT_SECRET })).toThrow();
  });

  it('M8: access token biasa (JWT_SECRET) ditolak sebagai reset token', async () => {
    const { service, jwt } = build();
    const accessToken = await jwt.signAsync({ sub: 7, otpId: 42, jti: 'x' });
    await expect(service.verify(accessToken)).rejects.toMatchObject({
      response: { code: 'RESET_TOKEN_INVALID' },
    });
  });

  it('token dengan secret turunan tapi tanpa penanda tipe ditolak', async () => {
    const { service, jwt } = build();
    const forged = await jwt.signAsync(
      { sub: 7, otpId: 42 },
      { secret: `${JWT_SECRET}:pwd-reset`, expiresIn: 60 },
    );
    await expect(service.verify(forged)).rejects.toMatchObject({
      response: { code: 'RESET_TOKEN_INVALID' },
    });
  });

  it('token kedaluwarsa ditolak', async () => {
    const { service, jwt } = build();
    const expired = await jwt.signAsync(
      {
        sub: 7,
        otpId: 42,
        typ: 'pwd-reset',
        iat: Math.floor(Date.now() / 1000) - 3600,
      },
      { secret: `${JWT_SECRET}:pwd-reset`, expiresIn: 60 },
    );
    await expect(service.verify(expired)).rejects.toMatchObject({
      response: { code: 'RESET_TOKEN_INVALID' },
    });
  });

  it('token acak / alg none ditolak', async () => {
    const { service } = build();
    await expect(service.verify('abc.def.ghi')).rejects.toMatchObject({
      response: { code: 'RESET_TOKEN_INVALID' },
    });
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(
      JSON.stringify({ sub: 7, otpId: 42, typ: 'pwd-reset' }),
    ).toString('base64url')}.`;
    await expect(service.verify(none)).rejects.toMatchObject({
      response: { code: 'RESET_TOKEN_INVALID' },
    });
  });

  it('masa berlaku mengikuti OTP_RESET_SESSION_MINUTES', async () => {
    const { service, jwt } = build(3);
    const token = await service.issue(7, 42);
    const decoded = jwt.decode(token) as { iat: number; exp: number };
    expect(decoded.exp - decoded.iat).toBe(180);
  });
});
