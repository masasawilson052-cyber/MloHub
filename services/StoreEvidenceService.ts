import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  StoreEvidenceKind,
  StoreEvidenceStatus,
  RestaurantStoreEvidence,
  ApplicationDuplicateFlag,
  PublicRestaurantVerification,
} from '../types/domain';

export const STORE_EVIDENCE_BUCKET = 'store-evidence';
export const MAX_STORE_PHOTO_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MB
export const MAX_STORE_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_STORE_VIDEO_SECONDS = 60;
export const MIN_RECOMMENDED_VIDEO_SECONDS = 20;

function isWebRuntime(): boolean {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

function getOptionalModule(name: string): any {
  try {
    if (name === 'expo-image-picker') return require('expo-image-picker');
    if (name === 'expo-image-manipulator') return require('expo-image-manipulator');
    if (name === 'expo-location') return require('expo-location');
    if (name === 'expo-crypto') return require('expo-crypto');
  } catch {
    return null;
  }
  return null;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    const expoCrypto = getOptionalModule('expo-crypto');
    if (expoCrypto?.digest) {
      const bytes = new Uint8Array(buffer);
      const digestBuf: ArrayBuffer = await expoCrypto.digest(
        expoCrypto.CryptoDigestAlgorithm.SHA256,
        bytes
      );
      return Array.from(new Uint8Array(digestBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  return null;
}

export interface CapturedStoreMedia {
  uri: string;
  mimeType: string;
  fileName: string;
  durationSeconds?: number | null;
  capturedLat: number | null;
  capturedLng: number | null;
  accuracyM: number | null;
  capturedAt: string;
  liveCapture: boolean;
}

async function readCurrentLocation(): Promise<{
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
}> {
  if (isWebRuntime()) {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracyM: pos.coords.accuracy ?? null,
            }),
          () => resolve({ lat: null, lng: null, accuracyM: null }),
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 15000 }
        );
      });
    }
    return { lat: null, lng: null, accuracyM: null };
  }

  const Location = getOptionalModule('expo-location');
  if (!Location) return { lat: null, lng: null, accuracyM: null };
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm?.status !== 'granted') return { lat: null, lng: null, accuracyM: null };
    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy?.High ?? 4,
    });
    return {
      lat: pos?.coords?.latitude ?? null,
      lng: pos?.coords?.longitude ?? null,
      accuracyM: pos?.coords?.accuracy ?? null,
    };
  } catch {
    return { lat: null, lng: null, accuracyM: null };
  }
}

async function readWebVideoDuration(uri: string): Promise<number | null> {
  if (!isWebRuntime()) return null;
  return new Promise((resolve) => {
    try {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : null;
        resolve(dur);
      };
      video.onerror = () => resolve(null);
      video.src = uri;
    } catch {
      resolve(null);
    }
  });
}

/**
 * Captures real-store photo or walk-through video.
 * - On phones (iOS/Android): CAMERA ONLY via launchCameraAsync (never gallery),
 *   paired with expo-location GPS reading and liveCapture = true.
 * - On web: allows file upload, tries browser geolocation, and ALWAYS marks liveCapture = false.
 */
export async function captureStoreEvidenceMedia(
  kind: StoreEvidenceKind
): Promise<CapturedStoreMedia | null> {
  const isVideo = kind === 'VIDEO';

  if (isWebRuntime()) {
    const picked = await new Promise<{ uri: string; mimeType: string; fileName: string } | null>(
      (resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = isVideo
          ? 'video/mp4,video/quicktime,video/webm'
          : 'image/jpeg,image/png,image/webp';
        let settled = false;
        const done = (val: { uri: string; mimeType: string; fileName: string } | null) => {
          if (!settled) {
            settled = true;
            resolve(val);
          }
        };
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) return done(null);
          done({
            uri: URL.createObjectURL(file),
            mimeType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
            fileName: file.name,
          });
        };
        input.oncancel = () => done(null);
        input.click();
      }
    );
    if (!picked) return null;

    const [coords, durationSeconds] = await Promise.all([
      readCurrentLocation(),
      isVideo ? readWebVideoDuration(picked.uri) : Promise.resolve(null),
    ]);

    if (isVideo && durationSeconds != null && durationSeconds > MAX_STORE_VIDEO_SECONDS) {
      throw new Error(`Video is ${Math.round(durationSeconds)}s long. Maximum length is 60 seconds.`);
    }

    return {
      uri: picked.uri,
      mimeType: picked.mimeType,
      fileName: picked.fileName,
      durationSeconds,
      capturedLat: coords.lat,
      capturedLng: coords.lng,
      accuracyM: coords.accuracyM,
      capturedAt: new Date().toISOString(),
      liveCapture: false, // Web file uploads are always marked 'not captured live'
    };
  }

  // Native iOS / Android: strictly CAMERA ONLY (never launchImageLibraryAsync)
  const picker = getOptionalModule('expo-image-picker');
  if (!picker) throw new Error('Camera is unavailable on this device.');

  const camPerm = await picker.requestCameraPermissionsAsync();
  if (!camPerm?.granted) {
    throw new Error('Camera permission is required to capture live store evidence.');
  }

  const locationPromise = readCurrentLocation();
  const result = await picker.launchCameraAsync({
    mediaTypes: isVideo ? ['videos'] : ['images'],
    allowsEditing: false,
    quality: 0.8,
    ...(isVideo ? { videoMaxDuration: MAX_STORE_VIDEO_SECONDS, videoQuality: 1 } : {}),
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const coords = await locationPromise;
  const durationSeconds =
    isVideo && typeof asset.duration === 'number'
      ? Math.round((asset.duration > 1000 ? asset.duration / 1000 : asset.duration) * 10) / 10
      : null;

  if (isVideo && durationSeconds != null && durationSeconds > MAX_STORE_VIDEO_SECONDS) {
    throw new Error(`Video is ${Math.round(durationSeconds)}s long. Maximum length is 60 seconds.`);
  }

  return {
    uri: asset.uri,
    mimeType: asset.mimeType || (isVideo ? 'video/mp4' : 'image/jpeg'),
    fileName: asset.fileName || `${kind.toLowerCase()}.${isVideo ? 'mp4' : 'jpg'}`,
    durationSeconds,
    capturedLat: coords.lat,
    capturedLng: coords.lng,
    accuracyM: coords.accuracyM,
    capturedAt: new Date().toISOString(),
    liveCapture: true,
  };
}

async function preparePhotoBuffer(uri: string, mimeType: string): Promise<{ buffer: ArrayBuffer; mimeType: string }> {
  const res = await fetch(uri);
  if (!res.ok) throw new Error('Could not read captured photo.');
  const origBuf = await res.arrayBuffer();
  if (origBuf.byteLength <= MAX_STORE_PHOTO_BYTES) {
    return { buffer: origBuf, mimeType: mimeType || 'image/jpeg' };
  }

  if (isWebRuntime()) {
    const blob = new Blob([origBuf], { type: mimeType || 'image/jpeg' });
    const bitmapUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not compress captured photo.'));
        el.src = bitmapUrl;
      });
      for (const attempt of [
        { maxWidth: 1600, quality: 0.78 },
        { maxWidth: 1280, quality: 0.68 },
        { maxWidth: 1024, quality: 0.56 },
      ]) {
        const scale = img.width > attempt.maxWidth ? attempt.maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const outBlob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', attempt.quality));
        if (outBlob && outBlob.size <= MAX_STORE_PHOTO_BYTES) {
          return { buffer: await outBlob.arrayBuffer(), mimeType: 'image/jpeg' };
        }
      }
      throw new Error('Photo exceeds 1.5 MB after compression.');
    } finally {
      URL.revokeObjectURL(bitmapUrl);
    }
  }

  const manipulator = getOptionalModule('expo-image-manipulator');
  if (manipulator?.manipulateAsync) {
    for (const attempt of [
      { width: 1600, compress: 0.75 },
      { width: 1280, compress: 0.62 },
      { width: 1024, compress: 0.52 },
    ]) {
      const out = await manipulator.manipulateAsync(
        uri,
        [{ resize: { width: attempt.width } }],
        { compress: attempt.compress, format: manipulator.SaveFormat.JPEG }
      );
      const cRes = await fetch(out.uri);
      const cBuf = await cRes.arrayBuffer();
      if (cBuf.byteLength <= MAX_STORE_PHOTO_BYTES) {
        return { buffer: cBuf, mimeType: 'image/jpeg' };
      }
    }
  }
  throw new Error('Photo exceeds 1.5 MB limit.');
}

async function uploadWithProgress(params: {
  storagePath: string;
  buffer: ArrayBuffer;
  contentType: string;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const { storagePath, buffer, contentType, onProgress } = params;
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  const baseUrl: string | undefined = (supabase as any)?.supabaseUrl;
  const apiKey: string | undefined = (supabase as any)?.supabaseKey;

  if (typeof XMLHttpRequest !== 'undefined' && accessToken && baseUrl && apiKey && onProgress) {
    const endpoint = `${baseUrl}/storage/v1/object/${STORE_EVIDENCE_BUCKET}/${storagePath}`;
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', endpoint, true);
      xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
      xhr.setRequestHeader('apikey', apiKey);
      xhr.setRequestHeader('Content-Type', contentType);
      xhr.setRequestHeader('x-upsert', 'true');
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          resolve();
        } else {
          reject(new Error(`Upload failed (HTTP ${xhr.status}): ${xhr.responseText || 'Storage error'}`));
        }
      };
      xhr.onerror = () => reject(new Error('Network error while uploading media. Tap Retry.'));
      xhr.send(new Blob([buffer], { type: contentType }));
    });
    return;
  }

  onProgress?.(25);
  const { error } = await supabase.storage.from(STORE_EVIDENCE_BUCKET).upload(storagePath, buffer, {
    contentType,
    upsert: true,
  });
  if (error) throw new Error(error.message || 'Store evidence upload failed.');
  onProgress?.(100);
}

function mapEvidenceRow(row: any): RestaurantStoreEvidence {
  return {
    id: row.id,
    applicationId: row.application_id,
    restaurantId: row.restaurant_id ?? null,
    ownerUserId: row.owner_user_id,
    kind: row.kind as StoreEvidenceKind,
    storagePath: row.storage_path,
    fileSha256: row.file_sha256 ?? null,
    fileSizeBytes: row.file_size_bytes ?? null,
    durationSeconds: row.duration_seconds != null ? Number(row.duration_seconds) : null,
    capturedLat: row.captured_lat != null ? Number(row.captured_lat) : null,
    capturedLng: row.captured_lng != null ? Number(row.captured_lng) : null,
    accuracyM: row.accuracy_m != null ? Number(row.accuracy_m) : null,
    capturedAt: row.captured_at ?? null,
    liveCapture: Boolean(row.live_capture),
    distanceFromPinM: row.distance_from_pin_m != null ? Number(row.distance_from_pin_m) : null,
    status: row.status as StoreEvidenceStatus,
    rejectReason: row.reject_reason ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Compresses/validates media, uploads to private 'store-evidence' bucket with progress,
 * and inserts the metadata row into public.restaurant_store_evidence.
 * distance_from_pin_m is ALWAYS computed by the database trigger.
 */
export async function uploadAndRecordStoreEvidence(params: {
  userId: string;
  applicationId: string;
  kind: StoreEvidenceKind;
  media: CapturedStoreMedia;
  onProgress?: (percent: number) => void;
}): Promise<RestaurantStoreEvidence> {
  if (!isSupabaseConfigured()) {
    throw new Error('Store evidence upload service unavailable.');
  }

  const isVideo = params.kind === 'VIDEO';
  let buffer: ArrayBuffer;
  let finalMime = params.media.mimeType;

  if (isVideo) {
    if (params.media.durationSeconds != null && params.media.durationSeconds > MAX_STORE_VIDEO_SECONDS) {
      throw new Error('Walk-through video must be 60 seconds or shorter.');
    }
    const res = await fetch(params.media.uri);
    if (!res.ok) throw new Error('Could not read recorded video file.');
    buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_STORE_VIDEO_BYTES) {
      throw new Error('Video exceeds 15 MB limit. Please record a shorter or lower-resolution video.');
    }
    finalMime = finalMime.startsWith('video/') ? finalMime : 'video/mp4';
  } else {
    const prepared = await preparePhotoBuffer(params.media.uri, finalMime);
    buffer = prepared.buffer;
    finalMime = prepared.mimeType;
  }

  const fileHash = await sha256Hex(buffer);
  const ext = isVideo
    ? finalMime.includes('webm')
      ? 'webm'
      : finalMime.includes('quicktime')
      ? 'mov'
      : 'mp4'
    : finalMime.includes('png')
    ? 'png'
    : finalMime.includes('webp')
    ? 'webp'
    : 'jpg';

  const storagePath = `${params.userId}/${params.applicationId}/${params.kind}/${generateUuid()}.${ext}`;

  await uploadWithProgress({
    storagePath,
    buffer,
    contentType: finalMime,
    onProgress: params.onProgress,
  });

  const { data, error } = await supabase
    .from('restaurant_store_evidence')
    .insert({
      application_id: params.applicationId,
      owner_user_id: params.userId,
      kind: params.kind,
      storage_path: storagePath,
      file_sha256: fileHash,
      file_size_bytes: buffer.byteLength,
      duration_seconds: params.media.durationSeconds ?? null,
      captured_lat: params.media.capturedLat,
      captured_lng: params.media.capturedLng,
      accuracy_m: params.media.accuracyM,
      captured_at: params.media.capturedAt,
      live_capture: params.media.liveCapture,
    })
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to save store evidence record.');
  }

  return mapEvidenceRow(data);
}

export async function listStoreEvidenceForApplication(
  applicationId: string
): Promise<RestaurantStoreEvidence[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabase
    .from('restaurant_store_evidence')
    .select('*')
    .eq('application_id', applicationId)
    .order('created_at', { ascending: true });

  if (error) throw new Error(error.message || 'Failed to load store evidence.');
  return (data || []).map(mapEvidenceRow);
}

export async function createSignedStoreEvidenceUrl(
  storagePath: string,
  expiresInSeconds = 900
): Promise<string> {
  if (!isSupabaseConfigured()) throw new Error('Storage unavailable.');
  const { data, error } = await supabase.storage
    .from(STORE_EVIDENCE_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Failed to create signed URL for store evidence.');
  }
  return data.signedUrl;
}

export async function checkApplicationDuplicates(applicationId: string): Promise<{
  applicationId: string;
  flagCount: number;
  flags: ApplicationDuplicateFlag[];
  checkedAt: string;
}> {
  const { data, error } = await supabase.rpc('check_application_duplicates', {
    p_application_id: applicationId,
  });
  if (error) throw new Error(error.message || 'Duplicate check failed.');
  return {
    applicationId: data.application_id,
    flagCount: Number(data.flag_count || 0),
    flags: Array.isArray(data.flags) ? data.flags : [],
    checkedAt: data.checked_at,
  };
}

export async function reviewStoreEvidence(params: {
  evidenceId: string;
  decision: 'ACCEPTED' | 'REJECTED';
  reason?: string;
  publicStorefrontUrl?: string;
}): Promise<{ kitchenVerified: boolean }> {
  const { data, error } = await supabase.rpc('review_restaurant_store_evidence', {
    p_evidence_id: params.evidenceId,
    p_decision: params.decision,
    p_reason: params.reason || null,
    p_public_storefront_url: params.publicStorefrontUrl || null,
  });
  if (error) throw new Error(error.message || 'Failed to review store evidence.');
  return { kitchenVerified: Boolean(data?.kitchen_verified) };
}

export async function getPublicRestaurantVerification(
  restaurantId: string
): Promise<PublicRestaurantVerification | null> {
  if (!isSupabaseConfigured() || !restaurantId) return null;
  const { data, error } = await supabase.rpc('get_public_restaurant_verification', {
    p_restaurant_id: restaurantId,
  });
  if (error || !data) return null;
  return {
    restaurantId: data.restaurant_id,
    kitchenVerified: Boolean(data.kitchen_verified),
    kitchenVerifiedAt: data.kitchen_verified_at ?? null,
    storefrontAccepted: Boolean(data.storefront_accepted),
    kitchenAccepted: Boolean(data.kitchen_accepted),
    videoAccepted: Boolean(data.video_accepted),
    approvedStorefrontUrl: data.approved_storefront_url ?? null,
    lat: data.lat != null ? Number(data.lat) : null,
    lng: data.lng != null ? Number(data.lng) : null,
    address: data.address ?? null,
    neighborhood: data.neighborhood ?? null,
  };
}
