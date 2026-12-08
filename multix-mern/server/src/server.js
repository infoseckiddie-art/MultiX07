import env from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import logger from './config/logger.js';
import { createApp } from './app.js';

async function start() {
  await connectDb();
  try {
    const { Release } = await import('./models/Release.js');
    const { defaultOsForPlatform } = await import('./utils/releaseStorage.js');
    await Release.updateMany(
      { storageType: { $exists: false } },
      { $set: { storageType: 'external', installerType: 'msi', platform: 'windows', status: 'published' } }
    );
    const mislabeledOs = await Release.find({
      platform: { $ne: 'windows' },
      os: 'Windows 10 / 11',
    }).select('platform');
    for (const item of mislabeledOs) {
      await Release.updateOne(
        { _id: item._id },
        { $set: { os: defaultOsForPlatform(item.platform) } }
      );
    }
  } catch {
    // ignore migration errors
  }
  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'MultiX API listening');
  });

  const shutdown = async (signal) => {
    logger.info({ signal }, 'Shutting down');
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((error) => {
  logger.error({ err: error }, 'Failed to start server');
  process.exit(1);
});
