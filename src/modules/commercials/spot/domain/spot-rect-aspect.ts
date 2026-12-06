/** Largura / altura de um retângulo em fração da peça, medido em px da peça (`art`). */
export function rectAspectOf(
  rect: { w: number; h: number },
  art: { widthPx: number; heightPx: number },
): number {
  return (rect.w * art.widthPx) / (rect.h * art.heightPx);
}
