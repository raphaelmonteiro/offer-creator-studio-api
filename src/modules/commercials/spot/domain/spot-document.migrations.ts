import { SPOT_DOCUMENT_SCHEMA_VERSION, SpotDocument } from './spot-document';

type RawDocument = Record<string, unknown> & { schemaVersion?: number };
/** Passo `vN → vN+1` (função pura). */
export type SpotDocumentMigration = (doc: RawDocument) => RawDocument;

/** v1 → v2: todo beat de oferta ganha o discriminante `source: 'catalog'`; o resto não muda (sem mutar a entrada). */
const migrateV1ToV2: SpotDocumentMigration = (doc) => {
  const beats = Array.isArray(doc.beats) ? (doc.beats as Array<Record<string, unknown>>) : [];
  return {
    ...doc,
    beats: beats.map((beat) =>
      beat.kind === 'offer' && beat.source === undefined ? { ...beat, source: 'catalog' } : beat,
    ),
  };
};

/** v2 → v3: o documento ganha `art.kind: 'composed'` e `art.composed`; nenhum campo existente muda, só a versão. */
const migrateV2ToV3: SpotDocumentMigration = (doc) => ({ ...doc, schemaVersion: 3 });

/** Registro por versão de ORIGEM: o próximo schema acrescenta `3: (doc) => ...`. */
export const SPOT_DOCUMENT_MIGRATIONS: Readonly<Record<number, SpotDocumentMigration>> = {
  1: migrateV1ToV2,
  2: migrateV2ToV3,
};

/**
 * Migração explícita do documento (design 3, decisão 6): chamada em TODA leitura do
 * `document`. Versão desconhecida ou futura lança erro (nunca lê um formato que não conhece).
 * Não grava: quem altera o documento regrava já na versão atual.
 */
export function migrateSpotDocument(
  raw: unknown,
  target = SPOT_DOCUMENT_SCHEMA_VERSION,
  migrations: Readonly<Record<number, SpotDocumentMigration>> = SPOT_DOCUMENT_MIGRATIONS,
): SpotDocument {
  if (!raw || typeof raw !== 'object') throw new Error('Documento do spot ilegível');
  let doc = raw as RawDocument;
  let version = doc.schemaVersion;
  if (!Number.isInteger(version) || (version as number) < 1 || (version as number) > target) {
    throw new Error(`schemaVersion do spot não suportada: ${String(version)} (atual: ${target})`);
  }
  while ((version as number) < target) {
    const step = migrations[version as number];
    if (!step) throw new Error(`Sem migração do documento do spot da v${version}`);
    doc = { ...step(doc), schemaVersion: (version as number) + 1 };
    version = doc.schemaVersion;
  }
  return doc as unknown as SpotDocument;
}
