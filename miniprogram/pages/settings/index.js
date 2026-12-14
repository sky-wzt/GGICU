const api = require("../../utils/api");
const fmt = require("../../utils/format");

Page({
  data: {
    baseUrl: "",
    testing: false,
    syncing: false,
    testResult: "",
    testOk: false,
    garminStatus: null,
    icuStatus: null,
    serverInfo: null,
  },

  onShow() {
    this.setData({ baseUrl: api.getBaseUrl() });
    this.loadStatus();
  },

  onUrlInput(e) {
    this.setData({ baseUrl: e.detail.value });
  },

  onSaveUrl() {
    const saved = api.setBaseUrl(this.data.baseUrl);
    this.setData({ baseUrl: saved });
    wx.showToast({ title: "已保存服务器地址", icon: "success" });
    this.testConnection();
  },

  onResetDefault() {
    const saved = api.setBaseUrl(api.DEFAULT_BASE_URL);
    this.setData({ baseUrl: saved });
    wx.showToast({ title: "已恢复默认地址", icon: "none" });
    this.testConnection();
  },

  async testConnection() {
    this.setData({ testing: true, testResult: "" });
    const start = Date.now();
    try {
      const diag = await api.fetchDiagnostics();
      const ms = Date.now() - start;
      this.setData({
        testing: false,
        testOk: true,
        testResult: `连接成功 (${ms}ms) · 服务端 v${diag.appVersion || "1.1.1"}`,
        serverInfo: diag,
      });
      this.loadStatus();
    } catch (err) {
      this.setData({
        testing: false,
        testOk: false,
        testResult: err.message || "连接失败，请确认电脑服务已启动且同 Wi-Fi",
      });
    }
  },

  async loadStatus() {
    try {
      const res = await api.fetchSyncStatus();
      const providers = res.providers || [];
      const garmin = providers.find((p) => p.provider === "garmin") || null;
      const icu = providers.find((p) => p.provider === "icu") || null;
      this.setData({
        garminStatus: garmin
          ? {
              ...garmin,
              timeText: fmt.formatRelativeTime(garmin.lastSyncedAt),
            }
          : null,
        icuStatus: icu
          ? {
              ...icu,
              timeText: fmt.formatRelativeTime(icu.lastSyncedAt),
            }
          : null,
      });
    } catch {
      // ignore if offline
    }
  },

  async onTriggerSync() {
    if (this.data.syncing) return;
    this.setData({ syncing: true });
    wx.showLoading({ title: "正在同步双平台..." });
    try {
      const res = await api.triggerSync();
      wx.hideLoading();
      wx.showToast({
        title: `同步完成：${res.syncedActivities || 0} 活动`,
        icon: "success",
      });
      this.loadStatus();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: err.message || "同步失败", icon: "none" });
    } finally {
      this.setData({ syncing: false });
    }
  },
});
