import { MODULE_METADATA } from '@nestjs/common/constants';
import { CommercialsModule } from './commercials.module';
import { SPOT_COMPOSE_PROVIDERS } from './spot/services/spot-compose.providers';
import { SPOT_COMPOSE_VIDEO_PROVIDERS } from './spot/services/spot-compose-video.providers';
import { SpotComposedArtUploadService } from './spot/services/spot-composed-art-upload.service';
import { SpotComposeVideoController } from './spot/spot-compose-video.controller';
import { SpotComposedArtController } from './spot/spot-composed-art.controller';

const metadata = (key: string): unknown[] => Reflect.getMetadata(key, CommercialsModule);

describe('CommercialsModule: a criação do vídeo do Compor a peça (change 62)', () => {
  it('registra o controller e espalha a lista da criação uma vez cada', () => {
    const providers = metadata(MODULE_METADATA.PROVIDERS);

    expect(metadata(MODULE_METADATA.CONTROLLERS)).toContain(SpotComposeVideoController);
    for (const provider of SPOT_COMPOSE_VIDEO_PROVIDERS) {
      expect(providers.filter((item) => item === provider)).toHaveLength(1);
    }
    expect(providers).toHaveLength(new Set(providers).size);
  });

  it('o serviço que precisa do CommercialsService e do resolvedor de motor fica fora de SPOT_COMPOSE_PROVIDERS, que as suítes e2e das changes 56 a 61 montam sem eles', () => {
    for (const provider of SPOT_COMPOSE_VIDEO_PROVIDERS) {
      expect(SPOT_COMPOSE_PROVIDERS).not.toContain(provider);
    }
  });

  it('registra o controller da arte recapturada e o serviço dela, que vem de SPOT_COMPOSE_PROVIDERS, uma vez cada', () => {
    const providers = metadata(MODULE_METADATA.PROVIDERS);

    expect(metadata(MODULE_METADATA.CONTROLLERS)).toContain(SpotComposedArtController);
    expect(SPOT_COMPOSE_PROVIDERS).toContain(SpotComposedArtUploadService);
    expect(providers.filter((item) => item === SpotComposedArtUploadService)).toHaveLength(1);
  });
});
