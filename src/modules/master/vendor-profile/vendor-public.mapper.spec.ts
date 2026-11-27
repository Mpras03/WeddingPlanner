import { toPublicVendor } from './vendor-public.mapper';

describe('toPublicVendor (H4)', () => {
  const vendor: any = {
    id: 1,
    businessName: 'Wika Photography',
    description: 'Fotografer',
    city: 'Jakarta',
    province: 'DKI Jakarta',
    serviceArea: 'Jabodetabek',
    categories: 'Photography,MC',
    isVerified: true,
    logoUrl: 'https://cdn.example.com/logo.png',
    // data privat yang TIDAK boleh keluar
    ownerName: 'Pemilik',
    businessEmail: 'privat@example.com',
    businessPhone: '0811-privat',
    businessAddress: 'Jl. Rahasia',
    latitude: -6.1,
    longitude: 106.8,
    rejectReason: 'alasan',
    status: 3,
    active: true,
    user: { id: 3, email: 'owner@example.com', passwordHash: 'x' },
  };

  it('hanya mengembalikan field publik (sama dengan getStore)', () => {
    expect(toPublicVendor(vendor)).toEqual({
      id: 1,
      businessName: 'Wika Photography',
      description: 'Fotografer',
      city: 'Jakarta',
      province: 'DKI Jakarta',
      serviceArea: 'Jabodetabek',
      categories: ['Photography', 'MC'],
      isVerified: true,
      logoUrl: 'https://cdn.example.com/logo.png',
    });
  });

  it('tidak membawa email, telepon, alamat, koordinat, rejectReason, maupun user', () => {
    const text = JSON.stringify(toPublicVendor(vendor));
    for (const secret of [
      'privat@example.com',
      '0811-privat',
      'Jl. Rahasia',
      '106.8',
      'alasan',
      'owner@example.com',
      'passwordHash',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('categories kosong -> array kosong; vendor null -> null', () => {
    expect(toPublicVendor({ ...vendor, categories: null })?.categories).toEqual(
      [],
    );
    expect(toPublicVendor(null)).toBeNull();
    expect(toPublicVendor(undefined)).toBeNull();
  });
});
