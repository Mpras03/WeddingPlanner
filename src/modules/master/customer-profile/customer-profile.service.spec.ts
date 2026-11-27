import { Test, TestingModule } from '@nestjs/testing';
import { CustomerProfileService } from './customer-profile.service';

describe('CustomerProfileService', () => {
  let service: CustomerProfileService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomerProfileService],
    })
      .useMocker(() => ({}))
      .compile();

    service = module.get<CustomerProfileService>(CustomerProfileService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
