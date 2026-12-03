import { connectDb, disconnectDb } from '../config/db.js';
import logger from '../config/logger.js';
import { allModels } from '../models/index.js';

async function run() {
  const connection = await connectDb();
  logger.info({ db: connection.name }, 'Ensuring MongoDB indexes');

  await Promise.all(allModels.map((model) => model.createIndexes()));

  logger.info('Indexes ensured');
  await disconnectDb();
}

run().catch(async (error) => {
  logger.error({ err: error }, 'Index creation failed');
  await disconnectDb().catch(() => {});
  process.exit(1);
});
