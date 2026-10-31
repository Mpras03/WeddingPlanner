import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { RegisterService } from './register.service';
import { RegisterCustomerDto } from './dto/register-customer.dto';
import { RegisterVendorDto } from './dto/register-vendor.dto';
import { ResponseMessage } from '../../../common/response/decorators/response-message.decorator';
import { ApiRegisterCustomer, ApiRegisterVendor } from './decorators/register-swagger.decorator';
import { getRequestMeta } from '../terms/request-meta';

@ApiTags('Register')
@Controller('register')
export class RegisterController {

  constructor(
    private readonly registerService: RegisterService,
  ) {}

  @Post('customer')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage("Success Register Customer")
  @ApiRegisterCustomer()
  registerCustomer(
    @Body() dto: RegisterCustomerDto,
    @Req() request: Request,
  ) {
    return this.registerService.registerCustomer(dto, getRequestMeta(request));
  }

  @Post('vendor')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage("Success Register Vendor")
  @ApiRegisterVendor()
  registerVendor(
    @Body() dto: RegisterVendorDto,
    @Req() request: Request,
  ) {
    return this.registerService.registerVendor(dto, getRequestMeta(request));
  }

}
