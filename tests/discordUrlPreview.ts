import {
  createComponentPreviewHtml,
  createFileRequestPreviewHtml,
  createNoPreviewHtml,
  defaultDiscordFileRequestComponentEmbed,
  isDiscordCrawler,
  serializeDiscordComponentEmbed,
} from '@/lib/discord';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('identifies Discord preview crawlers without matching normal browsers', () => {
  assert.equal(isDiscordCrawler('Discordbot/2.0; +https://discordapp.com'), true);
  assert.equal(isDiscordCrawler('Discord-Embedded-App-SDK/1.0'), true);
  assert.equal(isDiscordCrawler('Mozilla/5.0'), false);
  assert.equal(isDiscordCrawler(), false);
});

test('renders a component preview document with escaped fallback metadata', () => {
  const component = '{"component":{"type":17,"components":[]}}';
  const html = createComponentPreviewHtml(
    'https://zipline.test/go/demo?x="unsafe"',
    'https://example.com/?q="><script>alert(1)</script>',
    component,
  );

  assert.match(html, /id="discord:component-embed"/);
  assert.match(html, /\{"component":\{"type":17/);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.match(html, /&#x3C;script&#x3E;alert\(1\)&#x3C;\/script&#x3E;/);
});

test('renders a metadata-free document when previews are disabled', () => {
  const html = createNoPreviewHtml();
  assert.equal(html.includes('og:'), false);
  assert.equal(html.includes('discord:component-embed'), false);
  assert.match(html, /noindex,nofollow,noarchive/);
});

test('renders file request preview documents with escaped title, description, and Components V2', () => {
  const component = serializeDiscordComponentEmbed(defaultDiscordFileRequestComponentEmbed(), {
    link: { returned: 'https://zipline.test/request/assets', raw: 'https://zipline.test/request/assets' },
  });
  assert.ok(component);

  const html = createFileRequestPreviewHtml(
    'https://zipline.test/request/assets',
    'Project <Assets>',
    'Send "photos" here',
    component,
  );

  assert.match(html, /property="og:title" content="Project &#x3C;Assets&#x3E;"/);
  assert.match(html, /property="og:description" content="Send &#x22;photos&#x22; here"/);
  assert.match(html, /id="discord:component-embed"/);
});
