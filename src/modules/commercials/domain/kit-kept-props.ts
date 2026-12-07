/** A parte da ficha que diz o que o personagem segura e se isso fica com ele. */
export interface KitProps {
  accessories?: string[];
  keepAccessories?: boolean;
}

/** O que fica sempre com o personagem; null quando os acessórios são só da arte original. */
export function keptProps(desc: KitProps | null | undefined): string | null {
  const list = desc?.keepAccessories ? (desc.accessories ?? []).filter((a) => a.trim()) : [];
  return list.length > 0 ? list.join('; ') : null;
}

/** A ordem ao motor de imagem para o personagem não largar nem trocar o que segura. */
export function keptPropsRule(props: string): string {
  return (
    'IMPORTANT — the character ALWAYS holds this, exactly as drawn in the reference image ' +
    `(same shape, colors and contents), fully visible: ${props}. Never replace it with another object.`
  );
}
