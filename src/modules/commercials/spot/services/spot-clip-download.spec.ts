import { isAllowedClipUrl } from './spot-clip-download';

const HOSTS = ['*.amazonaws.com', '*.hedra.com', 'fal.media', '*.fal.run'];

describe('allowlist do download do clipe', () => {
  it('só https e só host da lista (por hostname, nunca substring)', () => {
    expect(isAllowedClipUrl('https://s3.us-west-2.amazonaws.com/x/clip.mp4', HOSTS)).toBe(true);
    expect(isAllowedClipUrl('https://fal.media/files/a.mp4', HOSTS)).toBe(true);
    expect(isAllowedClipUrl('http://s3.amazonaws.com/x', HOSTS)).toBe(false);
    expect(isAllowedClipUrl('https://amazonaws.com.evil.com/x', HOSTS)).toBe(false);
    expect(isAllowedClipUrl('https://evilamazonaws.com/x', HOSTS)).toBe(false);
    expect(isAllowedClipUrl('https://sub.fal.media/x', HOSTS)).toBe(false);
    expect(isAllowedClipUrl('não é url', HOSTS)).toBe(false);
  });
});
