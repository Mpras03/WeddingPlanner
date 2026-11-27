import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiBody,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { EncryptDataDto } from '../dto/encrypt-data.dto';

export function ApiEncryptData() {
  return applyDecorators(
    ApiOperation({
      summary: 'Encrypt Data',
      description:
        'Membungkus password menjadi cipherText untuk dikirim ke login/register/change-password. Endpoint decrypt sengaja tidak disediakan. Dibatasi rate limit.',
    }),
    ApiBody({
      type: EncryptDataDto,
      examples: {
        example1: {
          summary: 'Contoh request encrypt',
          value: { plainText: 'MySecretPassword123' },
        },
      },
    }),
    ApiOkResponse({
      description: 'Data berhasil dienkripsi',
      schema: {
        example: {
          statusCode: 200,
          message: 'Success Encrypt Data',
          data: {
            cipherText: 'gk2mQY3f8h1sJd0aB9xLZQ==:8sM3nQpV1cKzT7hD2wRfXg==',
          },
        },
      },
    }),
    ApiBadRequestResponse({ description: 'Input tidak valid' }),
    ApiTooManyRequestsResponse({
      description: 'Terlalu banyak permintaan, coba lagi nanti',
    }),
  );
}
