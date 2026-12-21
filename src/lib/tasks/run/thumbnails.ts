import { bytes } from '@/lib/bytes';
import { datasource } from '@/lib/datasource';
import { db } from '@/lib/db';
import { lockFiles } from '@/lib/db/models/file';
import { files, thumbnails } from '@/lib/db/schema';
import { isThumbnail } from '@/lib/fs';
import { log } from '@/lib/logger';
import { TimedCache } from '@/lib/timedCache';
import type { ThumbnailSource, ThumbnailWorkerMessage, ThumbnailWorkerRequest } from '@/offload/thumbnails';
import { and, eq, gt, like, notInArray } from 'drizzle-orm';
import type { Worker } from 'worker_threads';
import { IntervalTask, WorkerTask } from '..';

const hour = 60 * 60 * 1000;
const failures = new TimedCache<string, { attempts: number; retryAt: number }>(7 * 24 * hour);
const pending = new WeakMap<Worker, Set<string>>();

export function thumbnailWorker(id: string) {
  const logger = log('tasks').c(id);

  return async function (this: Worker, message: ThumbnailWorkerMessage) {
    const { source } = message;
    let published = false;
    try {
      if (message.type === 'failed') throw new Error(message.error);
      if (isThumbnail(source.name)) return;

      const { path, size } = message;
      const record = await db.transaction(async (tx) => {
        await lockFiles(tx);

        const [file] = await tx
          .select({ id: files.id })
          .from(files)
          .where(
            and(eq(files.id, source.id), eq(files.name, source.name), eq(files.updatedAt, source.updatedAt)),
          )
          .limit(1);
        if (!file) return null;
        if (!(await datasource.size(path))) throw new Error('generated thumbnail is missing');

        const [record] = await tx
          .insert(thumbnails)
          .values({ fileId: source.id, path })
          .onConflictDoUpdate({
            target: thumbnails.fileId,
            set: { path, createdAt: new Date() },
          })
          .returning({ id: thumbnails.id });
        if (!record) throw new Error('Thumbnail upsert did not return a row');

        return record;
      });
      if (!record) {
        logger.debug('file changed during thumbnail generation, skipping', { id: source.id });
        return;
      }

      published = true;
      failures.delete(source.id);
      logger.info('generated thumbnail', { id: record.id, fileId: source.id, size: bytes(size) });
    } catch (error) {
      const attempts = (failures.get(source.id)?.attempts ?? 0) + 1;
      const retryAt = Date.now() + Math.min(24, 2 ** (attempts - 1)) * hour;
      failures.set(source.id, { attempts, retryAt });
      logger.error('failed to generate thumbnail', {
        fileId: source.id,
        err: error instanceof Error ? error.message : String(error),
        attempts,
        retryAt: new Date(retryAt),
      });
    } finally {
      pending.get(this)?.delete(source.id);
      if (!published && message.type === 'generated')
        await datasource.delete(message.path).catch((error) => {
          logger.warn('failed to remove unpublished thumbnail', { path: message.path, error });
        });
    }
  };
}

export function runThumbnailWorkers(workers: WorkerTask[], sources: ThumbnailSource[], rerun = false) {
  if (!workers.length || !sources.length) return;

  const batches = workers.map((task) => {
    const worker = task.worker!;
    const ids = pending.get(worker) ?? new Set<string>();
    pending.set(worker, ids);
    return { worker, ids, data: [] as ThumbnailSource[] };
  });
  let workerIndex = 0;
  for (const file of sources) {
    if (isThumbnail(file.name) || !file.type.startsWith('video/') || file.size === 0) continue;
    if (!rerun && (failures.get(file.id)?.retryAt ?? 0) > Date.now()) continue;
    if (batches.some(({ ids }) => ids.has(file.id))) continue;

    const { id, name, type, size, updatedAt } = file;
    const batch = batches[workerIndex];
    batch.ids.add(id);
    batch.data.push({ id, name, type, size, updatedAt });
    workerIndex = (workerIndex + 1) % workers.length;
  }

  for (const { worker, ids, data } of batches) {
    if (!data.length) continue;
    try {
      worker.postMessage({ type: 0, data } satisfies ThumbnailWorkerRequest);
    } catch (error) {
      for (const file of data) ids.delete(file.id);
      log('tasks').error('failed to schedule thumbnails', { error: String(error) });
    }
  }
}

export default function thumbnailsTask() {
  return async function (this: IntervalTask, rerun = false) {
    const thumbnailWorkers = this.tasks.workersBy('thumbnail');
    if (!thumbnailWorkers.length) return;

    if (rerun) this.logger.debug('regenerating thumbnails for all videos');

    const thumbnailNeeded = await db
      .select({
        id: files.id,
        name: files.name,
        type: files.type,
        size: files.size,
        updatedAt: files.updatedAt,
      })
      .from(files)
      .where(
        and(
          like(files.type, 'video/%'),
          gt(files.size, 0),
          !rerun
            ? notInArray(files.id, db.select({ fileId: thumbnails.fileId }).from(thumbnails))
            : undefined,
        ),
      );

    this.logger.debug(`found ${thumbnailNeeded.length} files that need thumbnails`);

    runThumbnailWorkers(thumbnailWorkers, thumbnailNeeded, rerun);
  };
}
