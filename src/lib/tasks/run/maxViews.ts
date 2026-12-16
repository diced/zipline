import { atMaxViews } from '@/lib/api/fileCleanup';
import { config } from '@/lib/config';
import { db } from '@/lib/db';
import { files, urls } from '@/lib/db/schema';
import { IntervalTask } from '..';
import { deleteMatchingFiles } from './deleteFiles';

export default function maxViews() {
  return async function (this: IntervalTask) {
    if (!config.features.deleteOnMaxViews) {
      this.logger.warn('deleteOnMaxViews is disabled, skipping deletion of files and urls');
      return;
    }

    await deleteMatchingFiles(this.logger, atMaxViews(files), 'files due to max views');

    const deleted = await db
      .delete(urls)
      .where(atMaxViews(urls))
      .returning({ destination: urls.destination });
    if (deleted.length)
      this.logger.info(`deleted ${deleted.length} urls due to max views`, {
        dests: deleted.map((url) => url.destination),
      });
  };
}
