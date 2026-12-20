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

const R2_ACCOUNT_ID = String(process.env.R2_ACCOUNT_ID || '').trim();
const R2_ACCESS_KEY_ID = String(process.env.R2_ACCESS_KEY_ID || '').trim();
const R2_SECRET_ACCESS_KEY = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
const R2_BUCKET_NAME = String(process.env.R2_BUCKET_NAME || '').trim();
const RAW_R2_ENDPOINT = String(process.env.R2_ENDPOINT || '').trim();

const R2_ENDPOINT = (
  RAW_R2_ENDPOINT || (R2_ACCOUNT_ID ? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : '')
).replace(/\/+$/, '');

const DEFAULT_SIGNED_TTL_SECONDS = Math.min(
  3600,
  Math.max(60, Number(process.env.R2_SIGNED_URL_TTL_SECONDS || 300) || 300)
);

let cachedR2Client: S3Client | null = null;

function isValidHttpsEndpoint(urlStr: string): boolean {
  if (!urlStr) return false;
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'https:';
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
} {
  const missingKeys: string[] = [];
  if (!R2_ENDPOINT) missingKeys.push('R2_ACCOUNT_ID (أو R2_ENDPOINT)');
  if (!R2_ACCESS_KEY_ID) missingKeys.push('R2_ACCESS_KEY_ID');
  if (!R2_SECRET_ACCESS_KEY) missingKeys.push('R2_SECRET_ACCESS_KEY');
  if (!R2_BUCKET_NAME) missingKeys.push('R2_BUCKET_NAME');

  const endpointValid = isValidHttpsEndpoint(R2_ENDPOINT);
  const configured =
    Boolean(R2_ENDPOINT && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET_NAME) &&
    endpointValid;

  return {
    configured,
    bucketConfigured: Boolean(R2_BUCKET_NAME),
    endpointValid,
    signedUrlTtlSeconds: DEFAULT_SIGNED_TTL_SECONDS,
    missingKeys,
  };
}

export function getR2BucketName(): string {
  return R2_BUCKET_NAME;
}

/**
 * Strictly server-only Cloudflare R2 S3-compatible client.
 * Credentials never leave the server process.
 */
function getR2Client(): S3Client {
  const status = getR2ConfigurationStatus();
  if (!status.configured) {
    throw new Error('خدمة التخزين Cloudflare R2 غير مهيأة بعد على الخادم.');
  }

  if (!cachedR2Client) {
    cachedR2Client = new S3Client({
      region: 'auto',
      endpoint: R2_ENDPOINT,
      forcePathStyle: true,
      credentials: {
        accessKeyId: R2_ACCESS_KEY_ID,
        secretAccessKey: R2_SECRET_ACCESS_KEY,
      },
    });
  }
  return cachedR2Client;
}

export async function uploadFileStreamToR2(params: {
  objectKey: string;
  filePath: string;
  contentType: string;
  contentLength: number;
  metadata?: Record<string, string>;
}): Promise<{ bucket: string; objectKey: string; etag: string | null }> {
  const client = getR2Client();
  const stream = fs.createReadStream(params.filePath);

  const uploader = new Upload({
    client,
    params: {
      Bucket: R2_BUCKET_NAME,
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
    bucket: R2_BUCKET_NAME,
    objectKey: params.objectKey,
    etag: typeof result?.ETag === 'string' ? result.ETag.replace(/"/g, '') : null,
  };
}

export async function headObjectInR2(objectKey: string): Promise<{
  exists: boolean;
  contentLength?: number;
  etag?: string | null;
}> {
  const client = getR2Client();
  try {
    const res = await client.send(
      new HeadObjectCommand({
        Bucket: R2_BUCKET_NAME,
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
  const client = getR2Client();
  await client.send(
    new DeleteObjectCommand({
      Bucket: R2_BUCKET_NAME,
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
  if (params.expectedBucket !== undefined && params.expectedBucket !== R2_BUCKET_NAME) {
    throw new Error('INVALID_R2_BUCKET');
  }

  const client = getR2Client();
  const ttl = Math.min(
    900,
    Math.max(60, Number(params.expiresInSeconds || DEFAULT_SIGNED_TTL_SECONDS) || DEFAULT_SIGNED_TTL_SECONDS)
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
    Bucket: R2_BUCKET_NAME,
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

  const client = getR2Client();
  const ttl = Math.min(
    900,
    Math.max(120, Number(params.expiresInSeconds || 600) || 600)
  );

  const command = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: params.objectKey,
    ContentType: normalizedMime,
    ContentLength: Math.floor(params.contentLength),
    ...(params.metadata ? { Metadata: params.metadata } : {}),
  });

  const url = await getSignedUrl(client, command, { expiresIn: ttl });
  return {
    url,
    bucket: R2_BUCKET_NAME,
    objectKey: params.objectKey,
    expiresInSeconds: ttl,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

