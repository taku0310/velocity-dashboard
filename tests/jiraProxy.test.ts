// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { handleJiraProxy } from '../server/jiraProxy';

const call = (instance: string, path: string, init: RequestInit = {}, hosts = '') =>
  handleJiraProxy(
    new Request(`http://localhost/api/jira?${new URLSearchParams({ instance, path })}`, {
      headers: { Authorization: 'Basic abc', Cookie: 'secret=1' }, ...init,
    }),
    hosts,
  );
const site = 'https://x.atlassian.net';

describe('Jira への中継', () => {
  it('認証ヘッダーを付けて渡し、Cookie は渡さない', async () => {
    const upstream = vi.fn(async () => new Response('{"a":1}', { headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'x=1' } }));
    vi.stubGlobal('fetch', upstream);
    const r = await call(site, '/rest/api/3/search/jql?jql=sprint%20%3D%201');
    expect(await r.json()).toEqual({ a: 1 });
    expect(r.headers.get('set-cookie')).toBeNull();
    const [url, init] = upstream.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(`${site}/rest/api/3/search/jql?jql=sprint%20%3D%201`);
    expect(init.headers).toEqual({ Authorization: 'Basic abc', Accept: 'application/json' });
    expect(init.redirect).toBe('manual');
  });

  it.each([
    ['https://evil.example', '/rest/api/3/myself'],
    ['http://x.atlassian.net', '/rest/api/3/myself'],
    ['https://x.atlassian.net.evil.example', '/rest/api/3/myself'],
    ['https://x.atlassian.net:8443', '/rest/api/3/myself'],
    ['https://u:p@x.atlassian.net', '/rest/api/3/myself'],
    ['https://127.0.0.1', '/rest/api/3/myself'],
    ['not a url', '/rest/api/3/myself'],
    [site, '//evil.example/rest/api/3/myself'],
    [site, 'https://evil.example/rest/api/3/myself'],
    [site, '/rest/api/3/../../../admin'],
    [site, '/wiki/rest/api/content'],
  ])('Jira の API 以外へは中継しない: %s %s', async (instance, path) => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect((await call(instance, path)).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('読むだけ。転送先へは付いていかず、つながらなければ 502', async () => {
    vi.stubGlobal('fetch', vi.fn());
    expect((await call(site, '/rest/api/3/myself', { method: 'POST' })).status).toBe(405);
    vi.stubGlobal('fetch', async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example' } }));
    expect((await call(site, '/rest/api/3/myself')).status).toBe(502);
    vi.stubGlobal('fetch', async () => { throw new TypeError('x'); });
    expect((await call(site, '/rest/api/3/myself')).status).toBe(502);
  });

  it('許可した自社のホストには中継する', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }));
    expect((await call('https://jira.example.com', '/rest/api/3/myself', {}, 'jira.example.com')).status).toBe(200);
  });
});
