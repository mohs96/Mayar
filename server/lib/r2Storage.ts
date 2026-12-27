import fs from 'node:fs';
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { CANONICAL_MIME_ALLOWLIST, isValidR2ObjectKey } from './fileValidator';

function cleanEnvValue(raw: unknown): string {
  let value = String(raw ?? '').replace(/[\r\n\uFEFF]/g, '').trim();
  while (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

function stripRepeatedProtocols(input: string): string {
  let out = input.trim();
  while (/^https?:\/\//i.test(out)) {
    out = out.replace(/^https?:\/\//i, '').trim();
  }
  // Also handle malformed values like "https:abc" or "https:/abc"
  out = out.replace(/^https?:\/+/i, '').replace(/^https?:/i, '').trim();
  return out;
}

function normalizeAccountId(rawAccountId: string): string {
  let cleaned = cleanEnvValue(rawAccountId);
  if (!cleaned) return '';
  // Guard against pasting a full endpoint URL (even with repeated https://) into R2_ACCOUNT_ID
  cleaned = stripRepeatedProtocols(cleaned);
  cleaned = cleaned.split(/[/?#]/)[0] || '';
  cleaned = cleaned.replace(/\.r2\.cloudflarestorage\.com$/i, '');
  cleaned = cleaned.replace(/\.eu\.r2\.cloudflarestorage\.com$/i, '');
  cleaned = cleaned.trim();
  // Valid Cloudflare account IDs are alphanumeric (typically 32-char hex); reject protocol fragments like "https:"
  if (!cleaned || !/^[a-zA-Z0-9-]+$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function normalizeR2Endpoint(rawEndpoint: string, normalizedAccountId: string, bucketName: string): string {
  const cleanedEndpoint = cleanEnvValue(rawEndpoint);
  if (!cleanedEndpoint) {
    return normalizedAccountId
      ? `https://${normalizedAccountId}.r2.cloudflarestorage.com`
      : '';
  }

  const stripped = stripRepeatedProtocols(cleanedEndpoint).replace(/\/+$/, '');
  if (!stripped) {
    return normalizedAccountId
      ? `https://${normalizedAccountId}.r2.cloudflarestorage.com`
      : '';
  }

  const candidate = `https://${stripped}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (!parsed.hostname || parsed.hostname === 'https' || parsed.hostname === 'http') {
      return '';
    }

    // Standard Cloudflare R2 S3 API endpoints must never include a bucket path suffix
    if (/\.r2\.cloudflarestorage\.com$/i.test(parsed.hostname)) {
      return parsed.origin;
    }

    // For custom S3 endpoints, strip trailing slashes and any accidental trailing bucket suffix
    let pathname = parsed.pathname.replace(/\/+$/, '');
    if (bucketName) {
      const escapedBucket = bucketName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      pathname = pathname.replace(new RegExp(`/${escapedBucket}$`), '');
    }
    return `${parsed.origin}${pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

interface ResolvedR2Env {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpoint: string;
  rawEndpointProvided: boolean;
  signedUrlTtlSeconds: number;
  fingerprint: string;
}

function readR2Env(): ResolvedR2Env {
  const accountId = normalizeAccountId(process.env.R2_ACCOUNT_ID || '');
  const accessKeyId = cleanEnvValue(process.env.R2_ACCESS_KEY_ID);
  const secretAccessKey = cleanEnvValue(process.env.R2_SECRET_ACCESS_KEY);
  const bucketName = cleanEnvValue(process.env.R2_BUCKET_NAME);
  const rawEndpoint = cleanEnvValue(process.env.R2_ENDPOINT);
  const endpoint = normalizeR2Endpoint(rawEndpoint, accountId, bucketName);
  const rawTtl = cleanEnvValue(process.env.R2_SIGNED_URL_TTL_SECONDS);
  const signedUrlTtlSeconds = Math.min(
    3600,
    Math.max(60, Number(rawTtl || 300) || 300)
  );

  // Safe non-secret fingerprint used only to refresh cached S3Client if config changes
  const fingerprint = `${endpoint}|${bucketName}|${accessKeyId.length}|${secretAccessKey.length}`;

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    endpoint,
    rawEndpointProvided: Boolean(rawEndpoint),
    signedUrlTtlSeconds,
    fingerprint,
  };
}

let cachedR2Client: S3Client | null = null;
let cachedR2Fingerprint = '';

function isValidHttpsEndpoint(urlStr: string): boolean {
  if (!urlStr) return false;
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname) && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}

export function getR2ConfigurationStatus(): {
  configured: boolean;
  bucketConfigured: boolean;
  endpointValid: boolean;
  signedUrlTtlSeconds: number;
  missingKeys: string[];
  missingEnvNames: string[];
} {
  const env = readR2Env();
  const missingKeys: string[] = [];
  const missingEnvNames: string[] = [];

  if (!env.endpoint) {
    missingKeys.push('R2_ACCOUNT_ID (أو R2_ENDPOINT)');
    missingEnvNames.push('R2_ACCOUNT_ID');
    missingEnvNames.push('R2_ENDPOINT');
  } else if (!isValidHttpsEndpoint(env.endpoint)) {
    missingKeys.push(env.rawEndpointProvided ? 'R2_ENDPOINT (صيغة HTTPS غير صالحة)' : 'R2_ACCOUNT_ID (صيغة غير صالحة)');
    missingEnvNames.push(env.rawEndpointProvided ? 'R2_ENDPOINT' : 'R2_ACCOUNT_ID');
  }

  if (!env.accessKeyId) {
    missingKeys.push('R2_ACCESS_KEY_ID');
    missingEnvNames.push('R2_ACCESS_KEY_ID');
  }
  if (!env.secretAccessKey) {
    missingKeys.push('R2_SECRET_ACCESS_KEY');
    missingEnvNames.push('R2_SECRET_ACCESS_KEY');
  }
  if (!env.bucketName) {
    missingKeys.push('R2_BUCKET_NAME');
    missingEnvNames.push('R2_BUCKET_NAME');
  }

  const endpointValid = isValidHttpsEndpoint(env.endpoint);
  const configured =
    Boolean(env.endpoint && env.accessKeyId && env.secretAccessKey && env.bucketName) &&
    endpointValid;

  return {
    configured,
    bucketConfigured: Boolean(env.bucketName),
    endpointValid,
    signedUrlTtlSeconds: env.signedUrlTtlSeconds,
    missingKeys,
    missingEnvNames,
  };
}

export function getR2BucketName(): string {
  return readR2Env().bucketName;
}

export function getR2SanitizedHostOnly(): string | null {
  const endpoint = readR2Env().endpoint;
  if (!endpoint) return null;
  try {
    return new URL(endpoint).hostname;
  } catch {
    return null;
  }
}

/**
 * Strictly server-only Cloudflare R2 S3-compatible client.
 * Credentials never leave the server process.
 */
function getR2Client(): { client: S3Client; env: ResolvedR2Env } {
  const env = readR2Env();
  const status = getR2ConfigurationStatus();
  if (!status.configured) {
    const err = new Error(
      `R2_NOT_CONFIGURED: missing or invalid env [${status.missingEnvNames.join(', ')}]`
    );
    err.name = 'R2ConfigurationError';
    throw err;
  }

  if (!cachedR2Client || cachedR2Fingerprint !== env.fingerprint) {
    cachedR2Client = new S3Client({
      region: 'auto',
      endpoint: env.endpoint,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: env.accessKeyId,
        secretAccessKey: env.secretAccessKey,
      },
    });
    cachedR2Fingerprint = env.fingerprint;
  }
  return { client: cachedR2Client, env };
}

export async function uploadFileStreamToR2(params: {
  objectKey: string;
  filePath: string;
  contentType: string;
  contentLength: number;
  metadata?: Record<string, string>;
}): Promise<{ bucket: string; objectKey: string; etag: string | null }> {
  const { client, env } = getR2Client();
  const stream = fs.createReadStream(params.filePath);

  const uploader = new Upload({
    client,
    params: {
      Bucket: env.bucketName,
      Key: params.objectKey,
      Body: stream,
      ContentType: params.contentType,
      ContentLength: params.contentLength,
      Metadata: params.metadata,
    },
    queueSize: 3,
    partSize: 10 * 1024 * 1024, // 10 MiB multipart threshold/chunks for large PDFs
    leavePartsOnError: false,
  });

  const result = await uploader.done();
  return {
    bucket: env.bucketName,
    objectKey: params.objectKey,
    etag: typeof result?.ETag === 'string' ? result.ETag.replace(/"/g, '') : null,
  };
}

export async function headObjectInR2(objectKey: string): Promise<{
  exists: boolean;
  contentLength?: number;
  etag?: string | null;
}> {
  const { client, env } = getR2Client();
  try {
    const res = await client.send(
      new HeadObjectCommand({
        Bucket: env.bucketName,
        Key: objectKey,
      })
    );
    return {
      exists: true,
      contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : undefined,
      etag: typeof res.ETag === 'string' ? res.ETag.replace(/"/g, '') : null,
    };
  } catch (err: any) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') {
      return { exists: false };
    }
    throw err;
  }
}

export async function deleteObjectFromR2(objectKey: string): Promise<void> {
  if (!objectKey) return;
  const { client, env } = getR2Client();
  await client.send(
    new DeleteObjectCommand({
      Bucket: env.bucketName,
      Key: objectKey,
    })
  );
}

/**
 * Generates a short-lived temporary Presigned URL for private Cloudflare R2 objects.
 */
export async function createPresignedR2DownloadUrl(params: {
  objectKey: string;
  fileName: string;
  mimeType: string;
  expectedBucket?: string;
  disposition?: 'inline' | 'attachment';
  expiresInSeconds?: number;
}): Promise<{
  url: string;
  expiresInSeconds: number;
  expiresAt: string;
}> {
  if (!isValidR2ObjectKey(params.objectKey)) {
    throw new Error('INVALID_R2_OBJECT_KEY');
  }
  const normalizedMime = String(params.mimeType || '').trim().toLowerCase();
  if (!CANONICAL_MIME_ALLOWLIST.has(normalizedMime)) {
    throw new Error('INVALID_MIME_TYPE');
  }

  const { client, env } = getR2Client();
  if (params.expectedBucket !== undefined && params.expectedBucket !== env.bucketName) {
    throw new Error('INVALID_R2_BUCKET');
  }

  const ttl = Math.min(
    900,
    Math.max(60, Number(params.expiresInSeconds || env.signedUrlTtlSeconds) || env.signedUrlTtlSeconds)
  );
  const mode = params.disposition === 'attachment' ? 'attachment' : 'inline';

  const cleanedDisplayName =
    String(params.fileName || '')
      .replace(/[\x00-\x1F\x7F-\x9F]+/g, '_')
      .trim() || 'file';
  const safeAsciiName =
    cleanedDisplayName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;\r\n]/g, '_').trim() || 'file';
  const encodedUtf8Name = encodeURIComponent(cleanedDisplayName);

  const command = new GetObjectCommand({
    Bucket: env.bucketName,
    Key: params.objectKey,
    ResponseContentType: normalizedMime,
    ResponseContentDisposition: `${mode}; filename="${safeAsciiName}"; filename*=UTF-8''${encodedUtf8Name}`,
    ResponseCacheControl: 'private, no-store, max-age=0',
  });

  const url = await getSignedUrl(client, command, { expiresIn: ttl });
  return {
    url,
    expiresInSeconds: ttl,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

/**
 * Generates a short-lived Presigned PUT URL for direct browser-to-R2 uploads,
 * bypassing Vercel's 4.5MB Serverless Function body cap and ephemeral disk.
 */
export async function createPresignedR2UploadUrl(params: {
  objectKey: string;
  mimeType: string;
  contentLength: number;
  metadata?: Record<string, string>;
  expiresInSeconds?: number;
}): Promise<{
  url: string;
  bucket: string;
  objectKey: string;
  expiresInSeconds: number;
  expiresAt: string;
}> {
  if (!isValidR2ObjectKey(params.objectKey)) {
    throw new Error('INVALID_R2_OBJECT_KEY');
  }
  const normalizedMime = String(params.mimeType || '').trim().toLowerCase();
  if (!CANONICAL_MIME_ALLOWLIST.has(normalizedMime)) {
    throw new Error('INVALID_MIME_TYPE');
  }
  if (!Number.isFinite(params.contentLength) || params.contentLength <= 0) {
    throw new Error('INVALID_CONTENT_LENGTH');
  }

  const { client, env } = getR2Client();
  const ttl = Math.min(
    900,
    Math.max(120, Number(params.expiresInSeconds || 600) || 600)
  );

  const command = new PutObjectCommand({
    Bucket: env.bucketName,
    Key: params.objectKey,
    ContentType: normalizedMime,
    ContentLength: Math.floor(params.contentLength),
    ...(params.metadata ? { Metadata: params.metadata } : {}),
  });

  const url = await getSignedUrl(client, command, { expiresIn: ttl });
  return {
    url,
    bucket: env.bucketName,
    objectKey: params.objectKey,
    expiresInSeconds: ttl,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}


