const DEFAULT_BASE_URL = "http://192.168.3.12:3000";

function getBaseUrl() {
  const app = getApp();
  if (app && app.globalData && app.globalData.baseUrl) {
    return app.globalData.baseUrl;
  }
  try {
    const saved = wx.getStorageSync("gi_api_base_url");
    if (saved) return String(saved).replace(/\/+$/, "");
  } catch {
    // ignore
  }
  return DEFAULT_BASE_URL;
}

function setBaseUrl(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  if (!clean) return getBaseUrl();
  try {
    wx.setStorageSync("gi_api_base_url", clean);
  } catch {
    // ignore
  }
  const app = getApp();
  if (app && app.globalData) {
    app.globalData.baseUrl = clean;
  }
  return clean;
}

function request(path, options = {}) {
  const baseUrl = getBaseUrl();
  const url = `${baseUrl}${path}`;
  return new Promise((resolve, reject) => {
    wx.request({
      url,
      method: options.method || "GET",
      data: options.data,
      timeout: options.timeout || 20000,
      header: {
        "Content-Type": "application/json",
        "bypass-tunnel-reminder": "true",
        ...(options.header || {}),
      },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
        } else {
          const msg =
            (res.data && (res.data.error || res.data.message)) ||
            `请求失败 (${res.statusCode})`;
          reject(new Error(msg));
        }
      },
      fail(err) {
        reject(
          new Error(
            `无法连接服务器 (${baseUrl})：${err.errMsg || "请检查电脑服务与同 Wi-Fi 网络"}`
          )
        );
      },
    });
  });
}

module.exports = {
  DEFAULT_BASE_URL,
  getBaseUrl,
  setBaseUrl,
  fetchDashboard(days = 30, sport = "All") {
    return request(`/api/dashboard?days=${days}&sport=${sport}`);
  },
  fetchWellness(days = 30) {
    return request(`/api/wellness?days=${days}`);
  },
  fetchActivities(days = "all", sport = "All") {
    return request(`/api/activities?days=${days}&sport=${sport}`);
  },
  fetchActivityDetail(id, refresh = false) {
    return request(`/api/activities/${encodeURIComponent(id)}${refresh ? "?refresh=1" : ""}`);
  },
  patchActivity(id, payload) {
    return request(`/api/activities/${encodeURIComponent(id)}`, {
      method: "PATCH",
      data: payload,
    });
  },
  fetchSyncStatus() {
    return request("/api/sync");
  },
  triggerSync() {
    return request("/api/sync", { method: "POST", timeout: 60000 });
  },
  fetchDiagnostics() {
    return request("/api/diagnostics");
  },
};
