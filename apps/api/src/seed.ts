import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { StoreService } from './store/store.service';

async function main(): Promise<void> {
  if (process.env.PERSISTENCE !== 'prisma') {
    throw new Error('Set PERSISTENCE=prisma to seed PostgreSQL');
  }
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required');
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const store = app.get(StoreService);
    await store.reset();
    console.log('Seeded Prisma/PostgreSQL with P2 demo tenant, users and patients.');
  } finally {
    await app.close();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
