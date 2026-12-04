/**
 * Referência do descritor que não existe mais (foto da galeria, cliente, kit). No salvamento e no `validate` o primeiro
 * item vira 404 com o `notFound` dele; na leitura a lista entra em `SpotComposeIssueInput.missingRefs` e as regras de
 * pendência a transformam em `..._GONE`. As changes 58 a 61 acrescentam os tipos delas a `kind`.
 */
export interface SpotComposeMissingRef {
  kind: 'gallery_image' | 'client' | 'kit' | 'background';
  /** O id que falta (a foto, o cliente, o kit ou o fundo gerado). */
  id: string;
  blockId: string | null;
  /** O elemento do descritor que guarda a referência: o card da foto, o logo do cliente. */
  elementId: string | null;
  notFound: { code: string; message: string };
}
