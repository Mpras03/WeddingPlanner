import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PasswordService } from './password.service';
import { EncryptDataDto } from './dto/encrypt-data.dto';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import { ApiEncryptData } from './decorators/cryptography-swagger.decorator';
import { StrictThrottle } from '../../../common/throttler/strict-throttle.decorator';

// Sengaja TIDAK ada endpoint decrypt: cipherText password tidak boleh bisa dibuka lewat API publik.
@ApiTags('Cryptography')
@Controller('cryptography')
export class CryptographyController {
  constructor(private readonly passwordService: PasswordService) {}

  @Post('encrypt')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Success Encrypt Data')
  @StrictThrottle(30, 60_000)
  @ApiEncryptData()
  encrypt(@Body() dto: EncryptDataDto) {
    const cipherText = this.passwordService.encryptTransport(dto.plainText);
    return { cipherText };
  }
}
