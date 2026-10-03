import { HttpStatus } from '@nestjs/common';
import {
  AppErrorCode,
  AppException,
  appBadRequest,
  appConflict,
  appForbidden,
  appNotFound,
} from './app-error';

describe('AppException helpers', () => {
  it('membentuk body { statusCode, error, message, code } dengan status HTTP yang benar', () => {
    const error = appConflict(AppErrorCode.DATE_FULL, 'Tanggal sudah penuh');

    expect(error).toBeInstanceOf(AppException);
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.getResponse()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Tanggal sudah penuh',
      code: 'DATE_FULL',
    });
  });

  it('appForbidden default memakai code FORBIDDEN_RESOURCE', () => {
    const error = appForbidden();
    expect(error.getStatus()).toBe(403);
    expect(error.getResponse()).toMatchObject({
      statusCode: 403,
      error: 'Forbidden',
      code: AppErrorCode.FORBIDDEN_RESOURCE,
    });
  });

  it('appBadRequest & appNotFound memakai status 400 & 404', () => {
    expect(appBadRequest(AppErrorCode.PAST_DATE, 'x').getStatus()).toBe(400);
    expect(
      appNotFound(AppErrorCode.STORE_UNAVAILABLE, 'x').getResponse(),
    ).toMatchObject({
      statusCode: 404,
      error: 'Not Found',
      code: 'STORE_UNAVAILABLE',
    });
  });
});
