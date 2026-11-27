import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type, plainToInstance } from 'class-transformer';
import type { ClassConstructor } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  ValidateNested,
} from 'class-validator';

// Body dikirim sebagai multipart/form-data (karena ada file upload), jadi field
// array/object dikirim sebagai JSON string oleh frontend lalu di-parse di sini
// sebelum divalidasi sebagai nested DTO.
function parseIfJsonString({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

// Field nested yang dikirim sebagai JSON string di multipart: hasil JSON.parse masih plain object,
// dan @Type tidak dijalankan ulang setelah @Transform — jadi item dikonversi ke instance DTO di sini
// supaya ValidationPipe (whitelist) mengenali properti & validasinya.
export function parseJsonAs<T>(cls: ClassConstructor<T>) {
  return ({ value }: { value: unknown }): unknown => {
    const parsed = parseIfJsonString({ value });
    const toInstance = (item: unknown) =>
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? plainToInstance(cls, item)
        : item;
    return Array.isArray(parsed) ? parsed.map(toInstance) : toInstance(parsed);
  };
}

// Diexport supaya bisa dipakai ulang di UpdateVendorProfileDto tanpa duplikasi rule validasi.
export class VendorContactItemDto {
  @ApiProperty({ example: 'WhatsApp' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  contactType: string;

  @ApiProperty({ example: '6281234567890' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  contactValue: string;
}

export class VendorBankAccountItemDto {
  @ApiProperty({ example: 'BCA' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  bankName: string;

  @ApiProperty({ example: '1234567890' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  accountNumber: string;

  @ApiProperty({ example: 'John Doe' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accountHolderName: string;
}

export class VendorVerificationDocumentItemDto {
  @ApiProperty({ example: 'NIB' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  documentType: string;

  @ApiPropertyOptional({ example: '1234567890123' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  documentNumber?: string;
}

export class SaveVendorProfileDto {
  @ApiProperty({
    description: 'Id user pemilik vendor profile ini',
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  @IsNotEmpty()
  userId: number;

  @ApiPropertyOptional({ example: 'Kencana Wedding Organizer' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  businessName?: string;

  @ApiPropertyOptional({ example: 'John Doe' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  ownerName?: string;

  @ApiPropertyOptional({ example: 'business@kencana-wo.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(100)
  businessEmail?: string;

  @ApiPropertyOptional({ example: '081234567890' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  businessPhone?: string;

  @ApiPropertyOptional({ example: 'Jl. Sudirman No. 45' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  businessAddress?: string;

  @ApiPropertyOptional({ example: 'Jakarta' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ example: 'DKI Jakarta' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  province?: string;

  @ApiPropertyOptional({ example: -6.2088 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  latitude?: number;

  @ApiPropertyOptional({ example: 106.8456 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional({
    example: 'Vendor spesialis dekorasi dan katering pernikahan',
  })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ example: 'Jabodetabek' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  serviceArea?: string;

  @ApiPropertyOptional({
    description: 'URL logo bisnis (kolom logoUrl yang sudah ada sejak awal)',
    example: 'https://cdn.example.com/logo/kencana-wo.jpg',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  logoUrl?: string;

  @ApiPropertyOptional({
    description:
      'Kategori vendor yang dipilih, disimpan sebagai comma-separated string',
    example: ['Catering', 'Wedding Organizer', 'Decoration'],
    type: [String],
  })
  @IsOptional()
  @Transform(parseIfJsonString)
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(50)
  @MaxLength(100, { each: true })
  categories?: string[];

  @ApiPropertyOptional({
    description:
      'Daftar kontak bisnis (dikirim sebagai JSON string di form-data). Mengganti seluruh kontak yang ada. Kalau field ini TIDAK dikirim, kontak yang tersimpan tidak diubah; kirim [] untuk menghapus semua kontak.',
    type: [VendorContactItemDto],
  })
  @IsOptional()
  @Transform(parseJsonAs(VendorContactItemDto))
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VendorContactItemDto)
  contacts?: VendorContactItemDto[];

  @ApiPropertyOptional({
    description:
      'Rekening pencairan utama (API saat ini hanya mendukung satu rekening utama)',
    type: VendorBankAccountItemDto,
  })
  @IsOptional()
  @Transform(parseJsonAs(VendorBankAccountItemDto))
  @ValidateNested()
  @Type(() => VendorBankAccountItemDto)
  bankAccount?: VendorBankAccountItemDto;

  @ApiPropertyOptional({
    description:
      'Daftar dokumen verifikasi yang dikirim (dikirim sebagai JSON string di form-data)',
    type: [VendorVerificationDocumentItemDto],
  })
  @IsOptional()
  @Transform(parseJsonAs(VendorVerificationDocumentItemDto))
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VendorVerificationDocumentItemDto)
  @ArrayMaxSize(20)
  verificationDocuments?: VendorVerificationDocumentItemDto[];

  @ApiPropertyOptional({
    description:
      'Hapus semua gambar portofolio yang ada tanpa menggantinya dengan gambar baru. Diabaikan kalau portfolioImages turut dikirim (upload baru selalu menggantikan semua yang lama).',
    example: false,
  })
  @IsOptional()
  @Transform(parseIfJsonString)
  @IsBoolean()
  removePortfolioImages?: boolean;

  @ApiPropertyOptional({
    description:
      'Mode ganti sebagian portofolio (JSON array id attachment, mis. ["12","15"]). Kalau dikirim: foto portofolio lama yang id-nya TIDAK ada di daftar ini dihapus, foto yang ada di daftar dipertahankan, dan portfolioImages baru DITAMBAHKAN (bukan mengganti semua). Kalau tidak dikirim, perilaku lama berlaku (upload baru mengganti semua).',
    type: [String],
    example: ['12', '15'],
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    const parsed = parseIfJsonString({ value });
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : parsed;
  })
  @IsArray()
  @IsString({ each: true })
  keepPortfolioAttachmentIds?: string[];
}
