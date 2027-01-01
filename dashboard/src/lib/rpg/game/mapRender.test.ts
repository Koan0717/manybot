import { afterEach, describe, expect, it, vi } from 'vitest';

const loadImageMock = vi.fn();

vi.mock('./custom', () => ({
  loadImage: (...args: unknown[]) => loadImageMock(...args),
}));

const fakeImg = (w: number, h: number) => ({ width: w, height: h, naturalWidth: w, naturalHeight: h }) as HTMLImageElement;

function stubObjectUrl() {
  const origCreate = (URL as unknown as Record<string, unknown>).createObjectURL;
  const origRevoke = (URL as unknown as Record<string, unknown>).revokeObjectURL;
  const createObjectURL = vi.fn().mockReturnValue('blob:mock-url');
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeObjectURL });
  return {
    createObjectURL,
    revokeObjectURL,
    restore() {
      if (origCreate === undefined) delete (URL as unknown as Record<string, unknown>).createObjectURL;
      else Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: origCreate });
      if (origRevoke === undefined) delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      else Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: origRevoke });
    },
  };
}

describe('getBuildingSpriteImage', () => {
  let urlStub: ReturnType<typeof stubObjectUrl> | null = null;

  afterEach(() => {
    urlStub?.restore();
    urlStub = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    loadImageMock.mockReset();
  });

  it('loadImage が成功するとキャッシュして ok ステータスを記録する', async () => {
    vi.resetModules();
    vi.stubGlobal('Image', function DummyImage() {});
    const img = fakeImg(339, 373);
    loadImageMock.mockResolvedValueOnce(img);

    const { getBuildingSpriteImage, getBuildingImageDebugStatus } = await import('./mapRender');
    expect(getBuildingSpriteImage('/rpg/buildings/academy_main_hall.png')).toBeNull();
    await vi.waitFor(() => {
      expect(getBuildingSpriteImage('/rpg/buildings/academy_main_hall.png')).toBe(img);
    });
    expect(getBuildingImageDebugStatus('/rpg/buildings/academy_main_hall.png')).toBe('ok 339x373');
    expect(loadImageMock).toHaveBeenCalledTimes(1);
    expect(loadImageMock).toHaveBeenCalledWith('/rpg/buildings/academy_main_hall.png', 3);
  });

  it('loadImage が null のときは fetch + Blob フォールバックで読み込む', async () => {
    vi.resetModules();
    vi.stubGlobal('Image', function DummyImage() {});
    urlStub = stubObjectUrl();
    const blobImg = fakeImg(184, 386);
    loadImageMock.mockResolvedValueOnce(null).mockResolvedValueOnce(blobImg);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['png'], { type: 'image/png' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getBuildingSpriteImage, getBuildingImageDebugStatus } = await import('./mapRender');
    expect(getBuildingSpriteImage('/rpg/buildings/academy_clock_tower.png')).toBeNull();
    await vi.waitFor(() => {
      expect(getBuildingSpriteImage('/rpg/buildings/academy_clock_tower.png')).toBe(blobImg);
    });
    expect(fetchMock).toHaveBeenCalledWith('/rpg/buildings/academy_clock_tower.png', { cache: 'no-store' });
    expect(urlStub.createObjectURL).toHaveBeenCalledTimes(1);
    expect(urlStub.revokeObjectURL).not.toHaveBeenCalled();
    expect(getBuildingImageDebugStatus('/rpg/buildings/academy_clock_tower.png')).toBe('blob-ok 184x386');
  });

  it('直接読み込みも fetch も失敗したときは理由をステータスに残す', async () => {
    vi.resetModules();
    vi.stubGlobal('Image', function DummyImage() {});
    urlStub = stubObjectUrl();
    loadImageMock.mockResolvedValueOnce(null);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
      })
    );

    const { getBuildingSpriteImage, getBuildingImageDebugStatus } = await import('./mapRender');
    getBuildingSpriteImage('/rpg/buildings/academy_library.png');
    await vi.waitFor(() => {
      expect(getBuildingImageDebugStatus('/rpg/buildings/academy_library.png')).toBe('direct-null/fetch-503 (1/3)');
    });
  });

  it('Blob 後の画像デコードに失敗したときは ObjectURL を解放する', async () => {
    vi.resetModules();
    vi.stubGlobal('Image', function DummyImage() {});
    urlStub = stubObjectUrl();
    loadImageMock.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        blob: async () => new Blob(['png'], { type: 'image/png' }),
      })
    );

    const { getBuildingSpriteImage, getBuildingImageDebugStatus } = await import('./mapRender');
    getBuildingSpriteImage('/rpg/buildings/academy_dormitory.png');
    await vi.waitFor(() => {
      expect(getBuildingImageDebugStatus('/rpg/buildings/academy_dormitory.png')).toBe('direct-null/blob-err (1/3)');
    });
    expect(urlStub.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });
});
