import { Test, TestingModule } from '@nestjs/testing';
import type { Request } from 'express';
import { VendorProfileController } from './vendor-profile.controller';
import { VendorProfileService } from './vendor-profile.service';

describe('VendorProfileController', () => {
  let controller: VendorProfileController;
  const vendorProfileService = { getStore: jest.fn(), findOne: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [VendorProfileController],
      providers: [
        { provide: VendorProfileService, useValue: vendorProfileService },
      ],
    }).compile();

    controller = module.get<VendorProfileController>(VendorProfileController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('findOne meneruskan user id dari JWT untuk validasi ownership', async () => {
    await controller.findOne(1, { user: { userId: 3 } } as unknown as Request);
    expect(vendorProfileService.findOne).toHaveBeenCalledWith(1, 3);
  });

  it('getStore tidak butuh user id (data publik)', async () => {
    await controller.getStore(1);
    expect(vendorProfileService.getStore).toHaveBeenCalledWith(1);
  });
});
