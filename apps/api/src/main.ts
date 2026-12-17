import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ['log', 'error', 'warn', 'debug'] });

  const corsOptions: CorsOptions = {
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      const allowedOrigins = [
        'http://localhost:3000',
        'http://localhost:3001',
        'https://gestao-kaizen.up.railway.app',
        ...(process.env.CORS_ORIGINS?.split(',') || []),
      ];

      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  };

  app.enableCors(corsOptions);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.setGlobalPrefix('api');

  const config = new DocumentBuilder()
    .setTitle('Gestão Kaizen API')
    .setDescription('API para gestão de estoque multi-tenant')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const rawPort = process.env.PORT ?? process.env.API_PORT;
  const parsedPort = rawPort ? Number(rawPort) : NaN;
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3001;

  const host = process.env.API_HOST || '0.0.0.0';
  await app.listen(port, host);
  console.log(`API running on http://${host}:${port}`);
  console.log(`Swagger docs at http://0.0.0.0:${port}/api/docs`);
}

bootstrap().catch((err) => {
  console.error('FATAL: Bootstrap failed', err);
  process.exit(1);
});
