import { KitCanonicalDesc, KitSheetItem, parseCanonicalDesc } from '../../domain/kit-prompts';
import { SpotRuleError } from './spot-errors';

/** Ficha da Bíblia v0 (design 4.1.1): ficha canônica do kit + FIGURINO TRAVADO + proporções + frase do motor. */
export interface BibleSheet {
  canonical: KitCanonicalDesc;
  wardrobe: KitSheetItem[];
  proportions: KitSheetItem | null;
  /** Frase curta em inglês usada no prompt do motor ("A 3D animated young woman ..."). */
  subject: string;
  /** O mesmo resumo em português, que é o que a tela mostra e edita; ao mudar, `subject` é traduzido dele. */
  subjectPt?: string;
}

export interface BibleLexiconEntry {
  term: string;
  say: string;
}

export const BIBLE_LEXICON_MAX_ENTRIES = 50;
export const BIBLE_LEXICON_MAX_TERM = 40;

const EMPTY_CANONICAL: KitCanonicalDesc = { traits: [], colors: [], style: '', doNots: [] };

/** `subject` sem IA: estilo + até 3 traços da ficha (pode ser editado depois). */
export function deriveSubject(canonical: KitCanonicalDesc): string {
  const style = canonical.style.trim();
  const traits = canonical.traits.slice(0, 3).join(', ');
  return [style ? `A ${style} character` : 'A character', traits ? `with ${traits}` : '']
    .filter(Boolean)
    .join(' ')
    .slice(0, 300);
}

/** `deriveSubject` em português, com os traços que o kit guarda em `pt`; sem eles, `undefined`. */
export function deriveSubjectPt(canonical: KitCanonicalDesc): string | undefined {
  const traits = (canonical.pt?.traits ?? []).slice(0, 3).join(', ');
  if (!traits) return undefined;
  const style = canonical.pt?.style?.trim();
  return [style ? `Personagem em estilo ${style}` : 'Personagem', `com ${traits}`]
    .join(' ')
    .slice(0, 300);
}

/**
 * Ficha como a tela a recebe: a que ainda tem o resumo automático em inglês ganha o automático em
 * português. Resumo reescrito à mão em inglês não é trocado.
 */
export function sheetForView(sheet: BibleSheet): BibleSheet {
  if (sheet.subjectPt !== undefined || sheet.subject !== deriveSubject(sheet.canonical))
    return sheet;
  const subjectPt = deriveSubjectPt(sheet.canonical);
  return subjectPt ? { ...sheet, subjectPt } : sheet;
}

/** Pré-preenchimento da versão 1: ficha do kit, figurino vazio, `subject` derivado. */
export function initialBibleSheet(canonicalDesc: string | null): BibleSheet {
  const canonical = parseCanonicalDesc(canonicalDesc) ?? { ...EMPTY_CANONICAL };
  return { canonical, wardrobe: [], proportions: null, subject: deriveSubject(canonical) };
}

/** Aplica um patch parcial (campo presente substitui o inteiro; `canonical` mescla por campo). */
export function mergeBibleSheet(current: BibleSheet, patch: Partial<BibleSheet>): BibleSheet {
  // quem manda só o `subject` em inglês descarta o português, que deixaria de corresponder
  const subjectPt =
    patch.subjectPt ?? (patch.subject === undefined ? current.subjectPt : undefined);
  return {
    ...(subjectPt !== undefined ? { subjectPt } : {}),
    canonical: patch.canonical ? { ...current.canonical, ...patch.canonical } : current.canonical,
    wardrobe: patch.wardrobe ?? current.wardrobe,
    proportions: patch.proportions === undefined ? current.proportions : patch.proportions,
    subject: patch.subject ?? current.subject,
  };
}

/** Léxico de pronúncia: termo e fala não vazios, termo ≤ 40 caracteres, no máximo 50 entradas. */
export function validateLexicon(entries: BibleLexiconEntry[]): BibleLexiconEntry[] {
  const invalid = (message: string, details: Record<string, unknown>) =>
    new SpotRuleError('BIBLE_LEXICON_INVALID', message, details);
  if (entries.length > BIBLE_LEXICON_MAX_ENTRIES) {
    throw invalid(`O léxico aceita até ${BIBLE_LEXICON_MAX_ENTRIES} palavras.`, {
      max: BIBLE_LEXICON_MAX_ENTRIES,
    });
  }
  return entries.map((entry, index) => {
    const term = entry.term?.trim() ?? '';
    const say = entry.say?.trim() ?? '';
    if (!term || !say || term.length > BIBLE_LEXICON_MAX_TERM || say.length > 120) {
      throw invalid('Cada palavra do léxico precisa de termo (até 40 letras) e de como falar.', {
        index,
      });
    }
    return { term, say };
  });
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Léxico no texto enviado ao TTS: `say` no lugar de `term`, palavra inteira, sem diferenciar
 * maiúsculas. O texto mostrado ao usuário (beats, legendas) nunca passa por aqui.
 */
export function applyLexicon(text: string, lexicon: BibleLexiconEntry[]): string {
  let out = text;
  for (const { term, say } of lexicon) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'giu');
    out = out.replace(pattern, () => say);
  }
  return out;
}

export type BibleMissing = 'wardrobe' | 'subject' | 'voice' | 'masterView';

/** O que falta para aprovar: figurino (≥ 1 item), `subject`, voz e vista mestre escolhida. */
export function missingForApproval(version: {
  sheet: BibleSheet;
  voiceId: string | null;
  masterViewAssetId: string | null;
}): BibleMissing[] {
  const missing: BibleMissing[] = [];
  if (version.sheet.wardrobe.length === 0) missing.push('wardrobe');
  if (!version.sheet.subject.trim()) missing.push('subject');
  if (!version.voiceId) missing.push('voice');
  if (!version.masterViewAssetId) missing.push('masterView');
  return missing;
}
