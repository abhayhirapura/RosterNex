import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';

async function main() {
  try {
    await connectDb();
    console.log('[rosternex] connected to MongoDB');
    const app = createApp();
    app.listen(env.port, '0.0.0.0', () => {
      console.log(`[rosternex] API listening on 0.0.0.0:${env.port}`);
    });
  } catch (err) {
    console.error('[rosternex] failed to start', err);
    process.exit(1);
  }
}

main();
