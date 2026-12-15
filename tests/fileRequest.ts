import { formatPublicFiles } from '@/lib/db/models/file';
import {
  fileRequestAccepts,
  getFileRequestStatus,
  isValidFileRequestVanity,
  normalizeAllowedTypes,
} from '@/lib/fileRequestTypes';
import { parseContent } from '@/lib/webhooks/discord';
import type { Config } from '@/lib/config/validate';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('discord parseContent prefers per-event webhook overrides over global config', () => {
  const config = {
    discord: {
      webhookUrl: 'https://discord.com/api/webhooks/global/token',
      username: 'GlobalBot',
      avatarUrl: 'https://example.com/global.png',
    },
  } as Config;

  const parsed = parseContent(
    config,
    {
      webhookUrl: 'https://discord.com/api/webhooks/override/token',
      username: 'RequestBot',
      avatarUrl: 'https://example.com/override.png',
      content: 'Received {fileRequest.name}',
      embed: null,
    },
    {
      link: { raw: 'https://example.com/raw/a.png', returned: 'https://example.com/u/a.png' },
      fileRequest: { id: 'req1', name: 'Client Assets', route: '/request', vanity: 'client' },
    },
  );

  assert.equal(parsed?.webhookUrl, 'https://discord.com/api/webhooks/override/token');
  assert.equal(parsed?.username, 'RequestBot');
  assert.equal(parsed?.avatarUrl, 'https://example.com/override.png');
  assert.equal(parsed?.content, 'Received Client Assets');
});

test('file request vanity validation accepts URL-safe slugs and rejects slashes or spaces', () => {
  assert.equal(isValidFileRequestVanity('wedding-photos_2026'), true);
  assert.equal(isValidFileRequestVanity('client/files'), false);
  assert.equal(isValidFileRequestVanity('my photos'), false);
  assert.equal(isValidFileRequestVanity(''), false);
});

test('file request type rules normalize extensions and MIME types', () => {
  assert.deepEqual(normalizeAllowedTypes([' .PNG, jpg ', 'image/*', 'application/pdf', 'jpg']), [
    'png',
    'jpg',
    'image/*',
    'application/pdf',
  ]);
});

test('file request type rules match extensions, exact MIME types, and MIME groups', () => {
  assert.equal(fileRequestAccepts('image/png', 'photo.PNG', ['png']), true);
  assert.equal(fileRequestAccepts('application/pdf', 'document.bin', ['application/pdf']), true);
  assert.equal(fileRequestAccepts('image/webp', 'photo.webp', ['image/*']), true);
  assert.equal(fileRequestAccepts('text/plain', 'notes.txt', ['png', 'application/pdf']), false);
  assert.equal(fileRequestAccepts('application/octet-stream', 'README', []), true);
});

test('public listings remove uploader details and only show the requested folder', () => {
  const file = { folderId: 'folder', uploaderName: 'Sam', uploaderNote: 'My note' };
  const details = { uploaderName: null, uploaderNote: null };
  assert.deepEqual(formatPublicFiles([file]), [{ folderId: null, ...details }]);
  assert.deepEqual(formatPublicFiles([file], 'folder'), [{ folderId: 'folder', ...details }]);
  assert.equal(file.uploaderName, 'Sam');
});

const request = {
  enabled: true,
  expiresAt: null,
  maxFiles: null,
  maxBytes: 1025,
  closeAtBytes: null,
  receivedFiles: 3,
  receivedBytes: 1025,
};

test('storage caps only close a request when a closing threshold is set', () => {
  assert.equal(getFileRequestStatus(request), 'open');
  assert.equal(getFileRequestStatus({ ...request, closeAtBytes: 1025 }), 'full');
  assert.equal(getFileRequestStatus({ ...request, closeAtBytes: 1024 }), 'full');
});

test('request status reflects count, expiration, and disabled state', () => {
  const now = new Date('2026-11-21T12:00:00Z');
  assert.equal(getFileRequestStatus({ ...request, maxFiles: 3 }), 'full');
  assert.equal(getFileRequestStatus({ ...request, expiresAt: now }, now), 'expired');
  assert.equal(getFileRequestStatus({ ...request, enabled: false }), 'closed');
});
