export type GarminRegion = "global" | "cn";

export interface GarminCredentials {
  region: GarminRegion;
  personalApiKey: string;
  cachedAccessToken?: string;
  tokenExpiresAt?: number; // epoch ms
  accountLabel?: string;
}

export interface GarminDailyRaw {
  date: string; // YYYY-MM-DD
  sleepScore?: number | null;
  sleepDurationSec?: number | null;
  sleepDeepSec?: number | null;
  sleepRemSec?: number | null;
  sleepLightSec?: number | null;
  sleepAwakeSec?: number | null;
  bodyBatteryHigh?: number | null;
  bodyBatteryLow?: number | null;
  stressAvg?: number | null;
  trainingReadiness?: number | null;
  hrvMs?: number | null;
  hrvBaselineLow?: number | null;
  hrvBaselineHigh?: number | null;
  hrvStatus?: string | null;
  restingHr?: number | null;
  vo2Max?: number | null;
  trainingStatus?: string | null;
  loadLowAerobic?: number | null;
  loadHighAerobic?: number | null;
  loadAnaerobic?: number | null;
  loadRatio?: number | null;
}

export interface GarminActivityRaw {
  activityId: string;
  activityName: string;
  activityType?: { typeKey?: string };
  startTimeGMT: string;
  startTimeLocal: string;
  duration: number;
  distance: number;
  elevationGain?: number;
  activityTrainingLoad?: number;
  avgPower?: number;
  normPower?: number;
  averageHR?: number;
  maxHR?: number;
  averageBikingCadenceInRevPerMinute?: number;
  averageRunningCadenceInStepsPerMinute?: number;
  averageSpeed?: number;
  aerobicTrainingEffect?: number;
  anaerobicTrainingEffect?: number;
  calories?: number;
  hrTimeInZone_1?: number;
  hrTimeInZone_2?: number;
  hrTimeInZone_3?: number;
  hrTimeInZone_4?: number;
  hrTimeInZone_5?: number;
}

export function getGarminPersonalApiBase(region: GarminRegion): string {
  return region === "cn"
    ? "https://personal.connectapi.garmin.cn"
    : "https://personal.connectapi.garmin.com";
}

export class GarminConnectClient {
  private baseUrl: string;
  private accessToken: string | null;
  private tokenExpiresAt: number;

  constructor(private creds: GarminCredentials) {
    this.baseUrl = getGarminPersonalApiBase(creds.region);
    this.accessToken = creds.cachedAccessToken ?? null;
    this.tokenExpiresAt = creds.tokenExpiresAt ?? 0;
  }

  /**
   * Official Garmin Personal API Token Exchange:
   * POST /personalapitoken-service/personal-api/personal-api-key/token
   * Header: Authorization: ApiKey <personalApiKey>
   */
  async exchangeAccessToken(): Promise<{
    accessToken: string;
    expiresAt: number;
  }> {
    if (!this.creds.personalApiKey) {
      throw new Error("未配置 Garmin Personal API Key");
    }

    const res = await fetch(
      `${this.baseUrl}/personalapitoken-service/personal-api/personal-api-key/token`,
      {
        method: "POST",
        headers: {
          Authorization: `ApiKey ${this.creds.personalApiKey}`,
          Accept: "*/*",
        },
        signal: AbortSignal.timeout(15000),
      }
    );

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "Garmin Personal API Key 无效或已过期，请在 Garmin Connect 网页端重新生成。"
      );
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Garmin Token 换取失败 (${res.status}): ${text.slice(0, 200)}`
      );
    }

    const rawBody = (await res.text()).trim();
    let token: string | undefined;
    let expiresInSec = 82800; // default ~23h safety buffer

    if (rawBody.startsWith("{")) {
      const json = JSON.parse(rawBody) as {
        access_token?: string;
        token?: string;
        expires_in?: number;
      };
      token = json.access_token || json.token;
      if (json.expires_in) expiresInSec = json.expires_in;
    } else {
      // Official Personal API returns a raw plain-text JWT string
      token = rawBody.replace(/^"|"$/g, "");
      const parts = token.split(".");
      if (parts.length === 3) {
        try {
          const payload = JSON.parse(
            Buffer.from(parts[1], "base64url").toString("utf8")
          ) as { exp?: number };
          if (typeof payload.exp === "number") {
            const remaining = payload.exp - Math.floor(Date.now() / 1000);
            if (remaining > 60) expiresInSec = remaining;
          }
        } catch {
          // keep default
        }
      }
    }

    if (!token) {
      throw new Error("Garmin Token 响应为空");
    }

    const expiresAt = Date.now() + Math.max(300, expiresInSec - 300) * 1000;
    this.accessToken = token;
    this.tokenExpiresAt = expiresAt;
    return { accessToken: token, expiresAt };
  }

  private async getValidToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt) {
      return this.accessToken;
    }
    const exchanged = await this.exchangeAccessToken();
    return exchanged.accessToken;
  }

  private async request<T>(path: string, retryOn401 = true): Promise<T> {
    const token = await this.getValidToken();
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 401 && retryOn401) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
      return this.request<T>(path, false);
    }
    if (res.status === 429) {
      throw new Error("Garmin Personal API 触发频率限制 (429)，请稍后再试。");
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Garmin Personal API error (${res.status}): ${text.slice(0, 200)}`
      );
    }
    return (await res.json()) as T;
  }

  async testConnection(): Promise<{
    accessToken: string;
    expiresAt: number;
  }> {
    return this.exchangeAccessToken();
  }

  async fetchActivities(limit = 50): Promise<GarminActivityRaw[]> {
    const list = await this.request<GarminActivityRaw[]>(
      `/activitylist-service/activities/search/activities?start=0&limit=${limit}`
    );
    return Array.isArray(list) ? list : [];
  }

  async fetchDailySummary(date: string): Promise<GarminDailyRaw> {
    const [daily, sleep, hrv] = await Promise.all([
      this.request<Record<string, unknown>>(
        `/usersummary-service/usersummary/daily?calendarDate=${date}`
      ).catch(() => ({} as Record<string, unknown>)),
      this.request<Record<string, unknown>>(
        `/sleep-service/sleep/dailySleep?calendarDate=${date}`
      ).catch(() => ({} as Record<string, unknown>)),
      this.request<Record<string, unknown>>(
        `/hrv-service/hrv/${date}`
      ).catch(() => ({} as Record<string, unknown>)),
    ]);

    const sleepDto = (sleep.dailySleepDTO as Record<string, unknown> | undefined) ?? sleep;
    const hrvSummary = (hrv.hrvSummary as Record<string, unknown> | undefined) ?? hrv;
    const baseline = hrvSummary.baseline as Record<string, unknown> | undefined;

    return {
      date,
      bodyBatteryHigh:
        typeof daily.bodyBatteryHighestValue === "number"
          ? daily.bodyBatteryHighestValue
          : null,
      bodyBatteryLow:
        typeof daily.bodyBatteryLowestValue === "number"
          ? daily.bodyBatteryLowestValue
          : null,
      stressAvg:
        typeof daily.averageStressLevel === "number"
          ? daily.averageStressLevel
          : null,
      restingHr:
        typeof daily.restingHeartRate === "number"
          ? daily.restingHeartRate
          : null,
      sleepDurationSec:
        typeof sleepDto.sleepTimeSeconds === "number"
          ? sleepDto.sleepTimeSeconds
          : null,
      sleepDeepSec:
        typeof sleepDto.deepSleepSeconds === "number"
          ? sleepDto.deepSleepSeconds
          : null,
      sleepRemSec:
        typeof sleepDto.remSleepSeconds === "number"
          ? sleepDto.remSleepSeconds
          : null,
      sleepLightSec:
        typeof sleepDto.lightSleepSeconds === "number"
          ? sleepDto.lightSleepSeconds
          : null,
      sleepAwakeSec:
        typeof sleepDto.awakeSleepSeconds === "number"
          ? sleepDto.awakeSleepSeconds
          : null,
      sleepScore:
        typeof (sleepDto.sleepScores as Record<string, { value?: number }> | undefined)?.overall?.value === "number"
          ? (sleepDto.sleepScores as Record<string, { value?: number }>).overall.value!
          : null,
      hrvMs:
        typeof hrvSummary.lastNightAvg === "number"
          ? hrvSummary.lastNightAvg
          : null,
      hrvStatus:
        typeof hrvSummary.status === "string" ? hrvSummary.status : null,
      hrvBaselineLow:
        typeof baseline?.balancedLow === "number" ? baseline.balancedLow : null,
      hrvBaselineHigh:
        typeof baseline?.balancedUpper === "number"
          ? baseline.balancedUpper
          : null,
    };
  }
}
