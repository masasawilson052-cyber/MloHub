import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';

const DAILY_LIMIT = 20;

interface DraftDish {
  name: string;
  nameSw: string;
  descriptionEn: string;
  descriptionSw: string;
  priceTzs: number | null;
  category: string;
}

function getAiConfig(): { enabled: boolean; provider: 'gemini' | 'openai' | null; apiKey: string | null } {
  const flagEnabled = (Deno.env.get('MENU_IMPORT_ENABLED') || '').toLowerCase() === 'true';
  const geminiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  const openaiKey = (Deno.env.get('OPENAI_API_KEY') || '').trim();
  if (!flagEnabled) return { enabled: false, provider: null, apiKey: null };
  if (geminiKey) return { enabled: true, provider: 'gemini', apiKey: geminiKey };
  if (openaiKey) return { enabled: true, provider: 'openai', apiKey: openaiKey };
  return { enabled: false, provider: null, apiKey: null };
}

function extractJsonObject(raw: string): any {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('AI response did not contain valid JSON.');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function callVisionMenuExtract(params: {
  provider: 'gemini' | 'openai';
  apiKey: string;
  imageBase64: string;
  mimeType: string;
}): Promise<DraftDish[]> {
  const prompt =
    'Read this Tanzanian restaurant paper menu photo. Return ONLY a JSON object {"dishes":[{"name":"English dish name","nameSw":"Swahili dish name","descriptionEn":"Short appetizing 1-sentence English description","descriptionSw":"Maelezo mafupi ya Kiswahili","priceTzs":8500,"category":"Main Dishes"}]}. ' +
    'If a price is not clearly legible on the photo, set priceTzs to null (NEVER invent prices). Max 40 dishes.';

  let text = '';
  if (params.provider === 'gemini') {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(params.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: params.mimeType, data: params.imageBase64 } },
              ],
            },
          ],
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
        }),
      }
    );
    if (!res.ok) throw new Error(`Vision API error (HTTP ${res.status})`);
    const json = await res.json();
    text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: { url: `data:${params.mimeType};base64,${params.imageBase64}` },
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Vision API error (HTTP ${res.status})`);
    const json = await res.json();
    text = json?.choices?.[0]?.message?.content || '';
  }

  const parsed = extractJsonObject(text);
  const rawDishes = Array.isArray(parsed?.dishes) ? parsed.dishes : [];
  return rawDishes
    .slice(0, 40)
    .map((d: any) => ({
      name: String(d?.name || d?.nameSw || '').trim(),
      nameSw: String(d?.nameSw || d?.name || '').trim(),
      descriptionEn: String(d?.descriptionEn || '').trim(),
      descriptionSw: String(d?.descriptionSw || '').trim(),
      priceTzs:
        typeof d?.priceTzs === 'number' && Number.isFinite(d.priceTzs) && d.priceTzs > 0
          ? Math.round(d.priceTzs)
          : null,
      category: String(d?.category || 'Main Dishes').trim(),
    }))
    .filter((d: DraftDish) => d.name.length > 0);
}

async function callDescribeDish(params: {
  provider: 'gemini' | 'openai';
  apiKey: string;
  dishName: string;
  cuisine?: string;
}): Promise<{ descriptionEn: string; descriptionSw: string }> {
  const prompt =
    `Write a concise, honest 1-sentence menu description (max 140 chars) in both English and natural Tanzanian Swahili for the dish "${params.dishName}"` +
    (params.cuisine ? ` (${params.cuisine} cuisine)` : '') +
    '. Return ONLY JSON: {"descriptionEn":"...","descriptionSw":"..."}. Never invent prices or ingredients not implied by the dish name.';

  let text = '';
  if (params.provider === 'gemini') {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(params.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
        }),
      }
    );
    if (!res.ok) throw new Error(`AI text error (HTTP ${res.status})`);
    const json = await res.json();
    text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.4,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`AI text error (HTTP ${res.status})`);
    const json = await res.json();
    text = json?.choices?.[0]?.message?.content || '';
  }

  const parsed = extractJsonObject(text);
  return {
    descriptionEn: String(parsed?.descriptionEn || '').trim(),
    descriptionSw: String(parsed?.descriptionSw || '').trim(),
  };
}

Deno.serve(withObserve('menu-from-photo', async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { success: false, error: 'METHOD_NOT_ALLOWED' });

  try {
    const auth = req.headers.get('Authorization');
    if (!auth?.startsWith('Bearer ')) {
      return reply(401, { success: false, error: 'UNAUTHORIZED' });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      return reply(500, { success: false, error: 'SERVER_CONFIGURATION_ERROR' });
    }

    const token = auth.slice(7);
    const authClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user }, error: userErr } = await authClient.auth.getUser(token);
    if (userErr || !user) {
      return reply(401, { success: false, error: 'INVALID_SESSION' });
    }

    const body = await req.json().catch(() => ({}));
    const mode = String(body?.mode || 'photo').toLowerCase();
    const restaurantId = String(body?.restaurantId || '').trim();
    if (!restaurantId) {
      return reply(400, { success: false, error: 'RESTAURANT_ID_REQUIRED' });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // Enforce restaurant membership (OWNER / MANAGER / MANAGE_MENU or admin)
    const { data: profile } = await adminClient
      .from('profiles')
      .select('role, roles')
      .eq('id', user.id)
      .maybeSingle();
    const isAdmin =
      profile?.role === 'ADMIN' ||
      profile?.role === 'SUPER_ADMIN' ||
      (Array.isArray(profile?.roles) &&
        (profile.roles.includes('ADMIN') || profile.roles.includes('SUPER_ADMIN')));

    if (!isAdmin) {
      const { data: member } = await adminClient
        .from('restaurant_members')
        .select('role, permissions, is_active')
        .eq('restaurant_id', restaurantId)
        .eq('user_id', user.id)
        .eq('is_active', true)
        .maybeSingle();

      const perms = Array.isArray(member?.permissions) ? member.permissions : [];
      const canManageMenu =
        Boolean(member) &&
        (member!.role === 'OWNER' ||
          member!.role === 'MANAGER' ||
          perms.includes('ALL') ||
          perms.includes('MANAGE_MENU'));

      if (!canManageMenu) {
        return reply(403, {
          success: false,
          error: 'FORBIDDEN',
          message: 'Only active restaurant members with menu permission can use menu import.',
        });
      }
    }

    const aiConfig = getAiConfig();

    // Status probe: tells client whether to show or hide AI buttons (never broken if key/flag missing)
    if (mode === 'status') {
      return reply(200, {
        success: true,
        enabled: aiConfig.enabled,
        dailyLimit: DAILY_LIMIT,
      });
    }

    if (!aiConfig.enabled || !aiConfig.provider || !aiConfig.apiKey) {
      return reply(503, {
        success: false,
        error: 'MENU_IMPORT_DISABLED',
        message: 'Menu import is not enabled on this environment.',
      });
    }

    // Consume rate limit (20 calls per restaurant per day)
    const { data: quota, error: quotaErr } = await adminClient.rpc('consume_ai_menu_import_quota', {
      p_restaurant_id: restaurantId,
      p_user_id: user.id,
      p_mode: mode === 'describe' ? 'DESCRIBE' : 'PHOTO',
      p_daily_limit: DAILY_LIMIT,
    });
    if (quotaErr) {
      return reply(403, { success: false, error: 'QUOTA_CHECK_FAILED', message: quotaErr.message });
    }
    if (!quota?.allowed) {
      return reply(429, {
        success: false,
        error: 'DAILY_QUOTA_EXCEEDED',
        message: `Daily AI limit (${DAILY_LIMIT} calls/day) reached for this restaurant.`,
        remainingToday: 0,
      });
    }

    if (mode === 'describe') {
      const dishName = String(body?.dishName || '').trim();
      if (!dishName) {
        return reply(400, { success: false, error: 'DISH_NAME_REQUIRED' });
      }
      const desc = await callDescribeDish({
        provider: aiConfig.provider,
        apiKey: aiConfig.apiKey,
        dishName,
        cuisine: body?.cuisine ? String(body.cuisine) : undefined,
      });
      // NEVER writes to menu_items — owner edits & approves in UI
      return reply(200, {
        success: true,
        ...desc,
        remainingToday: quota.remaining_today,
      });
    }

    // Default mode: 'photo' -> extract draft dishes from paper menu photo
    const imageBase64 = String(body?.imageBase64 || '').trim();
    const mimeType = String(body?.mimeType || 'image/jpeg').trim();
    if (!imageBase64 || imageBase64.length > 8_000_000) {
      return reply(400, { success: false, error: 'INVALID_IMAGE', message: 'Provide a valid base64 menu photo under 6 MB.' });
    }

    const dishes = await callVisionMenuExtract({
      provider: aiConfig.provider,
      apiKey: aiConfig.apiKey,
      imageBase64,
      mimeType,
    });

    // NEVER writes to menu_items — returns drafts for owner review & confirmation
    return reply(200, {
      success: true,
      dishes,
      remainingToday: quota.remaining_today,
    });
  } catch (err: any) {
    return reply(500, {
      success: false,
      error: 'MENU_IMPORT_ERROR',
      message: err?.message || 'Failed to process menu import request.',
    });
  }
}));
