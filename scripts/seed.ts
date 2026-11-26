import { env } from '../src/config/env';
import { createHmac } from 'node:crypto';
import { prisma } from '../src/db/prisma';

interface SeedKeyConfig {
  rawKey: string;
  name: string;
  dailyRequestLimit: number;
  rateLimitPerMin: number;
}

const DEV_KEYS: SeedKeyConfig[] = [
  {
    rawKey: 'gw_test_standard_key_0000000000000001',
    name: 'dev-standard-key',
    dailyRequestLimit: 100,
    rateLimitPerMin: 20,
  },
  {
    rawKey: 'gw_test_lowbudget_key_000000000000002',
    name: 'dev-low-budget-key',
    dailyRequestLimit: 2,
    rateLimitPerMin: 10,
  },
];

function hashApiKey(rawKey: string): string {
  return createHmac('sha256', env.API_KEY_PEPPER)
    .update(rawKey)
    .digest('hex');
}

async function main(): Promise<void> {
  console.log('Seeding development virtual API keys...');

  for (const keyConfig of DEV_KEYS) {
    const keyHash = hashApiKey(keyConfig.rawKey);
    const keyPrefix = keyConfig.rawKey.slice(0, 12);

    const record = await prisma.virtualApiKey.upsert({
      where: { keyHash },
      update: {
        name: keyConfig.name,
        keyPrefix,
        isActive: true,
        dailyRequestLimit: keyConfig.dailyRequestLimit,
        rateLimitPerMin: keyConfig.rateLimitPerMin,
      },
      create: {
        name: keyConfig.name,
        keyPrefix,
        keyHash,
        isActive: true,
        dailyRequestLimit: keyConfig.dailyRequestLimit,
        rateLimitPerMin: keyConfig.rateLimitPerMin,
      },
    });

    console.log(
      `  - ${record.name} (id: ${record.id}, prefix: ${record.keyPrefix}) -> rawKey: ${keyConfig.rawKey}`
    );
  }

  console.log('Seed completed.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
