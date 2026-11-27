import { CryptographyController } from './cryptography.controller';

describe('CryptographyController', () => {
  const passwordService = {
    encryptTransport: jest.fn().mockReturnValue('iv:cipher'),
  };
  const controller = new CryptographyController(passwordService as any);

  it('encrypt membungkus password lewat PasswordService', () => {
    expect(controller.encrypt({ plainText: 'rahasia' })).toEqual({
      cipherText: 'iv:cipher',
    });
    expect(passwordService.encryptTransport).toHaveBeenCalledWith('rahasia');
  });

  it('C1: tidak ada endpoint decrypt di controller (password tidak bisa dibuka lewat API)', () => {
    expect((controller as any).decrypt).toBeUndefined();
    const routes = Object.getOwnPropertyNames(CryptographyController.prototype);
    expect(routes).not.toContain('decrypt');
  });
});
