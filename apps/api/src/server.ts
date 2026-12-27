import mongoose from 'mongoose';
import { createApp } from './app';
import { JOBS } from './jobs';
import { startWorker } from './jobs/runner';
import { startProcess } from './start';

const { deps, logger, files } = await startProcess();
const app = createApp(deps, logger, files);
const { PORT, RUN_JOBS } = deps.config;
const server = app.listen(PORT, () => logger.info({ port: PORT }, 'API is running'));
// Small installations have one process for everything. Larger ones run the worker by itself.
const worker = RUN_JOBS ? startWorker(JOBS, deps, logger) : undefined;

function stop(): void {
  server.close(() => {
    void (worker?.stop() ?? Promise.resolve()).then(() => mongoose.disconnect()).then(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
