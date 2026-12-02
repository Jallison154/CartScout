import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { CATEGORY_LIST } from '../lib/text.js';

export const ReceiptExtraction = z.object({
  store_name: z.string().nullable().describe('Store/chain name as printed, e.g. "Costco" or "King Soopers". null if unreadable.'),
  purchase_date: z.string().nullable().describe('Purchase date as YYYY-MM-DD, or null if not visible.'),
  items: z.array(
    z.object({
      raw_text: z.string().describe('The line exactly as printed on the receipt.'),
      name: z.string().describe('Clean, human-friendly generic product name, e.g. "Organic romaine lettuce", "Whole milk (1 gal)".'),
      matched_product: z
        .string()
        .nullable()
        .describe('If this item is the same product as one of the household products listed in the prompt, that name copied exactly; otherwise null.'),
      category: z.enum(CATEGORY_LIST),
      quantity: z.number().describe('Units or weight purchased (e.g. 2, or 1.37 for pounds). Use 1 if not shown.'),
      unit_price: z.number().nullable().describe('Price per unit/lb after any item-specific discount, if it can be determined.'),
      line_total: z.number().describe('Amount charged for this line after item-specific discounts/coupons.'),
    }),
  ),
  subtotal: z.number().nullable(),
  tax: z.number().nullable(),
  total: z.number().nullable(),
});
export type ReceiptExtraction = z.infer<typeof ReceiptExtraction>;

const SYSTEM = `You read photos of grocery receipts and extract structured data for a household price tracker.

Rules:
- Only include purchased products. Skip tax, subtotal, total, payment, change, loyalty/points lines, bag fees, and bottle deposits.
- When a discount, coupon, or "you saved" line clearly applies to the item above it, fold it into that item's line_total and unit_price instead of listing it separately.
- Expand store abbreviations into a clear generic name a person would write on a shopping list ("GV 2% MLK GAL" → "2% milk (1 gal)"). Keep the brand only when it matters to the product (e.g. "Cheerios").
- For weighed items, quantity is the weight and unit_price is the price per pound.
- If a line is unreadable, still include it with your best guess for name and the printed amount.
- Prices are numbers without currency symbols.`;

export type ParseResult = { ok: true; data: ReceiptExtraction } | { ok: false; error: string };

export async function parseReceiptImage(args: {
  client: Anthropic;
  model: string;
  image: Buffer;
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  knownProducts: string[];
}): Promise<ParseResult> {
  const known = args.knownProducts.slice(0, 400);
  const productHint = known.length
    ? `Household products (use one of these names in matched_product when it is clearly the same product):\n${known.map((n) => `- ${n}`).join('\n')}`
    : 'The household has no saved products yet, so matched_product should be null.';

  try {
    const response = await args.client.beta.messages.parse({
      model: args.model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'low', format: zodOutputFormat(ReceiptExtraction) },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: args.mediaType, data: args.image.toString('base64') } },
            { type: 'text', text: `${productHint}\n\nExtract this receipt.` },
          ],
        },
      ],
    });

    if (response.stop_reason === 'refusal') return { ok: false, error: 'The receipt could not be read. Try another photo.' };
    if (response.stop_reason === 'max_tokens') return { ok: false, error: 'This receipt is too long to read in one photo. Try photographing it in parts.' };
    if (!response.parsed_output) return { ok: false, error: 'Could not read the receipt. Try a sharper, well-lit photo.' };
    return { ok: true, data: response.parsed_output };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: 'The server’s Anthropic API key is invalid.' };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: 'Receipt reading is busy right now. Try again in a minute.' };
    if (e instanceof Anthropic.BadRequestError) return { ok: false, error: 'That image could not be processed. Try a JPEG or PNG photo.' };
    if (e instanceof Anthropic.APIError) return { ok: false, error: `Receipt reading failed (${e.status ?? 'network'}). Try again.` };
    console.error('receipt parse failed', e);
    return { ok: false, error: 'Receipt reading failed. Try again.' };
  }
}
