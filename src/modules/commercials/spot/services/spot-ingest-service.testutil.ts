import { FfmpegRunner } from '../../../../shared/ffmpeg/ffmpeg-runner';
import type { SpotComposedClipService } from './spot-composed-clip.service';
import { SpotIngestService } from './spot-ingest.service';

/** A inspeção que só sinaliza: sem quadros e sempre `ok`; o spec que quer ver a chamada ou outro resultado passa a sua. */
const okInspection = () => ({
  needsFrames: () => false,
  inspect: jest.fn(async () => ({ status: 'ok', notes: [] as string[] })),
});

/**
 * O `SpotIngestService` dos specs com ffmpeg real, com os leitores de arquivo simulados: o `storage` devolve `audio` para o
 * asset `audio-1` do plano e a imagem do motor para os outros (a arte), e `modelFacing` devolve `modelImage` (a entrada do
 * motor, com o tamanho dela). `composedClip` é o do spec (com os espiões, ou o que o matte não alcança) e `inspection` a
 * inspeção do spec (por padrão, a que só diz `ok`).
 */
export function ingestServiceWith(args: {
  runner: FfmpegRunner;
  audio: Buffer;
  modelImage: { image: Buffer; width: number; height: number };
  composedClip: SpotComposedClipService;
  inspection?: { needsFrames: () => boolean; inspect: jest.Mock };
}): SpotIngestService {
  const { runner, audio, modelImage, composedClip, inspection = okInspection() } = args;
  const dataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) => ({ fileUrl: `/uploads/${id}` }),
    }),
  };
  const storage = {
    readUploadsFile: async (url: string) => (url.endsWith('audio-1') ? audio : modelImage.image),
  };
  const modelFacing = { build: async () => modelImage };
  return new SpotIngestService(
    dataSource as never,
    runner,
    storage as never,
    modelFacing as never,
    inspection as never,
    composedClip,
    {} as never,
  );
}
