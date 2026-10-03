import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CallerContextService } from './caller-context.service';
import { UserRole } from '../../modules/master/user-roles/entities/user-role.entity';
import { CustomerProfile } from '../../modules/master/customer-profile/entities/customer-profile.entity';
import { VendorProfile } from '../../modules/master/vendor-profile/entities/vendor-profile.entity';

describe('CallerContextService', () => {
  let service: CallerContextService;
  const userRoleRepository = { find: jest.fn() };
  const customerProfileRepository = { findOne: jest.fn() };
  const vendorProfileRepository = { findOne: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        CallerContextService,
        { provide: getRepositoryToken(UserRole), useValue: userRoleRepository },
        {
          provide: getRepositoryToken(CustomerProfile),
          useValue: customerProfileRepository,
        },
        {
          provide: getRepositoryToken(VendorProfile),
          useValue: vendorProfileRepository,
        },
      ],
    }).compile();
    service = moduleRef.get(CallerContextService);
  });

  it('user tanpa token → konteks kosong, bukan admin', async () => {
    await expect(service.resolve(null)).resolves.toEqual({
      userId: null,
      isAdmin: false,
      customerProfileId: null,
      vendorProfileId: null,
    });
    expect(userRoleRepository.find).not.toHaveBeenCalled();
  });

  it('admin dikenali dari nama role (case-insensitive), bukan id', async () => {
    userRoleRepository.find.mockResolvedValue([
      { role: { id: 9, roleName: 'Administrator2' } },
    ]);
    customerProfileRepository.findOne.mockResolvedValue(null);
    vendorProfileRepository.findOne.mockResolvedValue(null);

    const context = await service.resolve(1);
    expect(context.isAdmin).toBe(true);
  });

  it('customer & vendor profile id ikut di-resolve', async () => {
    userRoleRepository.find.mockResolvedValue([
      { role: { id: 2, roleName: 'Customer' } },
    ]);
    customerProfileRepository.findOne.mockResolvedValue({ id: 11 });
    vendorProfileRepository.findOne.mockResolvedValue({ id: 22 });

    await expect(service.resolve(5)).resolves.toEqual({
      userId: 5,
      isAdmin: false,
      customerProfileId: 11,
      vendorProfileId: 22,
    });
  });

  it('assertAdmin menolak non-admin dengan code ADMIN_ONLY', async () => {
    userRoleRepository.find.mockResolvedValue([
      { role: { id: 3, roleName: 'Vendor' } },
    ]);
    customerProfileRepository.findOne.mockResolvedValue(null);
    vendorProfileRepository.findOne.mockResolvedValue({ id: 1 });

    await expect(service.assertAdmin(3)).rejects.toMatchObject({
      response: { statusCode: 403, code: 'ADMIN_ONLY' },
    });
  });
});
