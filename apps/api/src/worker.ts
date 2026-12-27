import mongoose from 'mongoose';
import { JOBS } from './jobs';
import { startWorker } from './jobs/runner';
import { startProcess } from './start';

const { deps, logger } = await startProcess();
const worker = startWorker(JOBS, deps, logger);
logger.info({ jobs: JOBS.map((job) => job.name) }, 'Worker is running');

const stop = () => void worker.stop().then(() => mongoose.disconnect());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
