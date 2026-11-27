import { VendorProfile } from './entities/vendor-profile.entity';

// Data vendor yang boleh dilihat SIAPA PUN yang login (marketplace, daftar produk, ulasan) — sama dengan
// field di getStore(). Email/telepon/alamat lengkap/koordinat/rejectReason/user sengaja tidak ikut.
export interface PublicVendor {
  id: number;
  businessName: string;
  description: string;
  city: string;
  province: string;
  serviceArea: string;
  categories: string[];
  isVerified: boolean;
  logoUrl: string;
}

export function toPublicVendor(
  vendor: VendorProfile | null | undefined,
): PublicVendor | null {
  if (!vendor) {
    return null;
  }
  return {
    id: vendor.id,
    businessName: vendor.businessName,
    description: vendor.description,
    city: vendor.city,
    province: vendor.province,
    serviceArea: vendor.serviceArea,
    categories: vendor.categories ? vendor.categories.split(',') : [],
    isVerified: vendor.isVerified,
    logoUrl: vendor.logoUrl,
  };
}
