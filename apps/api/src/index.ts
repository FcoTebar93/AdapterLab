import { buildApp } from './app.js';
import { loadConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await buildApp({
    config,
    logger: {
      level: config.logLevel,
    },
  });

  try {
    await app.listen({ host: config.host, port: config.port });
    app.log.info(
      { host: config.host, port: config.port, dataDir: config.dataDir },
      'AdapterLab API listening',
    );
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

void main();
