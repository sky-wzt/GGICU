const api = require("../../utils/api");
const fmt = require("../../utils/format");
const charts = require("../../utils/charts");

Page({
  data: {
    days: 30,
    loading: true,
    syncing: false,
    error: "",
    today: null,
    readiness: null,
    formZone: null,
    tsbPct: 50,
    hrvStatusLabel: "待评估",
    hrvStatusClass: "text-muted",
    trainingStatusLabel: "待评估",
    sleepDurationText: "--",
    bbDrainText: "--",
    loadFocus: [],
    recentActivities: [],
  },

  onLoad() {
    const app = getApp();
    const days = (app && app.globalData && app.globalData.days) || 30;
    this.setData({ days });
    this.loadData();
  },

  onShow() {
    const app = getApp();
    if (app && app.globalData && app.globalData.days !== this.data.days) {
      this.setData({ days: app.globalData.days });
      this.loadData();
    }
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  onSelectDays(e) {
    const days = Number(e.currentTarget.dataset.days);
    if (days === this.data.days) return;
    this.setData({ days });
    const app = getApp();
    if (app && app.globalData) app.globalData.days = days;
    try {
      wx.setStorageSync("gi_days_range", days);
    } catch {
      // ignore
    }
    this.loadData();
  },

  async onTriggerSync() {
    if (this.data.syncing) return;
    this.setData({ syncing: true });
    wx.showLoading({ title: "正在同步数据..." });
    try {
      const res = await api.triggerSync();
      wx.hideLoading();
      wx.showToast({
        title: `已同步 ${res.syncedActivities || 0} 条活动`,
        icon: "success",
      });
      await this.loadData();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({
        title: err.message || "同步失败",
        icon: "none",
        duration: 2800,
      });
    } finally {
      this.setData({ syncing: false });
    }
  },

  async loadData() {
    this.setData({ loading: this.data.today === null, error: "" });
    try {
      const res = await api.fetchDashboard(this.data.days, "All");
      const today = res.today || null;
      const score = (today && (today.trainingReadiness || today.bodyBatteryHigh)) || 0;
      const readiness = fmt.getReadinessMeta(score);
      const formZone = fmt.getFormZone(today ? today.tsbForm : null);
      const tsbVal = today && today.tsbForm !== null ? today.tsbForm : 0;
      const tsbPct = Math.min(96, Math.max(4, ((tsbVal + 40) / 75) * 100));

      const hrvStatus = (today && today.hrvStatus) || "Unknown";
      const hrvStatusClass =
        hrvStatus === "Balanced"
          ? "text-emerald"
          : hrvStatus === "Low" || hrvStatus === "Unbalanced"
            ? "text-amber"
            : "text-muted";

      const bbDrainText =
        today && today.bodyBatteryHigh !== null && today.bodyBatteryLow !== null
          ? `耗电 -${Math.max(0, today.bodyBatteryHigh - today.bodyBatteryLow)}`
          : "--";

      const lowAer = (today && today.garminLoadLowAerobic) || 0;
      const highAer = (today && today.garminLoadHighAerobic) || 0;
      const anaerobic = (today && today.garminLoadAnaerobic) || 0;
      const loadFocus = [
        {
          label: "低有氧负荷",
          value: lowAer,
          range: "650 - 950",
          pct: Math.min(100, Math.round((lowAer / 900) * 100)),
          color: "#0891b2",
          status: lowAer >= 650 ? "达标" : "偏低",
        },
        {
          label: "高有氧负荷",
          value: highAer,
          range: "600 - 900",
          pct: Math.min(100, Math.round((highAer / 850) * 100)),
          color: "#d97706",
          status: highAer >= 600 ? "达标" : "偏低",
        },
        {
          label: "无氧负荷",
          value: anaerobic,
          range: "150 - 350",
          pct: Math.min(100, Math.round((anaerobic / 350) * 100)),
          color: "#7c3aed",
          status: anaerobic >= 150 ? "达标" : "偏低",
        },
      ];

      const recentActivities = (res.recentActivities || []).slice(0, 6).map((a) => {
        const meta = fmt.getSportMeta(a.sportType);
        return {
          id: a.id,
          name: a.name,
          date: a.date,
          sportLabel: meta.label,
          sportPill: meta.pillClass,
          durationText: fmt.formatDuration(a.durationSec),
          distanceText: a.distanceM > 0 ? fmt.formatDistanceKm(a.distanceM) : "",
          loadText: a.icuLoadTss !== null ? String(a.icuLoadTss) : "--",
          ifText: a.intensityFactor !== null ? a.intensityFactor.toFixed(2) : "",
          npText: a.normalizedPower ? `${a.normalizedPower}W` : "--",
          hrText: a.avgHr ? `${a.avgHr} bpm` : "--",
        };
      });

      this.setData(
        {
          loading: false,
          today,
          readiness,
          formZone,
          tsbPct,
          hrvStatusLabel: fmt.translateHrvStatus(hrvStatus),
          hrvStatusClass,
          trainingStatusLabel: fmt.translateTrainingStatus(
            today ? today.garminTrainingStatus : "Unknown"
          ),
          sleepDurationText: fmt.formatDuration(today ? today.sleepDurationSec : null),
          bbDrainText,
          loadFocus,
          recentActivities,
        },
        () => {
          charts.drawPmcChart(
            this,
            "#pmcCanvas",
            res.wellnessSeries || [],
            res.pmcForecast || []
          );
        }
      );
    } catch (err) {
      this.setData({
        loading: false,
        error: err.message || "加载数据失败",
      });
    }
  },

  goActivityDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/activity-detail/index?id=${encodeURIComponent(id)}` });
  },

  goWellness() {
    wx.switchTab({ url: "/pages/wellness/index" });
  },

  goActivities() {
    wx.switchTab({ url: "/pages/activities/index" });
  },

  goSettings() {
    wx.switchTab({ url: "/pages/settings/index" });
  },
});
