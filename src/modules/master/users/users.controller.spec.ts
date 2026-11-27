import { UsersController } from './users.controller';

function build(isAdmin: boolean, currentEmail = 'jane@example.com') {
  const usersService = {
    update: jest.fn().mockResolvedValue({ id: 4 }),
    findOne: jest.fn().mockResolvedValue({ id: 4, email: currentEmail }),
  };
  const callerContextService = {
    assertSelfOrAdmin: jest.fn().mockResolvedValue({ isAdmin }),
  };
  const controller = new UsersController(
    usersService as any,
    callerContextService as any,
  );
  const request = { user: { userId: 4 } } as any;
  return { controller, usersService, request };
}

describe('UsersController.update (H3)', () => {
  it('non-admin tidak boleh mengirim password', async () => {
    const { controller, usersService, request } = build(false);
    await expect(
      controller.update(4, { password: 'Curian123!' } as any, request),
    ).rejects.toMatchObject({ response: { statusCode: 403 } });
    expect(usersService.update).not.toHaveBeenCalled();
  });

  it('non-admin tidak boleh mengganti email', async () => {
    const { controller, usersService, request } = build(false);
    await expect(
      controller.update(4, { email: 'penyerang@example.com' } as any, request),
    ).rejects.toMatchObject({ response: { statusCode: 403 } });
    expect(usersService.update).not.toHaveBeenCalled();
  });

  it('non-admin mengirim email yang sama dengan miliknya (tanpa perubahan) diterima', async () => {
    const { controller, usersService, request } = build(false);
    await controller.update(
      4,
      { email: 'JANE@example.com', fullname: 'Jane' },
      request,
    );
    expect(usersService.update).toHaveBeenCalled();
  });

  it('non-admin tetap boleh mengubah profil dasarnya', async () => {
    const { controller, usersService, request } = build(false);
    await controller.update(4, { fullname: 'Baru' }, request);
    expect(usersService.update).toHaveBeenCalledWith(4, { fullname: 'Baru' });
  });

  it('non-admin tidak boleh mengubah status aktif', async () => {
    const { controller, request } = build(false);
    await expect(
      controller.update(4, { active: true } as any, request),
    ).rejects.toMatchObject({ response: { statusCode: 403 } });
  });

  it('admin boleh mengganti password dan email', async () => {
    const { controller, usersService, request } = build(true);
    await controller.update(
      4,
      { password: 'Baru12345!', email: 'baru@example.com' },
      request,
    );
    expect(usersService.update).toHaveBeenCalled();
  });
});
