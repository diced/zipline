import { ApiError } from '@/lib/api/errors';
import { config } from '@/lib/config';

export async function fileRequestsMiddleware() {
  if (!config.features.fileRequests) throw new ApiError(3020);
}
