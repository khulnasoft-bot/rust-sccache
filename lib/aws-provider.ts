import { AssumeRoleWithWebIdentityCommand, STSClient } from "@aws-sdk/client-sts"
import { HeadBucketCommand, ListBucketsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3"
import { DescribeInstancesCommand, EC2Client } from "@aws-sdk/client-ec2"
import { DescribeCacheClustersCommand, ElastiCacheClient } from "@aws-sdk/client-elasticache"
import { getVercelOidcToken } from "@vercel/oidc"
import type { AwsPayload, AwsService } from "./control-plane"

type AwsCredentials = {
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
}

type CachedCredentials = { credentials: AwsCredentials; expiresAt: number }

let cached: CachedCredentials | null = null
let inFlight: Promise<AwsCredentials> | null = null

function disconnected(status: string, reason = "Not configured"): AwsPayload {
  return {
    connected: false,
    status,
    instances: [],
    buckets: [],
    cacheClusters: [],
    objectCount: null,
    services: { s3: false, ec2: false, elasticache: false },
    details: { s3: reason, ec2: reason, elasticache: reason },
  }
}

async function oidcToken(): Promise<string | null> {
  const configured = process.env.VERCEL_OIDC_TOKEN
  if (configured) return configured
  try {
    return await getVercelOidcToken({ expirationBufferMs: 60_000 })
  } catch {
    return null
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error(`request timed out after ${ms}ms`)), ms)
      timer.unref?.()
    }),
  ])
}

async function assumeRole(): Promise<AwsCredentials> {
  const token = await oidcToken()
  if (!token) throw new Error("oidc_token_unavailable")
  const roleArn = process.env.AWS_ROLE_ARN
  if (!roleArn) throw new Error("aws_role_not_configured")

  const sts = new STSClient({ region: process.env.AWS_REGION ?? "us-east-1" })
  const result = await withTimeout(
    sts.send(new AssumeRoleWithWebIdentityCommand({
      RoleArn: roleArn,
      RoleSessionName: `rustcache-dashboard-${Date.now()}`,
      WebIdentityToken: token,
      DurationSeconds: 3_600,
    })),
    5_000,
  )
  const values = result.Credentials
  if (!values?.AccessKeyId || !values.SecretAccessKey || !values.SessionToken) {
    throw new Error("sts_returned_incomplete_credentials")
  }
  const credentials = {
    accessKeyId: values.AccessKeyId,
    secretAccessKey: values.SecretAccessKey,
    sessionToken: values.SessionToken,
  }
  cached = {
    credentials,
    expiresAt: values.Expiration?.getTime() ?? Date.now() + 3_000_000,
  }
  return credentials
}

async function credentials(): Promise<AwsCredentials> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.credentials
  if (inFlight) return inFlight
  inFlight = assumeRole().finally(() => {
    inFlight = null
  })
  return inFlight
}

function errorDetail(error: unknown): string {
  const name = error instanceof Error ? error.name : "Error"
  if (["AccessDenied", "UnauthorizedOperation", "OptInRequired", "AllAccessDisabled"].includes(name)) {
    return `${name} — this role is not granted inventory access`
  }
  if (error instanceof Error && error.message.includes("timed out")) return error.message
  return error instanceof Error ? error.message.slice(0, 120) : "Inventory unavailable"
}

/**
 * Exchanges the Vercel OIDC token for short-lived AWS credentials with STS,
 * then reads only the resources the role is configured for. Each service reports
 * its own state so a denied inventory API never looks like a successful connection.
 */
export async function loadAwsState(): Promise<AwsPayload> {
  if (!process.env.AWS_ROLE_ARN || !(await oidcToken())) {
    return disconnected("not_configured")
  }

  try {
    const creds = await credentials()
    const region = process.env.AWS_REGION ?? "us-east-1"
    const config = { region, credentials: creds }
    const bucket = process.env.S3_BUCKET_NAME ?? (process.env.AWS_RESOURCE_ARN?.startsWith("arn:aws:s3:::") ? process.env.AWS_RESOURCE_ARN.slice("arn:aws:s3:::".length) : null)

    const [s3, ec2, elasticache] = await Promise.allSettled([
      bucket
        ? withTimeout(new S3Client(config).send(new HeadBucketCommand({ Bucket: bucket })), 5_000)
            .then(async () => {
              const objects = await withTimeout(new S3Client(config).send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 1 })), 5_000)
              return { bucket, objectCount: objects.KeyCount ?? 0 }
            })
        : withTimeout(new S3Client(config).send(new ListBucketsCommand({})), 5_000)
            .then((result) => ({ bucket: null, objectCount: null, names: (result.Buckets ?? []).flatMap((item) => item.Name ? [item.Name] : []) })),
      withTimeout(new EC2Client(config).send(new DescribeInstancesCommand({})), 5_000),
      withTimeout(new ElastiCacheClient(config).send(new DescribeCacheClustersCommand({})), 5_000),
    ])

    const services: Record<AwsService, boolean> = { s3: false, ec2: false, elasticache: false }
    const details: Record<AwsService, string> = { s3: "", ec2: "", elasticache: "" }
    let buckets: string[] = []
    let objectCount: number | null = null

    if (s3.status === "fulfilled") {
      services.s3 = true
      buckets = "names" in s3.value ? (s3.value.names ?? []) : [s3.value.bucket]
      objectCount = "objectCount" in s3.value ? s3.value.objectCount : null
      details.s3 = objectCount === null ? `${buckets.length} buckets available` : `${objectCount} objects in ${bucket}`
    } else {
      details.s3 = errorDetail(s3.reason)
    }

    let instances: string[] = []
    if (ec2.status === "fulfilled") {
      services.ec2 = true
      instances = (ec2.value.Reservations ?? []).flatMap((reservation) =>
        (reservation.Instances ?? []).flatMap((instance) => instance.InstanceId ? [instance.InstanceId] : []))
      details.ec2 = `${instances.length} instances`
    } else {
      details.ec2 = errorDetail(ec2.reason)
    }

    let cacheClusters: string[] = []
    if (elasticache.status === "fulfilled") {
      services.elasticache = true
      cacheClusters = (elasticache.value.CacheClusters ?? []).flatMap((cluster) => cluster.CacheClusterId ? [cluster.CacheClusterId] : [])
      details.elasticache = `${cacheClusters.length} clusters`
    } else {
      details.elasticache = errorDetail(elasticache.reason)
    }

    const connected = Object.values(services).some(Boolean)
    const denied = Object.values(details).filter((detail) => detail.includes("not granted")).length
    return {
      connected,
      status: connected ? "connected" : denied > 0 ? "access_denied" : "provider_error",
      instances,
      buckets,
      cacheClusters,
      objectCount,
      services,
      details,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "provider_error"
    return disconnected(
      message === "oidc_token_unavailable" || message === "aws_role_not_configured" ? "authentication_failed" : "provider_error",
      errorDetail(error),
    )
  }
}
