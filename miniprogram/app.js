const DEFAULT_BASE_URL = "http://192.168.3.12:3000";

App({
  globalData: {
    baseUrl: DEFAULT_BASE_URL,
    days: 30,
  },

  onLaunch() {
    try {
      const savedUrl = wx.getStorageSync("gi_api_base_url");
      if (savedUrl && typeof savedUrl === "string") {
        this.globalData.baseUrl = savedUrl.replace(/\/+$/, "");
      }
      const savedDays = wx.getStorageSync("gi_days_range");
      if ([7, 30, 90].includes(savedDays)) {
        this.globalData.days = savedDays;
      }
    } catch {
      // ignore storage errors
    }
  },
});
