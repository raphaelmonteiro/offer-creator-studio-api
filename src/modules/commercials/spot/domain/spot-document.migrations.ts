import { SPOT_DOCUMENT_SCHEMA_VERSION, SpotDocument } from './spot-document';

type RawDocument = Record<string, unknown> & { schemaVersion?: number };
/** Passo `vN → vN+1` (função pura). */
export type SpotDocumentMigration = (doc: RawDocument) => RawDocument;

/** Registro por versão de ORIGEM. Hoje só existe a v1: o próximo schema acrescenta `1: (doc) => ...`. */
export const SPOT_DOCUMENT_MIGRATIONS: Readonly<Record<number, SpotDocumentMigration>> = {};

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
