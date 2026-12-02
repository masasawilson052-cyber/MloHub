import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  RestaurantVerificationDocument,
  VerificationDocumentType,
  DocumentVerificationStatus,
} from '../types/domain';

function isWebRuntime(): boolean {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

let imagePickerModule: any = null;
function getImagePicker(): any {
  if (!imagePickerModule) {
    try {
      imagePickerModule = require('expo-image-picker');
    } catch {
      imagePickerModule = null;
    }
  }
  return imagePickerModule;
}

let imageManipulatorModule: any = null;
function getImageManipulator(): any {
  if (!imageManipulatorModule) {
    try {
      imageManipulatorModule = require('expo-image-manipulator');
    } catch {
      imageManipulatorModule = null;
    }
  }
  return imageManipulatorModule;
}

export const VERIFICATION_BUCKET = 'merchant-verification';

export const ALLOWED_VERIFICATION_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const MAX_IMAGE_UPLOAD_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MB target for images
export const MAX_VERIFICATION_FILE_SIZE = 10 * 1024 * 1024; // 10 MB max for PDF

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

async function compressImageWeb(uri: string): Promise<{ buffer: ArrayBuffer; mimeType: string }> {
  const res = await fetch(uri);
  const originalBlob = await res.blob();
  if (originalBlob.size <= MAX_IMAGE_UPLOAD_BYTES) {
    return { buffer: await originalBlob.arrayBuffer(), mimeType: originalBlob.type || 'image/jpeg' };
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('Image exceeds 1.5 MB and could not be compressed on this device.');
  }

  const bitmapUrl = URL.createObjectURL(originalBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read selected image for compression.'));
      el.src = bitmapUrl;
    });

    const attempts = [
      { maxWidth: 1600, quality: 0.78 },
      { maxWidth: 1280, quality: 0.68 },
      { maxWidth: 1024, quality: 0.58 },
      { maxWidth: 800, quality: 0.5 },
    ];

    for (const attempt of attempts) {
      const scale = img.width > attempt.maxWidth ? attempt.maxWidth / img.width : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', attempt.quality)
      );
      if (blob && blob.size <= MAX_IMAGE_UPLOAD_BYTES) {
        return { buffer: await blob.arrayBuffer(), mimeType: 'image/jpeg' };
      }
    }

    throw new Error('Image is still larger than 1.5 MB after compression. Please choose a smaller photo.');
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

async function compressImageNative(uri: string, mimeType: string): Promise<{ buffer: ArrayBuffer; mimeType: string }> {
  const origRes = await fetch(uri);
  const origBuf = await origRes.arrayBuffer();
  if (origBuf.byteLength <= MAX_IMAGE_UPLOAD_BYTES) {
    return { buffer: origBuf, mimeType };
  }

  const manipulator = getImageManipulator();
  if (!manipulator || typeof manipulator.manipulateAsync !== 'function') {
    throw new Error('Image exceeds 1.5 MB and image compression is unavailable.');
  }

  const attempts = [
    { width: 1600, compress: 0.75 },
    { width: 1280, compress: 0.65 },
    { width: 1024, compress: 0.55 },
    { width: 800, compress: 0.48 },
  ];

  for (const attempt of attempts) {
    const out = await manipulator.manipulateAsync(
      uri,
      [{ resize: { width: attempt.width } }],
      { compress: attempt.compress, format: manipulator.SaveFormat.JPEG }
    );
    const compressedRes = await fetch(out.uri);
    const compressedBuf = await compressedRes.arrayBuffer();
    if (compressedBuf.byteLength <= MAX_IMAGE_UPLOAD_BYTES) {
      return { buffer: compressedBuf, mimeType: 'image/jpeg' };
    }
  }

  throw new Error('Image is still larger than 1.5 MB after compression. Please choose a smaller photo.');
}

/**
 * Uploads a legal or operational verification document into the PRIVATE 'merchant-verification' bucket.
 * Compresses images to under 1.5 MB; accepts PDFs up to 10 MB.
 * Never swallows errors or falls back to public buckets.
 */
export async function uploadVerificationDocument(params: {
  userId: string;
  applicationId: string;
  documentType: VerificationDocumentType | string;
  uri: string;
  mimeType: string;
}): Promise<{ path: string }> {
  if (!isSupabaseConfigured()) {
    throw new Error('Verification document storage unavailable');
  }

  const normalizedMime = (params.mimeType || 'image/jpeg').toLowerCase();
  const isPdf = normalizedMime === 'application/pdf' || params.uri.toLowerCase().endsWith('.pdf');
  const isImage = normalizedMime.startsWith('image/');

  if (!isPdf && !isImage) {
    throw new Error('Only image (JPG, PNG, WEBP) or PDF files are accepted.');
  }

  let fileBuffer: ArrayBuffer;
  let finalMime = isPdf ? 'application/pdf' : normalizedMime;

  if (isPdf) {
    const res = await fetch(params.uri);
    if (!res.ok) throw new Error('Could not read selected PDF file.');
    fileBuffer = await res.arrayBuffer();
    if (fileBuffer.byteLength > MAX_VERIFICATION_FILE_SIZE) {
      throw new Error('PDF file exceeds the 10 MB maximum limit.');
    }
  } else {
    const compressed =
      isWebRuntime()
        ? await compressImageWeb(params.uri)
        : await compressImageNative(params.uri, finalMime);
    fileBuffer = compressed.buffer;
    finalMime = compressed.mimeType;
  }

  const ext = isPdf ? 'pdf' : finalMime.includes('png') ? 'png' : finalMime.includes('webp') ? 'webp' : 'jpg';
  const path = `${params.userId}/${params.applicationId}/${params.documentType}/${generateUuid()}.${ext}`;

  const { data, error } = await supabase.storage.from(VERIFICATION_BUCKET).upload(path, fileBuffer, {
    contentType: finalMime,
    upsert: true,
  });

  if (error) {
    throw new Error(error.message || 'Document upload failed. Please try again.');
  }

  return { path: data?.path || path };
}

/**
 * Persists metadata record in public.restaurant_verification_documents table.
 * Never hides DB errors in console.warn or falls back to AsyncStorage/notes.
 */
export async function recordVerificationDocument(params: {
  applicationId?: string;
  restaurantId?: string;
  ownerUserId: string;
  documentType: VerificationDocumentType;
  storagePath: string;
}): Promise<RestaurantVerificationDocument> {
  if (!isSupabaseConfigured()) {
    throw new Error('Verification document service unavailable');
  }

  const row = {
    application_id: params.applicationId || null,
    restaurant_id: params.restaurantId || null,
    owner_user_id: params.ownerUserId,
    document_type: params.documentType,
    storage_path: params.storagePath,
    verification_status: 'PENDING',
  };

  const { data, error } = await supabase
    .from('restaurant_verification_documents')
    .insert(row)
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to save verification document record.');
  }

  return {
    id: data.id,
    applicationId: data.application_id,
    restaurantId: data.restaurant_id,
    ownerUserId: data.owner_user_id,
    documentType: data.document_type as VerificationDocumentType,
    storagePath: data.storage_path,
    verificationStatus: data.verification_status as DocumentVerificationStatus,
    rejectionReason: data.rejection_reason,
    createdAt: data.created_at,
    reviewedAt: data.reviewed_at,
    reviewedBy: data.reviewed_by,
  };
}

/**
 * Lists all verification documents attached to a given application.
 */
export async function listDocumentsForApplication(
  applicationId: string
): Promise<RestaurantVerificationDocument[]> {
  if (!isSupabaseConfigured()) return [];

  const { data, error } = await supabase
    .from('restaurant_verification_documents')
    .select('*')
    .eq('application_id', applicationId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Failed to load application documents: ${error.message}`);
  }

  return (data || []).map((row: any) => ({
    id: row.id,
    applicationId: row.application_id,
    restaurantId: row.restaurant_id,
    ownerUserId: row.owner_user_id,
    documentType: row.document_type as VerificationDocumentType,
    storagePath: row.storage_path,
    verificationStatus: row.verification_status as DocumentVerificationStatus,
    rejectionReason: row.rejection_reason,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    reviewedBy: row.reviewed_by,
  }));
}

/**
 * Lists all verification documents attached to a restaurant tenant.
 */
export async function listDocumentsForRestaurant(
  restaurantId: string
): Promise<RestaurantVerificationDocument[]> {
  if (!isSupabaseConfigured()) return [];

  const { data, error } = await supabase
    .from('restaurant_verification_documents')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Failed to list restaurant documents: ${error.message}`);
  }

  return (data || []).map((row: any) => ({
    id: row.id,
    applicationId: row.application_id,
    restaurantId: row.restaurant_id,
    ownerUserId: row.owner_user_id,
    documentType: row.document_type as VerificationDocumentType,
    storagePath: row.storage_path,
    verificationStatus: row.verification_status as DocumentVerificationStatus,
    rejectionReason: row.rejection_reason,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    reviewedBy: row.reviewed_by,
  }));
}

/**
 * Creates a short-lived presigned URL (15 minutes) for private document inspection.
 */
export async function createTemporaryDocumentAccessUrl(
  storagePath: string,
  expiresInSeconds = 900
): Promise<string> {
  if (!isSupabaseConfigured()) {
    return `https://storage.local.simulated/${storagePath}`;
  }

  const { data, error } = await supabase.storage
    .from(VERIFICATION_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(`Failed to generate signed document URL: ${error?.message || storagePath}`);
  }

  return data.signedUrl;
}

/**
 * Picks an image or PDF verification document.
 * On web, opens a native file input accepting image/* and application/pdf.
 * On native, uses expo-image-picker (images).
 */
export async function pickVerificationDocument(): Promise<{
  uri: string;
  mimeType: string;
  fileName?: string;
} | null> {
  if (isWebRuntime()) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/jpeg,image/png,image/webp,application/pdf';
      let settled = false;
      const done = (val: { uri: string; mimeType: string; fileName?: string } | null) => {
        if (!settled) {
          settled = true;
          resolve(val);
        }
      };
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
          done(null);
          return;
        }
        const uri = URL.createObjectURL(file);
        done({
          uri,
          mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
          fileName: file.name,
        });
      };
      input.oncancel = () => done(null);
      input.click();
    });
  }

  const picker = getImagePicker();
  if (!picker) {
    throw new Error('Document picker is not available on this platform.');
  }

  const res = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 0.85,
  });

  if (res.canceled || !res.assets || res.assets.length === 0) {
    return null;
  }

  const asset = res.assets[0];
  const mimeType = asset.mimeType || (asset.uri.endsWith('.png') ? 'image/png' : 'image/jpeg');

  return {
    uri: asset.uri,
    mimeType,
    fileName: asset.fileName || 'verification_doc',
  };
}

/**
 * Authoritatively reviews a merchant verification document (AAL2 administrator required).
 */
export async function reviewVerificationDocument(
  documentId: string,
  decision: 'VERIFIED' | 'REJECTED',
  reason?: string
): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Verification review service unavailable');
  }

  const { error } = await supabase.rpc('review_restaurant_verification_document', {
    p_document_id: documentId,
    p_decision: decision,
    p_reason: reason || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to review verification document.');
  }
}
