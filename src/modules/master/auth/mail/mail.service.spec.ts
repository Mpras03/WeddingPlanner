import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OtpPurpose } from '../otp/otp-purpose.enum';

const sendMock = jest.fn();
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ emails: { send: sendMock } })),
}));

import { MailService } from './mail.service';

describe('MailService', () => {
  const service = new MailService(
    new ConfigService({ RESEND_API_KEY: 're_test' }),
  );

  afterEach(() => {
    jest.restoreAllMocks();
    sendMock.mockReset();
  });

  it('L1: saat pengiriman gagal, kode OTP TIDAK ditulis ke log', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    sendMock.mockRejectedValue(new Error('network down'));

    await service.sendOtpEmail(
      'jane@example.com',
      '987654',
      OtpPurpose.REGISTER,
    );

    expect(warn).toHaveBeenCalledTimes(1);
    const logged = String(warn.mock.calls[0][0]);
    expect(logged).not.toContain('987654');
    expect(logged).toContain('network down');
  });

  it('error API Resend ({ error }) juga tidak membocorkan kode ke log', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    sendMock.mockResolvedValue({
      error: { name: 'validation_error', message: 'domain salah' },
    });

    await service.sendOtpEmail(
      'jane@example.com',
      '123123',
      OtpPurpose.FORGOT_PASSWORD,
    );

    expect(String(warn.mock.calls[0][0])).not.toContain('123123');
  });

  it('kode OTP tetap dikirim di body email', async () => {
    sendMock.mockResolvedValue({ error: null });
    await service.sendOtpEmail(
      'jane@example.com',
      '555666',
      OtpPurpose.REGISTER,
    );
    expect(sendMock.mock.calls[0][0].html).toContain('555666');
  });
});
