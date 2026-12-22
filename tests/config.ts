import assert from 'assert/strict';
import { test } from 'node:test';
import { config } from '@/lib/tests/support';

const { safeConfig } = await import('@/lib/config/safe');
const { schema } = await import('@/lib/config/validate');

test('disabling file requests blocks the API and uploads and removes folder upload links', async (t) => {
  const { fileRequestsMiddleware } = await import('@/server/middleware/fileRequests');
  const { findOpenFolderFileRequest, getFileRequestUploadContext } =
    await import('@/lib/db/models/fileRequest');
  assert.equal(schema.shape.features.shape.fileRequests.parse(undefined), true);
  await fileRequestsMiddleware();

  const previous = config.features.fileRequests;
  t.after(() => {
    config.features.fileRequests = previous;
  });
  config.features.fileRequests = false;
  assert.equal(safeConfig(config).features.fileRequests, false);
  assert.equal(await findOpenFolderFileRequest('folder'), null);
  await assert.rejects(fileRequestsMiddleware(), { code: 3020 });
  await assert.rejects(getFileRequestUploadContext('request', undefined), { code: 3020 });
});

test('file request routes use a single unreserved path segment', () => {
  const { route } = schema.shape.fileRequests.shape;
  assert.equal(route.parse(undefined), '/request');
  assert.equal(route.parse(' /Reqs '), '/reqs');
  for (const path of ['/', '/nested/path', '/folder', '/VIEW', '/api', '/auth', '/dashboard', '/raw', '/r'])
    assert.equal(route.safeParse(path).success, false, path);
});

test('public configuration excludes secrets and preserves public settings', () => {
  const input = structuredClone(config);
  input.oauth = {
    ...input.oauth,
    github: { clientId: 'test-client', clientSecret: 'oauth-secret' },
  } as typeof input.oauth;

  input.datasource = { type: 's3', s3: { secretAccessKey: 'storage-secret' } } as typeof input.datasource;
  input.discord = { webhookUrl: 'webhook-secret' } as typeof input.discord;
  const before = structuredClone(input);
  const output = safeConfig(input);

  for (const key of ['core', 'datasource', 'discord', 'httpWebhook', 'ratelimit'])
    assert.equal(Object.hasOwn(output, key), false, key);

  assert.deepEqual(output.oauth, { bypassLocalLogin: false, loginOnly: false });
  assert.equal(output.oauthEnabled.github, true);
  assert.equal(output.website.title, 'Test instance');

  for (const secret of [config.core.secret, 'oauth-secret', 'storage-secret', 'webhook-secret'])
    assert.equal(JSON.stringify(output).includes(secret), false);

  assert.deepEqual(input, before);
});

test('public configuration exposes the default domain for dashboard links', () => {
  const input = structuredClone(config);
  input.core = { ...input.core, defaultDomain: 'cdn.example.com' };

  assert.equal(safeConfig(input).defaultDomain, 'cdn.example.com');
});
