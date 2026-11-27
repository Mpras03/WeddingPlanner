// Swagger hanya aktif di luar production, kecuali SWAGGER_ENABLED=true (paksa aktif) / false (paksa mati).
export function isSwaggerEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.SWAGGER_ENABLED === 'true') {
    return true;
  }
  if (env.SWAGGER_ENABLED === 'false') {
    return false;
  }
  return env.NODE_ENV !== 'production';
}
