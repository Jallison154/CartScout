import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  Household,
  KrogerLocation,
  ListComparison,
  ListDetail,
  ListItem,
  ListSummary,
  MeResponse,
  PricePoint,
  ProductSuggestion,
  ProductWithPrices,
  Receipt,
  ReceiptSaveBody,
  Store,
} from '@cartscout/shared';
import { api } from './api';

export const qk = {
  me: ['me'] as const,
  stores: ['stores'] as const,
  lists: ['lists'] as const,
  list: (id: number) => ['list', id] as const,
  compare: (id: number) => ['compare', id] as const,
  products: (q: string) => ['products', q] as const,
  product: (id: number) => ['product', id] as const,
  suggest: (q: string) => ['suggest', q] as const,
  receipts: ['receipts'] as const,
  receipt: (id: number) => ['receipt', id] as const,
};

/** Anything price-related affects totals everywhere. */
export function invalidatePrices(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['list'] });
  void qc.invalidateQueries({ queryKey: ['compare'] });
  void qc.invalidateQueries({ queryKey: ['products'] });
  void qc.invalidateQueries({ queryKey: ['product'] });
  void qc.invalidateQueries({ queryKey: qk.lists });
}

// ---------- reads ----------

export const useMe = () => useQuery({ queryKey: qk.me, queryFn: () => api.get<MeResponse>('/me'), staleTime: 60_000 });
export const useStores = () => useQuery({ queryKey: qk.stores, queryFn: () => api.get<Store[]>('/stores'), staleTime: 60_000 });
export const useLists = () => useQuery({ queryKey: qk.lists, queryFn: () => api.get<ListSummary[]>('/lists') });
export const useList = (id: number) => useQuery({ queryKey: qk.list(id), queryFn: () => api.get<ListDetail>(`/lists/${id}`), enabled: id > 0 });
export const useCompare = (id: number) =>
  useQuery({ queryKey: qk.compare(id), queryFn: () => api.get<ListComparison>(`/lists/${id}/compare`), enabled: id > 0 });
export const useProducts = (q: string) =>
  useQuery({ queryKey: qk.products(q), queryFn: () => api.get<ProductWithPrices[]>(`/products?q=${encodeURIComponent(q)}`), placeholderData: (prev) => prev });
export const useProduct = (id: number) =>
  useQuery({
    queryKey: qk.product(id),
    queryFn: () => api.get<ProductWithPrices & { history: PricePoint[] }>(`/products/${id}`),
    enabled: id > 0,
  });
export const useSuggestions = (q: string, enabled: boolean) =>
  useQuery({
    queryKey: qk.suggest(q),
    queryFn: () => api.get<ProductSuggestion[]>(`/products/suggest?q=${encodeURIComponent(q)}`),
    enabled,
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });
export const useReceipts = () => useQuery({ queryKey: qk.receipts, queryFn: () => api.get<Receipt[]>('/receipts') });
export const useReceipt = (id: number) =>
  useQuery({
    queryKey: qk.receipt(id),
    queryFn: () => api.get<Receipt>(`/receipts/${id}`),
    enabled: id > 0,
    // Poll while Claude reads the photo (the websocket usually beats this).
    refetchInterval: (q) => (q.state.data?.status === 'processing' ? 2500 : false),
  });

// ---------- list mutations (optimistic where it matters for feel) ----------

export function useAddItem(listId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { text?: string; productId?: number }) =>
      api.post<{ merged: boolean; item: ListItem; list: ListDetail }>(`/lists/${listId}/items`, body),
    onSuccess: (res) => {
      qc.setQueryData(qk.list(listId), res.list);
      void qc.invalidateQueries({ queryKey: qk.compare(listId) });
      void qc.invalidateQueries({ queryKey: qk.lists });
      void qc.invalidateQueries({ queryKey: ['suggest'] });
    },
  });
}

export function useUpdateItem(listId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, ...patch }: { itemId: number; checked?: boolean; quantity?: number; unit?: string | null; note?: string | null; name?: string }) =>
      api.patch<ListItem>(`/lists/${listId}/items/${itemId}`, patch),
    onMutate: async ({ itemId, ...patch }) => {
      await qc.cancelQueries({ queryKey: qk.list(listId) });
      const prev = qc.getQueryData<ListDetail>(qk.list(listId));
      if (prev && patch.name === undefined) {
        qc.setQueryData<ListDetail>(qk.list(listId), {
          ...prev,
          items: prev.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)),
        });
      }
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(qk.list(listId), ctx.prev),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.list(listId) });
      void qc.invalidateQueries({ queryKey: qk.compare(listId) });
      void qc.invalidateQueries({ queryKey: qk.lists });
    },
  });
}

export function useDeleteItem(listId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (itemId: number) => api.del(`/lists/${listId}/items/${itemId}`),
    onMutate: async (itemId) => {
      await qc.cancelQueries({ queryKey: qk.list(listId) });
      const prev = qc.getQueryData<ListDetail>(qk.list(listId));
      if (prev) qc.setQueryData<ListDetail>(qk.list(listId), { ...prev, items: prev.items.filter((i) => i.id !== itemId) });
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(qk.list(listId), ctx.prev),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.list(listId) });
      void qc.invalidateQueries({ queryKey: qk.compare(listId) });
      void qc.invalidateQueries({ queryKey: qk.lists });
    },
  });
}

export function useListAction(listId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: 'clear-checked' | 'uncheck-all') => api.post<ListDetail>(`/lists/${listId}/${action}`),
    onSuccess: (list) => {
      qc.setQueryData(qk.list(listId), list);
      void qc.invalidateQueries({ queryKey: qk.compare(listId) });
      void qc.invalidateQueries({ queryKey: qk.lists });
    },
  });
}

export function useCreateList() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.post<ListDetail>('/lists', { name }),
    onSuccess: (list) => {
      qc.setQueryData(qk.list(list.id), list);
      void qc.invalidateQueries({ queryKey: qk.lists });
    },
  });
}

export function useRenameList(listId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.patch<ListDetail>(`/lists/${listId}`, { name }),
    onSuccess: (list) => {
      qc.setQueryData(qk.list(listId), list);
      void qc.invalidateQueries({ queryKey: qk.lists });
    },
  });
}

export function useDeleteList() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (listId: number) => api.del(`/lists/${listId}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.lists }),
  });
}

// ---------- prices / products ----------

export function useSetPrice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, storeId, price }: { productId: number; storeId: number; price: number }) =>
      api.post<ProductWithPrices>(`/products/${productId}/prices`, { storeId, price }),
    onSuccess: () => invalidatePrices(qc),
  });
}

export function useDeletePrice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (priceId: number) => api.del(`/prices/${priceId}`),
    onSuccess: () => invalidatePrices(qc),
  });
}

export function useUpdateProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: number; name?: string; category?: string; size?: string | null }) =>
      api.patch<ProductWithPrices>(`/products/${id}`, patch),
    onSuccess: () => invalidatePrices(qc),
  });
}

export function useDeleteProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del(`/products/${id}`),
    onSuccess: () => invalidatePrices(qc),
  });
}

export function useKrogerRefresh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { listId?: number; productIds?: number[] }) => api.post<{ updated: number; notFound: string[] }>('/kroger/refresh', body),
    onSuccess: () => invalidatePrices(qc),
  });
}

export function useKrogerLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, krogerProductId, description }: { productId: number; krogerProductId: string; description: string }) =>
      api.post(`/products/${productId}/kroger`, { krogerProductId, description }),
    onSuccess: () => invalidatePrices(qc),
  });
}

export const krogerLocations = (zip: string) => api.get<KrogerLocation[]>(`/kroger/locations?zip=${encodeURIComponent(zip)}`);

// ---------- stores / household ----------

export function useSaveStore() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id?: number; name?: string; color?: string; krogerLocationId?: string | null; address?: string | null }) =>
      id ? api.patch<Store>(`/stores/${id}`, body) : api.post<Store>('/stores', body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.stores });
      invalidatePrices(qc);
    },
  });
}

export function useDeleteStore() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del(`/stores/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.stores });
      invalidatePrices(qc);
    },
  });
}

export function useUpdateHousehold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: { name?: string; maxStoresPerTrip?: number; minSplitSavings?: number }) => api.patch<Household>('/household', patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.me });
      invalidatePrices(qc);
    },
  });
}

export function useHouseholdAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { kind: 'reset-invite' } | { kind: 'join'; inviteCode: string }) =>
      a.kind === 'join' ? api.post<Household>('/household/join', { inviteCode: a.inviteCode }) : api.post<Household>('/household/invite/reset'),
    onSuccess: (_d, a) => {
      if (a.kind === 'join') qc.clear();
      void qc.invalidateQueries();
    },
  });
}

export function useUpdateMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.patch('/me', { name }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.me }),
  });
}

// ---------- receipts ----------

export function useUploadReceipt() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (form: FormData) => api.upload<Receipt>('/receipts', form),
    onSuccess: (r) => {
      qc.setQueryData(qk.receipt(r.id), r);
      void qc.invalidateQueries({ queryKey: qk.receipts });
    },
  });
}

export function useSaveReceipt(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ReceiptSaveBody) => api.post<{ saved: number; checkedOff: number; receipt: Receipt }>(`/receipts/${id}/save`, body),
    onSuccess: (r) => {
      qc.setQueryData(qk.receipt(id), r.receipt);
      void qc.invalidateQueries({ queryKey: qk.receipts });
      void qc.invalidateQueries({ queryKey: qk.stores });
      invalidatePrices(qc);
    },
  });
}

export function useReceiptAction(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (action: 'retry' | 'delete'): Promise<void> => {
      if (action === 'retry') await api.post<Receipt>(`/receipts/${id}/retry`);
      else await api.del(`/receipts/${id}`);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.receipt(id) });
      void qc.invalidateQueries({ queryKey: qk.receipts });
    },
  });
}
