import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { FindAllAttachmentDto } from '../modules/master/attachment/dto/find-all-attachment.dto';
import { FindAllBankAccountDto } from '../modules/master/bank-accounts/dto/find-all-bank-account.dto';
import { FindAllContactDto } from '../modules/master/contacts/dto/find-all-contact.dto';
import { FindAllCustomerProfileDto } from '../modules/master/customer-profile/dto/find-all-customer-profile.dto';
import { FindAllParameterDto } from '../modules/master/parameter/dto/find-all-parameter.dto';
import { FindAllRoleDto } from '../modules/master/roles/dto/find-all-role.dto';
import { FindAllUserRolesDto } from '../modules/master/user-roles/dto/find-all-user-roles.dto';
import { FindAllUsersDto } from '../modules/master/users/dto/find-all-users.dto';
import { FindAllVendorProductDto } from '../modules/master/vendor-products/dto/find-all-vendor-product.dto';
import { FindAllVendorProfileDto } from '../modules/master/vendor-profile/dto/find-all-vendor-profile.dto';
import { FindAllVerificationDocumentDto } from '../modules/master/verification-documents/dto/find-all-verification-document.dto';
import { FindAllWeddingTaskDto } from '../modules/master/wedding-tasks/dto/find-all-wedding-task.dto';
import { FindAllNotificationDto } from '../modules/public/notifications/dto/find-all-notification.dto';
import { FindAllOrderMessageDto } from '../modules/public/order-messages/dto/find-all-order-message.dto';
import { FindAllOrderPaymentDto } from '../modules/public/order-payments/dto/find-all-order-payment.dto';
import { FindAllOrderDto } from '../modules/public/orders/dto/find-all-order.dto';
import { FindAllVendorProductReviewDto } from '../modules/public/vendor-product-reviews/dto/find-all-vendor-product-review.dto';
import { RegisterCustomerDto } from '../modules/master/register/dto/register-customer.dto';
import { RegisterVendorDto } from '../modules/master/register/dto/register-vendor.dto';
import { CreateVendorProfileDto } from '../modules/master/vendor-profile/dto/create-vendor-profile.dto';
import { UpdateVendorProfileDto } from '../modules/master/vendor-profile/dto/update-vendor-profile.dto';
import { SaveVendorProfileDto } from '../modules/master/vendor-profile/dto/save-vendor-profile.dto';
import { CreateOrderDto } from '../modules/public/orders/dto/create-order.dto';
import { CreateVendorProductReviewDto } from '../modules/public/vendor-product-reviews/dto/create-vendor-product-review.dto';
import { LoginDto } from '../modules/master/auth/dto/login.dto';
import { ChangePasswordDto } from '../modules/master/auth/dto/change-password.dto';
import { CreateUserDto } from '../modules/master/users/dto/create-user.dto';
import { UpdateUserDto } from '../modules/master/users/dto/update-user.dto';

type Ctor = new () => object;

const errorsFor = (cls: Ctor, plain: Record<string, unknown>) =>
  validateSync(plainToInstance(cls, plain), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('M10 — pageSize dibatasi 100 di semua DTO list', () => {
  const dtos: [string, Ctor][] = [
    ['attachment', FindAllAttachmentDto],
    ['bank-account', FindAllBankAccountDto],
    ['contact', FindAllContactDto],
    ['customer-profile', FindAllCustomerProfileDto],
    ['role', FindAllRoleDto],
    ['user-roles', FindAllUserRolesDto],
    ['users', FindAllUsersDto],
    ['vendor-product', FindAllVendorProductDto],
    ['vendor-profile', FindAllVendorProfileDto],
    ['verification-document', FindAllVerificationDocumentDto],
    ['wedding-task', FindAllWeddingTaskDto],
    ['notification', FindAllNotificationDto],
    ['order-message', FindAllOrderMessageDto],
    ['order-payment', FindAllOrderPaymentDto],
    ['order', FindAllOrderDto],
    ['vendor-product-review', FindAllVendorProductReviewDto],
  ];

  it.each(dtos)(
    '%s: pageSize 100 diterima, 101 dan 100000 ditolak',
    (_name, cls) => {
      expect(errorsFor(cls, { pageSize: '100' })).toHaveLength(0);
      expect(
        errorsFor(cls, { pageSize: '101' }).map((e) => e.property),
      ).toContain('pageSize');
      expect(
        errorsFor(cls, { pageSize: '100000' }).map((e) => e.property),
      ).toContain('pageSize');
    },
  );

  it('parameter: batas 1000 (dibaca semua user, tabel kecil; mobile admin memakai 1000)', () => {
    expect(errorsFor(FindAllParameterDto, { pageSize: '1000' })).toHaveLength(
      0,
    );
    expect(
      errorsFor(FindAllParameterDto, { pageSize: '1001' }).map(
        (e) => e.property,
      ),
    ).toContain('pageSize');
  });
});

describe('L4 — batas panjang string & URL logo', () => {
  const baseCustomer = {
    fullname: 'Jane',
    email: 'jane@example.com',
    phoneNumber: '0811',
    password: 'iv:cipher',
    confirmPassword: 'iv:cipher',
    acceptedTerms: true,
    termsVersionId: 1,
  };

  it('register customer: nilai wajar lolos, fullname 10.000 karakter ditolak', () => {
    expect(errorsFor(RegisterCustomerDto, baseCustomer)).toHaveLength(0);
    expect(
      errorsFor(RegisterCustomerDto, {
        ...baseCustomer,
        fullname: 'a'.repeat(10_000),
      }).map((e) => e.property),
    ).toContain('fullname');
  });

  it('register customer: email, nomor HP, dan password dibatasi', () => {
    const props = errorsFor(RegisterCustomerDto, {
      ...baseCustomer,
      email: `${'a'.repeat(300)}@example.com`,
      phoneNumber: '1'.repeat(30),
      password: 'x'.repeat(5000),
    }).map((e) => e.property);
    expect(props).toEqual(
      expect.arrayContaining(['email', 'phoneNumber', 'password']),
    );
  });

  it('register vendor: field bisnis dibatasi', () => {
    const props = errorsFor(RegisterVendorDto, {
      ownerName: 'o'.repeat(200),
      businessName: 'b'.repeat(200),
      email: 'v@example.com',
      businessPhone: '1'.repeat(30),
      businessAddress: 'a'.repeat(1000),
      password: 'iv:cipher',
      confirmPassword: 'iv:cipher',
      acceptedTerms: true,
      termsVersionId: 1,
    }).map((e) => e.property);
    expect(props).toEqual(
      expect.arrayContaining([
        'ownerName',
        'businessName',
        'businessPhone',
        'businessAddress',
      ]),
    );
  });

  it('login & change-password: panjang input dibatasi', () => {
    expect(
      errorsFor(LoginDto, {
        email: 'a@b.co',
        password: 'x'.repeat(10_000),
      }).map((e) => e.property),
    ).toContain('password');
    expect(
      errorsFor(ChangePasswordDto, {
        resetToken: 't'.repeat(5000),
        newPassword: 'x',
        confirmNewPassword: 'x',
      }).map((e) => e.property),
    ).toContain('resetToken');
  });

  it('ChangePasswordDto tidak lagi menerima email (identitas dari resetToken)', () => {
    const errors = errorsFor(ChangePasswordDto, {
      email: 'jane@example.com',
      resetToken: 't',
      newPassword: 'x',
      confirmNewPassword: 'x',
    });
    expect(errors.map((e) => e.property)).toContain('email');
  });

  it('order: notes & lokasi acara dibatasi', () => {
    const props = errorsFor(CreateOrderDto, {
      vendorProductId: 1,
      eventDate: '2030-01-01',
      eventLocation: 'l'.repeat(2000),
      notes: 'n'.repeat(10_000),
    } as any).map((e) => e.property);
    expect(props).toEqual(expect.arrayContaining(['eventLocation', 'notes']));
  });

  it('review: komentar dibatasi', () => {
    expect(
      errorsFor(CreateVendorProductReviewDto, {
        orderId: 1,
        rating: 5,
        comment: 'c'.repeat(5000),
      } as any).map((e) => e.property),
    ).toContain('comment');
  });

  describe.each([
    ['create', CreateVendorProfileDto, { userId: 1 }],
    ['update', UpdateVendorProfileDto, {}],
    ['save', SaveVendorProfileDto, { userId: 1 }],
  ] as [string, Ctor, Record<string, unknown>][])(
    'logoUrl vendor profile (%s)',
    (_n, cls, base) => {
      it.each([
        'javascript:alert(1)',
        'data:text/html;base64,AAAA',
        'http://insecure.example.com/x.png',
        '/relatif.png',
        'ftp://x.example.com/a.png',
      ])('menolak skema non-https: %s', (logoUrl) => {
        expect(
          errorsFor(cls, { ...base, logoUrl }).map((e) => e.property),
        ).toContain('logoUrl');
      });

      it('menerima URL https', () => {
        expect(
          errorsFor(cls, {
            ...base,
            logoUrl: 'https://cdn.example.com/logo.png',
          }),
        ).toHaveLength(0);
      });

      it('deskripsi 100.000 karakter ditolak', () => {
        expect(
          errorsFor(cls, { ...base, description: 'd'.repeat(100_000) }).map(
            (e) => e.property,
          ),
        ).toContain('description');
      });
    },
  );
});

describe('H3 — kebijakan password di DTO user', () => {
  it('CreateUserDto: password minimal 8 dan maksimal 72', () => {
    const dto = { fullname: 'A', email: 'a@b.co' };
    expect(
      errorsFor(CreateUserDto, { ...dto, password: 'Ab1!' }).map(
        (e) => e.property,
      ),
    ).toContain('password');
    expect(
      errorsFor(CreateUserDto, { ...dto, password: 'Ab1!'.repeat(30) }).map(
        (e) => e.property,
      ),
    ).toContain('password');
    expect(
      errorsFor(CreateUserDto, { ...dto, password: 'Passw0rd!x' }),
    ).toHaveLength(0);
  });

  it('UpdateUserDto: password minimal 8', () => {
    expect(
      errorsFor(UpdateUserDto, { password: 'abc' }).map((e) => e.property),
    ).toContain('password');
  });
});
