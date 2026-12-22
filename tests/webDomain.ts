import assert from 'assert/strict';
import { test } from 'node:test';

const storage = new Map<string, string>();

Object.defineProperty(globalThis, 'window', {
  value: {
    location: { protocol: 'https:', host: 'dashboard.example.com' },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  },
  configurable: true,
});

const { getDomain, setServerDefaultDomain } = await import('@/lib/client/webDomain');
const { useSettingsStore } = await import('@/lib/client/store/settings');

test('dashboard links prefer the user domain, then the server default domain, then the current host', () => {
  useSettingsStore.getState().update('domain', '');
  setServerDefaultDomain(null);
  assert.equal(getDomain('/u/file.png'), 'https://dashboard.example.com/u/file.png');

  setServerDefaultDomain('cdn.example.com');
  assert.equal(getDomain('/u/file.png'), 'https://cdn.example.com/u/file.png');

  useSettingsStore.getState().update('domain', ' files.example.com ');
  assert.equal(getDomain('/u/file.png'), 'https://files.example.com/u/file.png');

  useSettingsStore.getState().update('domain', '');
  setServerDefaultDomain('  ');
  assert.equal(getDomain('/u/file.png'), 'https://dashboard.example.com/u/file.png');
});
