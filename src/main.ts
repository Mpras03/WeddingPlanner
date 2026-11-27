import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ClassSerializerInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ResponseInterceptor } from './common/response/interceptor/response.interceptor';
import { configureSecurity } from './common/http/security-setup';
import { isSwaggerEnabled } from './common/http/swagger-flag';

// Paksa timezone proses Node ke WIB agar new Date() (created_at, expired_at, dll)
// konsisten di semua environment, tidak tergantung timezone OS/container server (yang seringkali default UTC).
process.env.TZ = process.env.TZ ?? 'Asia/Jakarta';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const swaggerEnabled = isSwaggerEnabled();

  // trust proxy (env TRUST_PROXY, default "loopback") + helmet. Harus sebelum rate limiter/handler membaca req.ip.
  configureSecurity(app, {
    swaggerEnabled,
    trustProxy: process.env.TRUST_PROXY,
  });

  app.useGlobalInterceptors(
    new ClassSerializerInterceptor(app.get(Reflector)),
    new ResponseInterceptor(app.get(Reflector)),
  );

  // Global Validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Swagger hanya aktif di luar production, atau bila SWAGGER_ENABLED=true.
  if (swaggerEnabled) {
    setupSwagger(app);
  }

  await app.listen(process.env.PORT ?? 3000);

  console.log(`Application is running on: ${await app.getUrl()}`);
  if (swaggerEnabled) {
    console.log(`Swagger is running on: ${await app.getUrl()}/api`);
  }
}

function setupSwagger(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Bulmar API')
    .setDescription('API Documentation Bulmar CMS')
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Masukkan JWT Token',
      },
      'JWT',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);

  // tagsSorter: 'alpha' membuat daftar module di Swagger UI terurut abjad (A-Z),
  // tanpa perlu mengubah urutan import module di AppModule atau @ApiTags per controller.
  SwaggerModule.setup('api', app, document, {
    swaggerOptions: {
      tagsSorter: 'alpha',
    },
  });
}

bootstrap();
