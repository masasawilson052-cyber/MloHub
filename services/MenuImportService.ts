import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface AiMenuDraftDish {
  id: string;
  name: string;
  nameSw: string;
  descriptionEn: string;
  descriptionSw: string;
  priceTzs: string; // Editable string in UI; owner MUST review/confirm every price before saving
  category: string;
  aiImported?: boolean;
}

export async function checkMenuImportStatus(restaurantId: string): Promise<{
  enabled: boolean;
  dailyLimit: number;
}> {
  if (!isSupabaseConfigured() || !restaurantId) {
    return { enabled: false, dailyLimit: 20 };
  }
  try {
    const { data, error } = await supabase.functions.invoke('menu-from-photo', {
      body: { mode: 'status', restaurantId },
    });
    if (error || !data?.success) {
      return { enabled: false, dailyLimit: 20 };
    }
    return {
      enabled: Boolean(data.enabled),
      dailyLimit: Number(data.dailyLimit || 20),
    };
  } catch {
    return { enabled: false, dailyLimit: 20 };
  }
}

async function fileUriToBase64(uri: string): Promise<string> {
  const res = await fetch(uri);
  if (!res.ok) throw new Error('Could not read menu photo.');
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  if (typeof btoa === 'function') return btoa(binary);
  const gBuf = (globalThis as any).Buffer;
  if (gBuf) return gBuf.from(bytes).toString('base64');
  throw new Error('Base64 encoding unavailable on this runtime.');
}

export async function extractDraftDishesFromPhoto(params: {
  restaurantId: string;
  imageUri: string;
  mimeType: string;
}): Promise<{ dishes: AiMenuDraftDish[]; remainingToday: number }> {
  if (!isSupabaseConfigured()) {
    throw new Error('Menu import service unavailable.');
  }
  const imageBase64 = await fileUriToBase64(params.imageUri);
  const { data, error } = await supabase.functions.invoke('menu-from-photo', {
    body: {
      mode: 'photo',
      restaurantId: params.restaurantId,
      imageBase64,
      mimeType: params.mimeType || 'image/jpeg',
    },
  });

  if (error || !data?.success) {
    throw new Error(data?.message || data?.error || error?.message || 'Could not extract dishes from photo.');
  }

  const raw = Array.isArray(data.dishes) ? data.dishes : [];
  const dishes: AiMenuDraftDish[] = raw.map((d: any, idx: number) => ({
    id: `ai_draft_${Date.now()}_${idx}`,
    name: String(d.name || '').trim(),
    nameSw: String(d.nameSw || d.name || '').trim(),
    descriptionEn: String(d.descriptionEn || '').trim(),
    descriptionSw: String(d.descriptionSw || '').trim(),
    priceTzs: d.priceTzs ? String(d.priceTzs) : '',
    category: String(d.category || 'Main Dishes').trim(),
    aiImported: true,
  }));

  return {
    dishes,
    remainingToday: Number(data.remainingToday ?? 0),
  };
}

export async function generateDishDescription(params: {
  restaurantId: string;
  dishName: string;
  cuisine?: string;
}): Promise<{ descriptionEn: string; descriptionSw: string; remainingToday: number }> {
  if (!isSupabaseConfigured()) {
    throw new Error('Description assistant unavailable.');
  }
  const { data, error } = await supabase.functions.invoke('menu-from-photo', {
    body: {
      mode: 'describe',
      restaurantId: params.restaurantId,
      dishName: params.dishName,
      cuisine: params.cuisine,
    },
  });

  if (error || !data?.success) {
    throw new Error(data?.message || data?.error || error?.message || 'Could not generate dish description.');
  }

  return {
    descriptionEn: String(data.descriptionEn || '').trim(),
    descriptionSw: String(data.descriptionSw || '').trim(),
    remainingToday: Number(data.remainingToday ?? 0),
  };
}
