import { Test, TestingModule } from '@nestjs/testing';
import {
  THROTTLER_LIMIT,
  THROTTLER_TTL,
} from '@nestjs/throttler/dist/throttler.constants';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { STRICT_THROTTLE_KEY } from '../../../common/throttler/strict-throttle.decorator';

describe('AuthController', () => {
  let controller: AuthController;
  const authService = {
    login: jest.fn().mockResolvedValue({ access_token: 'x' }),
    verifyOtp: jest.fn().mockResolvedValue({ verified: true }),
    resendOtp: jest.fn(),
    forgotPassword: jest.fn(),
    changePassword: jest.fn(),
    logout: jest.fn(),
    profile: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('login mendelegasikan ke AuthService', async () => {
    await expect(
      controller.login({ email: 'a@b.co', password: 'x' }),
    ).resolves.toEqual({
      access_token: 'x',
    });
    expect(authService.login).toHaveBeenCalled();
  });

  it.each([
    'login',
    'verifyOtp',
    'resendOtp',
    'forgotPassword',
    'changePassword',
  ] as const)(
    'M1: endpoint %s memakai rate limit ketat (per IP + email)',
    (handler) => {
      const method = AuthController.prototype[handler];
      expect(Reflect.getMetadata(STRICT_THROTTLE_KEY, method)).toBe(true);
      expect(
        Reflect.getMetadata(`${THROTTLER_LIMIT}strict`, method),
      ).toBeGreaterThan(0);
      expect(
        Reflect.getMetadata(`${THROTTLER_TTL}strict`, method),
      ).toBeGreaterThan(0);
    },
  );
});
