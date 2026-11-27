import { ValidationPipe } from '@nestjs/common';
import { UpdateVendorProfileDto } from './update-vendor-profile.dto';
import { SaveVendorProfileDto } from './save-vendor-profile.dto';

// Sama seperti ValidationPipe global di main.ts.
const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  forbidNonWhitelisted: true,
});
const validate = (metatype: unknown, value: Record<string, unknown>) =>
  pipe.transform(value, { type: 'body', metatype: metatype as never });

describe('Vendor profile DTO — field nested dari multipart (JSON string)', () => {
  it('contacts JSON string diterima & menjadi array item yang valid', async () => {
    const dto = (await validate(UpdateVendorProfileDto, {
      contacts: JSON.stringify([
        { contactType: 'WhatsApp', contactValue: '0812' },
      ]),
    })) as UpdateVendorProfileDto;
    expect(dto.contacts).toEqual([
      expect.objectContaining({
        contactType: 'WhatsApp',
        contactValue: '0812',
      }),
    ]);
  });

  it('item contacts tidak valid tetap ditolak', async () => {
    await expect(
      validate(UpdateVendorProfileDto, {
        contacts: JSON.stringify([{ contactType: '' }]),
      }),
    ).rejects.toBeDefined();
  });

  it('contacts "[]" → array kosong (hapus semua kontak secara eksplisit)', async () => {
    const dto = (await validate(UpdateVendorProfileDto, {
      contacts: '[]',
    })) as UpdateVendorProfileDto;
    expect(dto.contacts).toEqual([]);
  });

  it('bankAccount JSON string di save-draft diterima', async () => {
    const dto = (await validate(SaveVendorProfileDto, {
      userId: '3',
      bankAccount: JSON.stringify({
        bankName: 'BCA',
        accountNumber: '123',
        accountHolderName: 'Wika',
      }),
    })) as SaveVendorProfileDto;
    expect(dto.bankAccount).toEqual(
      expect.objectContaining({ bankName: 'BCA' }),
    );
  });

  it('keepPortfolioAttachmentIds menerima angka maupun string', async () => {
    const dto = (await validate(UpdateVendorProfileDto, {
      keepPortfolioAttachmentIds: '[12, "15"]',
    })) as UpdateVendorProfileDto;
    expect(dto.keepPortfolioAttachmentIds).toEqual(['12', '15']);
  });
});
