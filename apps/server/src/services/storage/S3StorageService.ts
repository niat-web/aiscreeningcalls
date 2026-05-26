import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { prisma } from "../../db/prisma.js";
import { decryptJson } from "../../utils/crypto.js";
import { env } from "../../config/env.js";

export interface S3StorageConfig {
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  // Optional path-prefix inside the bucket. Defaults to "" if not set.
  prefix?: string;
}

/**
 * Per-call instance of an S3 client. Built from an explicit config (read from
 * the per-org StorageConfig DB row), NOT from process.env — so credentials
 * persist across restarts and work consistently when the app has multiple
 * machines behind a load balancer.
 */
export class S3StorageService {
  private client: S3Client;
  private bucket: string;
  private prefix: string;
  private region: string;

  constructor(config: S3StorageConfig) {
    this.region = config.region;
    this.bucket = config.bucket;
    this.prefix = config.prefix ?? "";

    this.client = new S3Client({
      region: this.region,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey
      }
    });
  }

  private buildKey(subKey: string): string {
    return this.prefix ? `${this.prefix.replace(/\/$/, "")}/${subKey}` : subKey;
  }

  private buildUrl(key: string): string {
    return `https://${this.bucket}.s3.${this.region}.amazonaws.com/${key}`;
  }

  async uploadBuffer(subKey: string, buffer: Buffer, contentType: string): Promise<string> {
    if (!this.bucket) {
      throw new Error("S3 bucket is not configured.");
    }

    const key = this.buildKey(subKey);

    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType
      })
    );

    return this.buildUrl(key);
  }

  /**
   * Downloads audio from a provider's recording URL and uploads it to S3.
   * Returns the public S3 URL.
   */
  async uploadFromUrl(sourceUrl: string, subKey: string): Promise<string> {
    const response = await fetch(sourceUrl);
    if (!response.ok) {
      throw new Error(`Failed to download recording from ${sourceUrl}: ${response.statusText}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get("content-type") ?? "audio/mpeg";
    return this.uploadBuffer(subKey, buffer, contentType);
  }

  async uploadRecording(callId: string, buffer: Buffer): Promise<string> {
    return this.uploadBuffer(`recordings/${callId}.mp3`, buffer, "audio/mpeg");
  }

  async uploadRecordingFromUrl(callId: string, sourceUrl: string): Promise<string> {
    return this.uploadFromUrl(sourceUrl, `recordings/${callId}.mp3`);
  }
}

interface StorageCredentialsBlob {
  accessKeyId?: string;
  secretAccessKey?: string;
}

/**
 * Resolve the org's S3 config from DB. Falls back to the platform-level env
 * values (AWS_*) so existing deployments don't break before per-org config
 * is saved. Returns null when no credentials are available anywhere — caller
 * decides whether to throw, skip the upload, etc.
 */
export async function resolveS3Config(organizationId: string): Promise<S3StorageConfig | null> {
  try {
    const row = await prisma.storageConfig.findFirst({
      where: { organizationId, provider: "s3" },
      orderBy: { updatedAt: "desc" }
    });
    if (row) {
      const creds = decryptJson<StorageCredentialsBlob>(row.credentialsEncrypted) ?? {};
      if (creds.accessKeyId && creds.secretAccessKey && row.bucketName && row.region) {
        return {
          region: row.region,
          bucket: row.bucketName,
          accessKeyId: creds.accessKeyId,
          secretAccessKey: creds.secretAccessKey,
          prefix: row.prefix || ""
        };
      }
    }
  } catch (err) {
    console.warn(`[storage] DB lookup failed for org ${organizationId}: ${(err as Error).message}`);
  }

  // Env fallback — useful for the very first save / pre-migration deploys.
  if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY && env.AWS_BUCKET_NAME) {
    return {
      region: env.AWS_REGION ?? "ap-south-1",
      bucket: env.AWS_BUCKET_NAME,
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      prefix: env.AWS_BUCKET_PREFIX ?? ""
    };
  }

  return null;
}

/**
 * Build an S3StorageService bound to the given org's config, or return null
 * if no config is available. Callers should treat null as "skip upload" and
 * log a warning — never crash.
 */
export async function resolveS3Service(organizationId: string): Promise<S3StorageService | null> {
  const config = await resolveS3Config(organizationId);
  if (!config) return null;
  return new S3StorageService(config);
}
