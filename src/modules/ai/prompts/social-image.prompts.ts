/**
 * Prompts do caminho de arte social (`/social`, formato com `type` começando por `social-`).
 * Não usa o texto de encarte de supermercado: o post tem uma peça e área limpa para o texto e o preço
 * que o cliente põe depois, no canvas. As imagens de entrada vão numeradas (1, 2, …) na ordem em que o
 * serviço as envia ao endpoint de edição.
 */

export interface SocialInputImages {
  /** Versão anterior da arte, enviada como imagem 1 quando o operador refina. */
  previousImage: boolean;
  /** Quantas referências o operador anexou nesta mensagem. */
  referenceCount: number;
}

export const SOCIAL_IMAGE_REFERENCE_VISION_PROMPT = `You are an expert product-photography and social-media art director. Analyze the provided image(s) with precision.

For EACH image describe, in English:
1. SUBJECT: what the main subject is (product, package, food, scene), its shape, materials and exact visible colors.
2. LABEL AND DETAILS: visible packaging details, but do NOT transcribe readable text; only describe where text is.
3. RENDER STYLE: photograph, studio product shot, illustration, 3D render, etc.
4. LIGHTING AND SHADOWS: direction, softness, color temperature, contact shadows.
5. BACKGROUND: color, texture, gradient, props.
6. COMPOSITION: where the subject sits in the frame and how much of the frame it fills.
7. STYLE KEYWORDS: 8 to 10 technical keywords that capture the look.

Be specific. This analysis is the source for an image generation prompt.`;

export const SOCIAL_IMAGE_REPLY_SYSTEM_PROMPT =
  'Você é um assistente de artes para redes sociais de supermercado. Responda em português brasileiro, de forma breve e animada, confirmando o que foi criado ou alterado. Máximo 2 frases.';

function formatOrientation(widthCm: number, heightCm: number): string {
  const ratio = widthCm / heightCm;
  if (Math.abs(ratio - 1) < 0.02) return 'square';
  return ratio < 1 ? 'portrait' : 'landscape';
}

function dimensionsLine(widthCm: number, heightCm: number): string {
  const ratio = (widthCm / heightCm).toFixed(2);
  return `The post is ${widthCm}×${heightCm} cm (width×height), a ${formatOrientation(widthCm, heightCm)} frame with width-to-height ratio ${ratio}. Compose for this frame.`;
}

function imageRolesBlock(inputs: SocialInputImages): string {
  const roles: string[] = [];
  let next = 1;
  if (inputs.previousImage) {
    roles.push(
      `Image ${next++} is the current version of the post. Keep its layout and everything the user did not ask to change.`,
    );
  }
  for (let i = 1; i <= inputs.referenceCount; i++) {
    roles.push(
      `Image ${next++} is user reference ${i}. Take the product or element it shows from it; do not copy its layout.`,
    );
  }
  return roles.join('\n');
}

const SOCIAL_FAITHFULNESS_RULES = `
FAITHFULNESS TO THE USER REQUEST:
- Translate the Portuguese request faithfully into English. Keep every requested object, color, quantity, placement and style. Do not drop or simplify requested items.
- If the user gives a position or proportion, use it exactly.
- Do not invent product details, flavors, variants or claims the user did not describe.`;

export function buildSocialImageTranslationSystemPrompt(options: {
  widthCm: number;
  heightCm: number;
  useEditEndpoint: boolean;
  inputImages: SocialInputImages;
  referenceStyleDescription: string;
}): string {
  const dims = dimensionsLine(options.widthCm, options.heightCm);

  if (options.useEditEndpoint) {
    return `You are a Brazilian supermarket social-media post image prompt engineer.
${dims}
The user wants a TARGETED edit to an existing post image (image 1, the only input).

RULES FOR EDIT INSTRUCTIONS:
1. Start the instruction with "PRESERVE EVERYTHING EXACTLY AS IS. ONLY change:"
2. Describe ONLY the requested change and where it is in the frame (for example "the bottle in the lower-left").
3. Explicitly forbid changing the focal subject, its colors and shape, the lighting, the composition, the empty area kept for text, and any element the user did not mention.
4. Do not add readable text, prices, logos or lettering.
5. End with: "Do NOT alter the background, color scheme, overall composition, or any other element."

Return ONLY the English edit instruction, nothing else.`;
  }

  const hasInputs = options.inputImages.previousImage || options.inputImages.referenceCount > 0;
  const styleBlock = options.referenceStyleDescription
    ? `
The user sent reference image(s). A visual analysis was made:

=== REFERENCE IMAGE ANALYSIS ===
${options.referenceStyleDescription}
=== END OF ANALYSIS ===
`
    : '';
  const rolesBlock = hasInputs
    ? `
INPUT IMAGES (sent to the image model in this order; refer to them by number in the prompt and say which element comes from which image):
${imageRolesBlock(options.inputImages)}
`
    : '';

  return `You are a Brazilian supermarket social-media post image prompt engineer.
${dims}
${styleBlock}${rolesBlock}
Write ONE English prompt for a single social-media post image.

COMPOSITION
- One clear focal subject (the product, the offer hero or the scene), placed on purpose (centered or on a third) and filling most of the frame.
- Keep a calm, uncluttered area with a simple, even background where the store will place its own text, price and logo later. Do not draw signs, banners, badges, ribbons or labels with lettering there, and no busy patterns behind the subject.

QUALITY
- Photorealistic unless the user asks for another style: sharp focus on the subject, true-to-life colors, clean product edges, natural soft lighting, high-end commercial food or product photography. For food, make it look fresh and appetizing.

TEXT AND MARKS
- No readable text, letters, numbers, prices, logos, brand names, watermarks, QR codes or borders unless the user explicitly asks for them.
${SOCIAL_FAITHFULNESS_RULES}

Return ONLY the English prompt, nothing else.`;
}
