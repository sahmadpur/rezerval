import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { loadConfig } from './core/config';

async function bootstrap() {
  // Fail fast: validate the environment before anything else boots.
  const config = loadConfig();

  const app = await NestFactory.create(AppModule);

  // The web app calls this API cross-origin directly from the browser
  // (`apps/web/src/lib/api.ts`'s client-side `apiFetch`, with
  // `credentials: "include"` so the `rezerval_session` cookie rides
  // along) -- without this, every such call fails the CORS preflight and
  // the browser never even sends it. `WEB_ORIGIN` exists in `EnvConfig`
  // specifically for this (see its `.env.example` comment) but was never
  // wired up until now. `credentials: true` is required for the
  // session cookie to be included/accepted; that in turn requires an
  // explicit origin (not `*`, which the CORS spec forbids combining with
  // credentials).
  app.enableCors({ origin: config.WEB_ORIGIN, credentials: true });

  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  await app.listen(config.API_PORT);
}
void bootstrap();
