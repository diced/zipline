import { Config } from '@/lib/config/validate';
import { datasource, getDatasource } from '@/lib/datasource';
import type { files } from '@/lib/db/schema';
import { generateThumbnail } from '@/lib/ffmpeg';
import { log } from '@/lib/logger';
import { randomCharacters } from '@/lib/random';
import { createWriteStream } from 'fs';
import { readFile, rm } from 'fs/promises';
import { join } from 'path';
import { pipeline } from 'stream/promises';
import { isMainThread, parentPort, workerData } from 'worker_threads';

export type ThumbnailWorkerData = {
  id: string;
  enabled: boolean;
  config: Config;
};

export type ThumbnailSource = Pick<typeof files.$inferSelect, 'id' | 'name' | 'type' | 'size' | 'updatedAt'>;

export type ThumbnailWorkerMessage =
  | { type: 'generated'; source: ThumbnailSource; path: string; size: number }
  | { type: 'failed'; source: ThumbnailSource; error: string };

export type ThumbnailWorkerRequest = { type: 0; data: ThumbnailSource[] } | { type: 1 };

const { id, enabled, config } = workerData as ThumbnailWorkerData;

const logger = log('tasks').c(id);

if (isMainThread) {
  logger.error("thumbnail worker can't run on the main thread");
  process.exit(1);
}

if (!enabled) {
  logger.debug('thumbnail generation is disabled');
  process.exit(0);
}

logger.debug('started thumbnail worker');

getDatasource(config);

const formatMimes = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const workerId = randomCharacters(8);

function name(str: string) {
  return `${str}.${config.features.thumbnails.format}`;
}

async function generate(files: ThumbnailSource[]) {
  for (const file of files) {
    const tmpFile = join(config.core.tempDirectory, `zthumbnail_${file.id}_${workerId}.tmp`);
    const thumbnailTmpFile = join(config.core.tempDirectory, name(`zthumbnail_${file.id}_${workerId}`));
    const thumbnailPath = name(`.thumbnail.${file.id}.${randomCharacters(16)}`);
    let removeThumbnail = false;
    try {
      const stream = await datasource.get(file.name);
      if (!stream) throw new Error('could not read file from datasource');

      await pipeline(stream, createWriteStream(tmpFile));

      await generateThumbnail(tmpFile, thumbnailTmpFile);
      const thumbnail = await readFile(thumbnailTmpFile);
      if (!thumbnail.length) throw new Error('ffmpeg produced an empty thumbnail');

      await datasource.put(thumbnailPath, thumbnail, {
        mimetype: formatMimes[config.features.thumbnails.format],
      });
      removeThumbnail = true;

      parentPort!.postMessage({
        type: 'generated',
        source: file,
        path: thumbnailPath,
        size: thumbnail.length,
      } satisfies ThumbnailWorkerMessage);

      removeThumbnail = false;
    } catch (error) {
      parentPort!.postMessage({
        type: 'failed',
        source: file,
        error: error instanceof Error ? error.message : String(error),
      } satisfies ThumbnailWorkerMessage);
    } finally {
      if (removeThumbnail)
        await datasource.delete(thumbnailPath).catch((error) => {
          logger.warn('failed to remove unpublished thumbnail', { path: thumbnailPath, error });
        });

      const cleanup = await Promise.allSettled([
        rm(tmpFile, { force: true }),
        rm(thumbnailTmpFile, { force: true }),
      ]);

      for (const result of cleanup) {
        if (result.status === 'rejected')
          logger.warn('failed to remove temporary thumbnail file', { id: file.id, error: result.reason });
      }
    }
  }
}

let pending = Promise.resolve();
parentPort!.on('message', (message: ThumbnailWorkerRequest) => {
  pending = pending
    .then(async () => {
      if (message.type === 1) {
        logger.debug('received kill request');
        parentPort!.close();
        return;
      }

      logger.debug('received thumbnail generation request', { ids: message.data.map((file) => file.id) });
      await generate(message.data);
    })
    .catch((error) => {
      logger.error('thumbnail generation failed', { error });
    });
});
