import { Test, TestingModule } from '@nestjs/testing';
import { RegisterController } from './register.controller';
import { RegisterService } from './register.service';
import { STRICT_THROTTLE_KEY } from '../../../common/throttler/strict-throttle.decorator';

describe('RegisterController', () => {
  let controller: RegisterController;
  const registerService = {
    registerCustomer: jest.fn().mockResolvedValue({ user: { id: 1 } }),
    registerVendor: jest.fn().mockResolvedValue({ user: { id: 2 } }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RegisterController],
      providers: [{ provide: RegisterService, useValue: registerService }],
    }).compile();

    controller = module.get<RegisterController>(RegisterController);
  });

  it('mengambil IP dari req.ip (bukan header X-Forwarded-For mentah)', async () => {
    const request = {
      ip: '203.0.113.9',
      headers: { 'x-forwarded-for': '6.6.6.6', 'user-agent': 'jest' },
      socket: { remoteAddress: '10.0.0.1' },
    } as any;
    await controller.registerCustomer({} as any, request);
    expect(registerService.registerCustomer).toHaveBeenCalledWith(
      {},
      { ipAddress: '203.0.113.9', userAgent: 'jest' },
    );
  });

  it.each(['registerCustomer', 'registerVendor'] as const)(
    'M1: %s memakai rate limit ketat',
    (handler) => {
      expect(
        Reflect.getMetadata(
          STRICT_THROTTLE_KEY,
          RegisterController.prototype[handler],
        ),
      ).toBe(true);
    },
  );
});
