import type {
  ScheduledJobDto,
  SchedulerOverviewDto,
  ScheduleTaskKey,
  UpdateSchedulesInput,
} from "@careerpilot/shared";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import cron, { type ScheduledTask } from "node-cron";
import type { Types } from "mongoose";
import {
  buildDailySummary,
  refreshDueFollowUps,
} from "../../agents/followup/interviewFollowUpAgent.js";
import {
  runOrchestratorPipeline,
  sanitizeErrorMessage,
} from "../../agents/orchestrator/orchestratorService.js";
import { env } from "../../config/env.js";
import { IntegrationModel } from "../../models/Integration.js";
import { recordAuditLog } from "../../models/AuditLog.js";
import { PreferencesModel } from "../../models/Preferences.js";
import {
  ScheduledJobModel,
  toScheduledJobDto,
  type ScheduledJobDocument,
} from "../../models/ScheduledJob.js";
import { getOrCreateLocalOwner, UserModel } from "../../models/User.js";
import { AppError } from "../../utils/AppError.js";
import { logger } from "../../utils/logger.js";
import { synchronizeJobsWithSheets } from "../google/sheetsSyncService.js";

const QUEUE_NAME = "careerpilot-schedules";

const DEFAULT_SCHEDULES: Array<{
  taskKey: ScheduleTaskKey;
  label: string;
  cronExpression: string;
  enabled: boolean;
  maxJobsPerRun: number;
  maxAttempts: number;
}> = [
  {
    taskKey: "daily_discovery",
    label: "Daily ATS Job Discovery & Matching",
    cronExpression: "0 9 * * *",
    enabled: false,
    maxJobsPerRun: 25,
    maxAttempts: 3,
  },
  {
    taskKey: "sheets_sync",
    label: "Google Sheets Tracker Synchronization",
    cronExpression: "*/30 * * * *",
    enabled: false,
    maxJobsPerRun: 25,
    maxAttempts: 5,
  },
  {
    taskKey: "follow_up_reminders",
    label: "Follow-up Due Check & Auto-Stop Rule",
    cronExpression: "0 10 * * *",
    enabled: true,
    maxJobsPerRun: 50,
    maxAttempts: 3,
  },
  {
    taskKey: "daily_summary",
    label: "Daily Pipeline & Interview Summary",
    cronExpression: "0 20 * * *",
    enabled: true,
    maxJobsPerRun: 50,
    maxAttempts: 2,
  },
];

export interface WorkerHealthProbeResult {
  redisStatus: "connected" | "disconnected" | "not_configured";
  workerOnline: boolean;
  activeEngine: "bullmq" | "node-cron" | "offline-fallback";
  workerError: string | null;
}

type RedisProbeOverride = () => Promise<WorkerHealthProbeResult>;
let redisProbeOverrideForTests: RedisProbeOverride | null = null;

export function setRedisProbeForTests(fn: RedisProbeOverride | null): void {
  redisProbeOverrideForTests = fn;
}

let activeRedisClient: Redis | null = null;
let activeQueue: Queue | null = null;
let activeWorker: Worker | null = null;
const cronHandles = new Map<string, ScheduledTask>();
let lastHealthSnapshot: WorkerHealthProbeResult = {
  redisStatus: env.REDIS_URL ? "disconnected" : "not_configured",
  workerOnline: false,
  activeEngine: "offline-fallback",
  workerError: env.REDIS_URL ? "Worker has not checked Redis yet." : "REDIS_URL is not configured.",
};

export async function probeRedisAndWorkerHealth(): Promise<WorkerHealthProbeResult> {
  if (redisProbeOverrideForTests) {
    lastHealthSnapshot = await redisProbeOverrideForTests();
    return lastHealthSnapshot;
  }

  if (!env.REDIS_URL) {
    lastHealthSnapshot = {
      redisStatus: "not_configured",
      workerOnline: false,
      activeEngine: cronHandles.size > 0 ? "node-cron" : "offline-fallback",
      workerError: "REDIS_URL is not configured; using node-cron + MongoDB persistence fallback.",
    };
    return lastHealthSnapshot;
  }

  if (activeRedisClient && activeRedisClient.status === "ready" && activeWorker) {
    lastHealthSnapshot = {
      redisStatus: "connected",
      workerOnline: true,
      activeEngine: "bullmq",
      workerError: null,
    };
    return lastHealthSnapshot;
  }

  const probeClient = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: null,
    connectTimeout: 1200,
    retryStrategy: () => null,
  });

  try {
    await probeClient.connect();
    const pong = await probeClient.ping();
    await probeClient.quit();

    lastHealthSnapshot = {
      redisStatus: pong === "PONG" ? "connected" : "disconnected",
      workerOnline: Boolean(activeWorker) && pong === "PONG",
      activeEngine: activeWorker && pong === "PONG" ? "bullmq" : "node-cron",
      workerError:
        pong === "PONG"
          ? activeWorker
            ? null
            : "Redis reachable; BullMQ worker initializing."
          : "Unexpected ping response from Redis.",
    };
    return lastHealthSnapshot;
  } catch (err) {
    probeClient.disconnect();
    lastHealthSnapshot = {
      redisStatus: "disconnected",
      workerOnline: false,
      activeEngine: cronHandles.size > 0 ? "node-cron" : "offline-fallback",
      workerError: `Worker offline (${sanitizeErrorMessage(err)}). Using persistent node-cron fallback.`,
    };
    return lastHealthSnapshot;
  }
}

export function getCachedWorkerHealth(): WorkerHealthProbeResult {
  return lastHealthSnapshot;
}

export async function ensureDefaultSchedules(
  userId: Types.ObjectId,
): Promise<ScheduledJobDocument[]> {
  for (const def of DEFAULT_SCHEDULES) {
    await ScheduledJobModel.updateOne(
      { userId, taskKey: def.taskKey },
      {
        $setOnInsert: {
          userId,
          taskKey: def.taskKey,
          label: def.label,
          cronExpression: def.cronExpression,
          enabled: def.enabled,
          paused: false,
          maxJobsPerRun: def.maxJobsPerRun,
          maxAttempts: def.maxAttempts,
          lastStatus: "Idle",
        },
      },
      { upsert: true },
    );
  }
  return ScheduledJobModel.find({ userId }).sort({ createdAt: 1 });
}

export async function executeScheduledTask(
  userId: Types.ObjectId,
  taskKey: ScheduleTaskKey,
  options: { manualTrigger?: boolean } = {},
): Promise<ScheduledJobDto> {
  await ensureDefaultSchedules(userId);
  const jobDoc = await ScheduledJobModel.findOne({ userId, taskKey });
  if (!jobDoc) {
    throw new AppError(404, "SCHEDULE_NOT_FOUND", `Schedule "${taskKey}" not found.`);
  }

  if (jobDoc.paused && !options.manualTrigger) {
    jobDoc.lastStatus = "Paused";
    await jobDoc.save();
    return toScheduledJobDto(jobDoc);
  }

  const [user, prefs] = await Promise.all([
    UserModel.findById(userId).lean(),
    PreferencesModel.findOne({ userId }).lean(),
  ]);

  if (user?.emergencyStopActive) {
    jobDoc.lastStatus = "Skipped";
    jobDoc.lastError = "Emergency Stop is active.";
    jobDoc.lastRunAt = new Date();
    await jobDoc.save();

    await recordAuditLog({
      actor: "Scheduler",
      action: "SCHEDULE_SKIPPED_EMERGENCY_STOP",
      resourceType: "scheduledJob",
      resourceId: taskKey,
      outcome: "Blocked",
    });
    return toScheduledJobDto(jobDoc);
  }

  if (
    jobDoc.attemptCount >= jobDoc.maxAttempts &&
    jobDoc.lastStatus === "Failed" &&
    !options.manualTrigger
  ) {
    return toScheduledJobDto(jobDoc);
  }

  jobDoc.lastStatus = "Running";
  jobDoc.attemptCount += 1;
  await jobDoc.save();

  try {
    let summary = "";

    if (taskKey === "daily_discovery") {
      if (!prefs?.permissions?.runScheduledSearch) {
        jobDoc.lastStatus = "Skipped";
        jobDoc.lastSummary = "Skipped: runScheduledSearch permission is disabled.";
        jobDoc.lastRunAt = new Date();
        jobDoc.attemptCount = 0;
        await jobDoc.save();
        return toScheduledJobDto(jobDoc);
      }

      const cap = Math.min(jobDoc.maxJobsPerRun, prefs.maxJobsDaily ?? 25);
      const runDto = await runOrchestratorPipeline(userId, {
        triggerType: "Scheduled",
        taskName: "Scheduled Discovery & Prep",
        greenhouseBoards: jobDoc.greenhouseBoards,
        leverSites: jobDoc.leverSites,
        maxJobsToDiscover: cap,
        maxApplicationsToPrepare: Math.min(cap, 3),
        createGmailDrafts: false,
        createWhatsappDrafts: false,
        fillBrowserForms: false,
        syncSheets: Boolean(prefs.permissions.syncSheets),
        notes: "Triggered by CareerPilot Scheduler.",
      });
      summary = `Run ${runDto.executionId}: discovered ${runDto.metrics.jobsDiscovered}, scored ${runDto.metrics.jobsAnalyzed}, prepared ${runDto.metrics.applicationsPrepared}.`;
    } else if (taskKey === "sheets_sync") {
      const googleInt = await IntegrationModel.findOne({ userId, provider: "google" }).lean();
      if (
        !prefs?.permissions?.syncSheets ||
        googleInt?.status !== "Connected" ||
        !googleInt.spreadsheetConfig?.spreadsheetId
      ) {
        jobDoc.lastStatus = "Skipped";
        jobDoc.lastSummary = "Skipped: Google Sheets not connected or syncSheets disabled.";
        jobDoc.lastRunAt = new Date();
        jobDoc.attemptCount = 0;
        await jobDoc.save();
        return toScheduledJobDto(jobDoc);
      }
      const syncRes = await synchronizeJobsWithSheets(userId);
      summary = `Synced ${syncRes.pushedCreated} new / ${syncRes.pushedUpdated} updated, conflicts: ${syncRes.conflictsDetected}.`;
    } else if (taskKey === "follow_up_reminders") {
      const res = await refreshDueFollowUps(userId);
      summary = `Auto-stopped ${res.stoppedCount} closed role(s); marked ${res.markedDueCount} follow-up(s) Due.`;
    } else if (taskKey === "daily_summary") {
      const digest = await buildDailySummary(userId);
      summary = `Jobs=${digest.totalJobs} (+${digest.newJobsLast24h}/24h), Applied=${digest.applicationsSubmitted}, Interviews=${digest.interviewsScheduled}, FollowUpsDue=${digest.followUpsDue}.`;
    }

    jobDoc.lastStatus = "Succeeded";
    jobDoc.lastError = "";
    jobDoc.lastSummary = summary;
    jobDoc.lastRunAt = new Date();
    jobDoc.attemptCount = 0;
    await jobDoc.save();

    await recordAuditLog({
      actor: "Scheduler",
      action: "SCHEDULE_EXECUTED",
      resourceType: "scheduledJob",
      resourceId: taskKey,
      outcome: "Success",
      metadata: { summary },
    });

    return toScheduledJobDto(jobDoc);
  } catch (err) {
    const cleanErr = sanitizeErrorMessage(err);
    jobDoc.lastStatus = "Failed";
    jobDoc.lastError = cleanErr;
    jobDoc.lastRunAt = new Date();
    await jobDoc.save();

    await recordAuditLog({
      actor: "Scheduler",
      action: "SCHEDULE_FAILED",
      resourceType: "scheduledJob",
      resourceId: taskKey,
      outcome: "Error",
      metadata: {
        error: cleanErr,
        attemptCount: jobDoc.attemptCount,
        maxAttempts: jobDoc.maxAttempts,
      },
    });

    return toScheduledJobDto(jobDoc);
  }
}

function registerCronTask(userId: Types.ObjectId, doc: ScheduledJobDocument): void {
  if (env.NODE_ENV === "test") {
    return;
  }
  const key = `${String(userId)}:${doc.taskKey}`;
  const existing = cronHandles.get(key);
  if (existing) {
    existing.stop();
    cronHandles.delete(key);
  }

  if (!doc.enabled || doc.paused || !cron.validate(doc.cronExpression)) {
    return;
  }

  const task = cron.schedule(doc.cronExpression, () => {
    void (async () => {
      if (activeQueue && lastHealthSnapshot.workerOnline) {
        await activeQueue.add(
          doc.taskKey,
          { userId: String(userId), taskKey: doc.taskKey },
          {
            attempts: doc.maxAttempts,
            backoff: { type: "exponential", delay: 2000 },
            removeOnComplete: 20,
            removeOnFail: 20,
          },
        );
      } else {
        await executeScheduledTask(userId, doc.taskKey);
      }
    })();
  });

  cronHandles.set(key, task);
}

export async function refreshCronRegistrations(userId: Types.ObjectId): Promise<void> {
  if (env.NODE_ENV === "test") return;
  const docs = await ensureDefaultSchedules(userId);
  for (const doc of docs) {
    registerCronTask(userId, doc);
  }
}

export async function startBackgroundScheduler(): Promise<void> {
  const owner = await getOrCreateLocalOwner();
  await ensureDefaultSchedules(owner._id);

  if (env.REDIS_URL) {
    try {
      const probe = await probeRedisAndWorkerHealth();
      if (probe.redisStatus === "connected") {
        activeRedisClient = new Redis(env.REDIS_URL, {
          maxRetriesPerRequest: null,
        });
        const queueConn = { url: env.REDIS_URL };
        activeQueue = new Queue(QUEUE_NAME, { connection: queueConn });
        activeWorker = new Worker(
          QUEUE_NAME,
          async (job) => {
            const targetOwner = await UserModel.findById(job.data.userId);
            if (!targetOwner) return;
            await executeScheduledTask(targetOwner._id, job.data.taskKey as ScheduleTaskKey);
          },
          { connection: queueConn },
        );
        activeWorker.on("error", (err) => {
          logger.warn("BullMQ worker error", { error: sanitizeErrorMessage(err) });
          lastHealthSnapshot = {
            redisStatus: "disconnected",
            workerOnline: false,
            activeEngine: "node-cron",
            workerError: sanitizeErrorMessage(err),
          };
        });
        lastHealthSnapshot = {
          redisStatus: "connected",
          workerOnline: true,
          activeEngine: "bullmq",
          workerError: null,
        };
      }
    } catch (err) {
      logger.warn("Falling back to node-cron scheduler", { error: sanitizeErrorMessage(err) });
    }
  }

  await refreshCronRegistrations(owner._id);
}

export async function stopBackgroundScheduler(): Promise<void> {
  for (const task of cronHandles.values()) {
    task.stop();
  }
  cronHandles.clear();

  if (activeWorker) {
    await activeWorker.close();
    activeWorker = null;
  }
  if (activeQueue) {
    await activeQueue.close();
    activeQueue = null;
  }
  if (activeRedisClient) {
    await activeRedisClient.quit().catch(() => undefined);
    activeRedisClient = null;
  }
}

export async function getSchedulerOverview(userId: Types.ObjectId): Promise<SchedulerOverviewDto> {
  const [schedules, health, dailySummary] = await Promise.all([
    ensureDefaultSchedules(userId),
    probeRedisAndWorkerHealth(),
    buildDailySummary(userId),
  ]);

  return {
    redisStatus: health.redisStatus,
    workerOnline: health.workerOnline,
    activeEngine: health.activeEngine,
    lastHealthCheckAt: new Date().toISOString(),
    workerError: health.workerError,
    schedules: schedules.map(toScheduledJobDto),
    dailySummary,
  };
}

export async function updateSchedules(
  userId: Types.ObjectId,
  input: UpdateSchedulesInput,
): Promise<ScheduledJobDto[]> {
  await ensureDefaultSchedules(userId);
  const updated: ScheduledJobDto[] = [];

  for (const item of input.schedules) {
    if (item.cronExpression !== undefined && !cron.validate(item.cronExpression)) {
      throw new AppError(
        400,
        "INVALID_CRON_EXPRESSION",
        `Invalid cron expression "${item.cronExpression}" for ${item.taskKey}.`,
      );
    }

    const doc = await ScheduledJobModel.findOne({ userId, taskKey: item.taskKey });
    if (!doc) continue;

    if (item.cronExpression !== undefined) doc.cronExpression = item.cronExpression;
    if (item.enabled !== undefined) doc.enabled = item.enabled;
    if (item.paused !== undefined) {
      doc.paused = item.paused;
      if (item.paused) doc.lastStatus = "Paused";
    }
    if (item.maxJobsPerRun !== undefined) doc.maxJobsPerRun = item.maxJobsPerRun;
    if (item.maxAttempts !== undefined) doc.maxAttempts = item.maxAttempts;
    if (item.greenhouseBoards !== undefined) doc.greenhouseBoards = item.greenhouseBoards;
    if (item.leverSites !== undefined) doc.leverSites = item.leverSites;

    await doc.save();
    registerCronTask(userId, doc);
    updated.push(toScheduledJobDto(doc));
  }

  await recordAuditLog({
    actor: "User",
    action: "SCHEDULES_UPDATED",
    resourceType: "scheduledJob",
    resourceId: String(userId),
    outcome: "Allowed",
    metadata: { updatedTasks: updated.map((u) => u.taskKey) },
  });

  return updated;
}

export async function setSchedulePausedState(
  userId: Types.ObjectId,
  idOrKey: string,
  paused: boolean,
): Promise<ScheduledJobDto> {
  await ensureDefaultSchedules(userId);
  const doc = await ScheduledJobModel.findOne({
    userId,
    $or: [{ taskKey: idOrKey }, ...(idOrKey.match(/^[a-fA-F0-9]{24}$/) ? [{ _id: idOrKey }] : [])],
  });

  if (!doc) {
    throw new AppError(404, "SCHEDULE_NOT_FOUND", `Schedule "${idOrKey}" not found.`);
  }

  doc.paused = paused;
  doc.lastStatus = paused ? "Paused" : "Idle";
  await doc.save();
  registerCronTask(userId, doc);

  await recordAuditLog({
    actor: "User",
    action: paused ? "SCHEDULE_PAUSED" : "SCHEDULE_RESUMED",
    resourceType: "scheduledJob",
    resourceId: doc.taskKey,
    outcome: "Allowed",
  });

  return toScheduledJobDto(doc);
}
