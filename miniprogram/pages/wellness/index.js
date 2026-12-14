const api = require("../../utils/api");
const fmt = require("../../utils/format");
const charts = require("../../utils/charts");

Page({
  data: {
    days: 30,
    loading: true,
    error: "",
    latest: null,
    hrvStatusLabel: "待评估",
    sleepDurationText: "--",
    sleepDeepText: "--",
    sleepRemText: "--",
  },

  onLoad() {
    const app = getApp();
    const days = (app && app.globalData && app.globalData.days) || 30;
    this.setData({ days });
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  onSelectDays(e) {
    const days = Number(e.currentTarget.dataset.days);
    if (days === this.data.days) return;
    this.setData({ days });
    this.loadData();
  },

  async loadData() {
    this.setData({ loading: this.data.latest === null, error: "" });
    try {
      const res = await api.fetchWellness(this.data.days);
      const latest = res.latest || null;
      const series = res.series || [];

      this.setData(
        {
          loading: false,
          latest,
          hrvStatusLabel: fmt.translateHrvStatus(latest ? latest.hrvStatus : "Unknown"),
          sleepDurationText: fmt.formatDuration(latest ? latest.sleepDurationSec : null),
          sleepDeepText: fmt.formatDuration(latest ? latest.sleepDeepSec : null),
          sleepRemText: fmt.formatDuration(latest ? latest.sleepRemSec : null),
        },
        () => {
          charts.drawHrvChart(this, "#hrvCanvas", series);
          charts.drawBodyBatteryChart(this, "#bbCanvas", series);
          charts.drawSleepChart(this, "#sleepCanvas", series);
        }
      );
    } catch (err) {
      this.setData({
        loading: false,
        error: err.message || "加载恢复数据失败",
      });
    }
  },
});
