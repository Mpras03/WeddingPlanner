import { Test, TestingModule } from '@nestjs/testing';
import { CustomerProfileController } from './customer-profile.controller';

describe('CustomerProfileController', () => {
  let controller: CustomerProfileController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CustomerProfileController],
    })
      .useMocker(() => ({}))
      .compile();

    controller = module.get<CustomerProfileController>(
      CustomerProfileController,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
