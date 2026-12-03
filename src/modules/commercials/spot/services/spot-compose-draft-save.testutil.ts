import { randomUUID } from 'crypto';
import { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { composeDescriptorFixture } from '../domain/spot-compose-descriptor.testutil';
import {
  CreateSpotComposeDraftDto,
  SaveSpotComposeDraftDto,
  ValidateSpotComposeDto,
} from '../dto/spot-compose-draft.dto';
import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import { composeWorld, ComposeWorldExtra, USER } from './spot-compose-draft.testutil';

/** O corpo do `PUT` como o pipe o entrega: o rascunho inteiro, com o descritor em instâncias dos DTOs. */
export function saveBody(
  over: Record<string, unknown> = {},
  edit?: (d: SpotComposeDescriptor) => void,
) {
  const document = composeDescriptorFixture();
  edit?.(document);
  return {
    mutationId: randomUUID(),
    expectedRevision: 1,
    title: 'Ofertas da semana 49',
    tier: 'economico',
    preset: 'apresenta',
    ...over,
    document: asDescriptorDto(document),
  } as SaveSpotComposeDraftDto;
}

/** O corpo do `POST /validate` com o descritor de teste, mudado por `edit`. */
export function validateBody(edit?: (d: SpotComposeDescriptor) => void): ValidateSpotComposeDto {
  const document = composeDescriptorFixture();
  edit?.(document);
  return { document: asDescriptorDto(document) } as ValidateSpotComposeDto;
}

/**
 * O mundo com um rascunho do usuário (o descritor de teste, na revisão pedida). O rascunho nasce num mundo sem
 * `extra`, para o carregador ou a checagem de teste não recusar o `create`; `extra` vale para o que o teste chama depois.
 */
export async function worldWithDraft(revision = 1, extra: ComposeWorldExtra = {}) {
  const plain = composeWorld();
  const created = await plain.service.create(
    USER,
    {
      creationKey: randomUUID(),
      document: asDescriptorDto(composeDescriptorFixture()),
    } as CreateSpotComposeDraftDto,
    plain.config,
  );
  const row = plain.drafts[0];
  row.revision = revision;
  const world = composeWorld(extra);
  world.drafts.push(row);
  return { ...world, row, id: created.state.draft.id };
}
