export interface IcuCredentials {
  athleteId: string;
  apiKey: string;
}

export interface IcuWellnessRaw {
  id: string; // YYYY-MM-DD
  ctl?: number;
  atl?: number;
  rampRate?: number;
  hrv?: number;
  restingHR?: number;
  sleepSecs?: number;
  sleepScore?: number;
  feel?: number;
  soreness?: number;
  fatigue?: number;
  mood?: number;
  vo2max?: number;
  sportInfo?: Array<{ type: string; eftp?: number }>;
}

export interface IcuActivityRaw {
  id: string;
  external_id?: string | null;
  name?: string;
  type?: string;
  start_date_local?: string;
  start_date?: string;
  moving_time?: number;
  elapsed_time?: number;
  distance?: number;
  total_elevation_gain?: number;
  icu_training_load?: number;
  icu_intensity?: number;
  icu_average_watts?: number;
  icu_weighted_avg_watts?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  average_speed?: number;
  decoupling?: number;
  calories?: number;
  paired_event_id?: number | null;
  compliance?: number | null;
  icu_hr_zone_times?: number[];
  icu_zone_times?: Array<{ id: string; secs: number }>;
}

export interface IcuEventRaw {
  id: number;
  start_date_local: string;
  category: string;
  name: string;
  type?: string;
  moving_time?: number;
  icu_training_load?: number;
  description?: string;
  paired_activity_id?: string | null;
}

export interface IcuIntervalRaw {
  id?: number;
  type?: string; // WORK | RECOVERY
  label?: string | null;
  start_time?: number;
  end_time?: number;
  moving_time?: number;
  elapsed_time?: number;
  distance?: number;
  average_watts?: number | null;
  weighted_average_watts?: number | null;
  max_watts?: number | null;
  average_watts_kg?: number | null;
  intensity?: number | null;
  training_load?: number | null;
  joules?: number | null;
  decoupling?: number | null;
  avg_lr_balance?: number | null;
  zone?: number | null;
  average_heartrate?: number | null;
  max_heartrate?: number | null;
  average_cadence?: number | null;
  average_speed?: number | null;
  total_elevation_gain?: number | null;
}

export interface IcuStreamRaw {
  type: string;
  data: Array<number | null>;
}

export interface IcuActivityUpdatePayload {
  name?: string;
  feel?: number | null;
  icu_rpe?: number | null;
  description?: string | null;
}

const ICU_BASE = "https://intervals.icu/api/v1";

function buildAuthHeader(creds: IcuCredentials): string {
  const token = Buffer.from(`API_KEY:${creds.apiKey}`, "utf8").toString(
    "base64"
  );
  return `Basic ${token}`;
}

export class IntervalsIcuClient {
  constructor(private creds: IcuCredentials) {}

  private async requestRaw<T>(fullPath: string): Promise<T> {
    const res = await fetch(`${ICU_BASE}${fullPath}`, {
      headers: {
        Authorization: buildAuthHeader(this.creds),
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Intervals.icu API error (${res.status}): ${text.slice(0, 200)}`
      );
    }
    return (await res.json()) as T;
  }

  private async request<T>(path: string): Promise<T> {
    return this.requestRaw<T>(
      `/athlete/${encodeURIComponent(this.creds.athleteId)}${path}`
    );
  }

  async testConnection(): Promise<{ id: string; name: string }> {
    const profile = await this.request<{ id: string; name?: string }>("");
    return {
      id: profile.id,
      name: profile.name || profile.id,
    };
  }

  async fetchWellness(oldest: string, newest: string): Promise<IcuWellnessRaw[]> {
    return this.request<IcuWellnessRaw[]>(
      `/wellness?oldest=${oldest}&newest=${newest}`
    );
  }

  async fetchActivities(
    oldest: string,
    newest: string
  ): Promise<IcuActivityRaw[]> {
    return this.request<IcuActivityRaw[]>(
      `/activities?oldest=${oldest}&newest=${newest}`
    );
  }

  async fetchEvents(oldest: string, newest: string): Promise<IcuEventRaw[]> {
    return this.request<IcuEventRaw[]>(
      `/events?oldest=${oldest}&newest=${newest}&category=WORKOUT`
    );
  }

  async fetchActivityDetail(
    activityId: string
  ): Promise<Record<string, unknown>> {
    return this.requestRaw<Record<string, unknown>>(
      `/activity/${encodeURIComponent(activityId)}`
    );
  }

  async fetchActivityStreams(activityId: string): Promise<IcuStreamRaw[]> {
    return this.requestRaw<IcuStreamRaw[]>(
      `/activity/${encodeURIComponent(activityId)}/streams.json?types=time,watts,heartrate,cadence,altitude,velocity_smooth`
    );
  }

  async fetchActivityIntervals(
    activityId: string
  ): Promise<{ icu_intervals?: IcuIntervalRaw[] }> {
    return this.requestRaw<{ icu_intervals?: IcuIntervalRaw[] }>(
      `/activity/${encodeURIComponent(activityId)}/intervals`
    );
  }

  async fetchActivityMap(activityId: string): Promise<{
    bounds?: [[number, number], [number, number]] | null;
    latlngs?: Array<[number, number] | null>;
  }> {
    return this.requestRaw<{
      bounds?: [[number, number], [number, number]] | null;
      latlngs?: Array<[number, number] | null>;
    }>(`/activity/${encodeURIComponent(activityId)}/map`);
  }

  async updateActivity(
    activityId: string,
    payload: IcuActivityUpdatePayload
  ): Promise<Record<string, unknown>> {
    const res = await fetch(
      `${ICU_BASE}/activity/${encodeURIComponent(activityId)}`,
      {
        method: "PUT",
        headers: {
          Authorization: buildAuthHeader(this.creds),
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20000),
      }
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Intervals.icu 更新失败 (${res.status}): ${text.slice(0, 200)}`
      );
    }
    return (await res.json()) as Record<string, unknown>;
  }
}
