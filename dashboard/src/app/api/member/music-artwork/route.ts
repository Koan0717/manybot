import { NextResponse } from 'next/server';
import { isAllowedArtworkUrl } from '@/lib/music';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 2;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get('url') ?? '';
  let currentUrl = isAllowedArtworkUrl(rawUrl);
  if (!currentUrl) {
    return NextResponse.json({ error: '許可されていない画像URLです' }, { status: 400 });
  }

  try {
    let upstream: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: { Accept: 'image/*' },
      });
      if (res.status >= 300 && res.status < 400) {
        if (hop === MAX_REDIRECTS) {
          return NextResponse.json({ error: 'リダイレクトが多すぎます' }, { status: 400 });
        }
        const location = res.headers.get('location');
        if (!location) {
          return NextResponse.json({ error: '不正なリダイレクトです' }, { status: 400 });
        }
        let nextCandidate: string;
        try {
          nextCandidate = new URL(location, currentUrl).toString();
        } catch {
          return NextResponse.json({ error: '不正なリダイレクト先です' }, { status: 400 });
        }
        const validated = isAllowedArtworkUrl(nextCandidate);
        if (!validated) {
          return NextResponse.json({ error: '許可されていないリダイレクト先です' }, { status: 400 });
        }
        currentUrl = validated;
        continue;
      }
      upstream = res;
      break;
    }

    if (!upstream || !upstream.ok) {
      return NextResponse.json({ error: '画像を取得できませんでした' }, { status: 502 });
    }

    const contentType = (upstream.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) {
      return NextResponse.json({ error: '画像以外のレスポンスです' }, { status: 415 });
    }

    const contentLengthHeader = upstream.headers.get('content-length');
    if (contentLengthHeader) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > MAX_BYTES) {
        return NextResponse.json({ error: '画像サイズが大きすぎます' }, { status: 413 });
      }
    }

    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: '画像サイズが大きすぎます' }, { status: 413 });
    }

    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json({ error: '画像の読み込みがタイムアウトしました' }, { status: 502 });
  }
}
