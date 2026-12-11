import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      'postgresql://adapterlab:adapterlab@127.0.0.1:15432/adapterlab',
  },
  strict: true,
  verbose: true,
});
