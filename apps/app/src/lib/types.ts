/** Shape returned by GET /api/kroger/search (mirrors the server's KrogerProduct). */
export type KrogerProductResult = {
  productId: string;
  description: string;
  brand: string | null;
  size: string | null;
  price: number | null;
  regularPrice: number | null;
  imageUrl: string | null;
};
