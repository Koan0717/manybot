import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

describe('GET /api/member/music-artwork', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('test_artwork_proxy_blocks_disallowed_redirect_and_hosts', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // URLなし・http・許可外ホストは 400
    for (const u of [
      '',
      'http://i.ytimg.com/vi/abc/hqdefault.jpg',
      'https://169.254.169.254/latest/meta-data',
      'https://example.com/a.png',
    ]) {
      const url = u ? `http://localhost/api/member/music-artwork?url=${encodeURIComponent(u)}` : 'http://localhost/api/member/music-artwork';
      const res = await GET(new Request(url));
      expect(res.status).toBe(400);
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    // 許可ホストから外部ホストへの 302 リダイレクトは 400 で拒否
    fetchSpy.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example/secret' },
      })
    );
    const badRedirect = await GET(
      new Request(`http://localhost/api/member/music-artwork?url=${encodeURIComponent('https://i.ytimg.com/vi/abc/hqdefault.jpg')}`)
    );
    expect(badRedirect.status).toBe(400);

    // 許可ホスト同士の 302 リダイレクトは追跡して画像バイトを返す
    fetchSpy
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://is2-ssl.mzstatic.com/image/thumb/real.jpg' },
        })
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        })
      );
    const okRedirect = await GET(
      new Request(`http://localhost/api/member/music-artwork?url=${encodeURIComponent('https://is1-ssl.mzstatic.com/image/thumb/old.jpg')}`)
    );
    expect(okRedirect.status).toBe(200);
    expect(okRedirect.headers.get('content-type')).toBe('image/jpeg');
    expect(okRedirect.headers.get('cache-control')).toContain('max-age=86400');
    expect(okRedirect.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await okRedirect.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));

    // image/* 以外は 415
    fetchSpy.mockResolvedValueOnce(
      new Response('<html>nope</html>', { status: 200, headers: { 'content-type': 'text/html' } })
    );
    const nonImg = await GET(
      new Request(`http://localhost/api/member/music-artwork?url=${encodeURIComponent('https://i.ytimg.com/vi/abc/1.jpg')}`)
    );
    expect(nonImg.status).toBe(415);

    // 2MB 超は 413
    fetchSpy.mockResolvedValueOnce(
      new Response(new Uint8Array(2 * 1024 * 1024 + 1), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    );
    const tooLarge = await GET(
      new Request(`http://localhost/api/member/music-artwork?url=${encodeURIComponent('https://i.ytimg.com/vi/abc/big.png')}`)
    );
    expect(tooLarge.status).toBe(413);
  });
});
