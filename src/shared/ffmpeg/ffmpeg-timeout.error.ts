/** Passe do ffmpeg morto por estourar o prazo: repetir na mesma máquina estoura de novo. */
export class FfmpegTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`ffmpeg excedeu ${timeoutMs / 1000}s`);
    this.name = 'FfmpegTimeoutError';
  }
}
