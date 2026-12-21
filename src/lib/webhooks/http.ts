import { Config } from '../config/validate';
import type { User } from '../db/models/user';
import { log } from '../logger';
import { onUpload as discordOnUpload, onShorten as discordOnShorten } from './discord';

const logger = log('webhooks').c('http');

function webhookUser({ id, username, createdAt, updatedAt, role }: User) {
  return { id, username, createdAt, updatedAt, role };
}

export async function onUpload(
  config: Config,
  { user, file, link, fileRequest }: Parameters<typeof discordOnUpload>[1],
) {
  const useFileRequestWebhook = Boolean(fileRequest && config.httpWebhook.onFileRequest);
  const targetUrl = useFileRequestWebhook ? config.httpWebhook.onFileRequest : config.httpWebhook.onUpload;
  if (!targetUrl) return;
  if (!URL.canParse(targetUrl)) {
    logger.debug('invalid url for http onUpload');
    return;
  }

  const { password: _password, ...safeFile } = file;
  const webhookType = useFileRequestWebhook ? 'fileRequest' : 'upload';

  const payload = {
    type: webhookType,
    data: {
      user: webhookUser(user),
      file: safeFile,
      link,
      ...(fileRequest ? { fileRequest } : {}),
    },
  };

  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: {
        'Content-Type': 'application/json',
        'x-zipline-webhook': 'true',
        'x-zipline-webhook-type': webhookType,
      },
    });

    if (!res.ok) {
      const text = await res.text();
      logger.error('webhook failed', { response: text, status: res.status });
    } else {
      logger.info('http upload webhook sent successfully', { status: res.status });
    }
  } catch (e) {
    logger.error('error while sending webhook', { error: (e as TypeError).message });
  }

  return;
}

export async function onShorten(config: Config, { user, url, link }: Parameters<typeof discordOnShorten>[1]) {
  if (!config.httpWebhook.onShorten) return;
  if (!URL.canParse(config.httpWebhook.onShorten)) {
    logger.debug('invalid url for http onShorten');
    return;
  }

  const { password: _password, ...safeUrl } = url;

  const payload = {
    type: 'shorten',
    data: {
      user: webhookUser(user),
      url: safeUrl,
      link,
    },
  };
  try {
    const res = await fetch(config.httpWebhook.onShorten, {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: {
        'Content-Type': 'application/json',
        'x-zipline-webhook': 'true',
        'x-zipline-webhook-type': 'shorten',
      },
    });

    if (!res.ok) {
      const text = await res.text();
      logger.error('webhook failed', { response: text, status: res.status });
    } else {
      logger.info('http shorten webhook sent successfully', { status: res.status });
    }
  } catch (e) {
    logger.error('error while sending webhook', { error: (e as TypeError).message });
  }

  return;
}
