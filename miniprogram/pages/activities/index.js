const api = require("../../utils/api");
const fmt = require("../../utils/format");

Page({
  data: {
    sport: "All",
    range: "all",
    keyword: "",
    loading: true,
    error: "",
    rawList: [],
    list: [],
    totals: {
      count: 0,
      load: 0,
      durationText: "--",
      distanceText: "--",
      elevText: "0m",
    },
  },

  onLoad() {
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  onSelectSport(e) {
    const sport = e.currentTarget.dataset.sport;
    if (sport === this.data.sport) return;
    this.setData({ sport });
    this.loadData();
  },

  onSelectRange(e) {
    const range = e.currentTarget.dataset.range;
    if (range === this.data.range) return;
    this.setData({ range });
    this.loadData();
  },

  onSearchInput(e) {
    this.setData({ keyword: e.detail.value || "" });
    this.applyFilter();
  },

  async loadData() {
    this.setData({ loading: this.data.rawList.length === 0, error: "" });
    try {
      const res = await api.fetchActivities(this.data.range, this.data.sport);
      const rawList = res.activities || [];
      this.setData({ loading: false, rawList });
      this.applyFilter();
    } catch (err) {
      this.setData({
        loading: false,
        error: err.message || "加载活动记录失败",
      });
    }
  },

  applyFilter() {
    const q = (this.data.keyword || "").trim().toLowerCase();
    const filtered = q
      ? this.data.rawList.filter(
          (a) =>
            (a.name && a.name.toLowerCase().includes(q)) ||
            (a.date && a.date.includes(q))
        )
      : this.data.rawList;

    let totalLoad = 0;
    let totalDur = 0;
    let totalDist = 0;
    let totalElev = 0;

    const list = filtered.map((a) => {
      totalLoad += a.icuLoadTss || 0;
      totalDur += a.durationSec || 0;
      totalDist += a.distanceM || 0;
      totalElev += a.elevationGainM || 0;

      const meta = fmt.getSportMeta(a.sportType);
      return {
        id: a.id,
        name: a.name,
        date: a.date,
        sportLabel: meta.label,
        sportPill: meta.pillClass,
        durationText: fmt.formatDuration(a.durationSec),
        distanceText: a.distanceM > 0 ? fmt.formatDistanceKm(a.distanceM) : "",
        elevText: a.elevationGainM ? `${a.elevationGainM}m` : "--",
        speedText:
          a.sportType === "Run"
            ? fmt.formatPace(a.avgSpeedMps)
            : fmt.formatSpeedKmh(a.avgSpeedMps),
        loadText: a.icuLoadTss !== null ? String(a.icuLoadTss) : "--",
        ifText: a.intensityFactor !== null ? a.intensityFactor.toFixed(2) : "",
        npText: a.normalizedPower ? `${a.normalizedPower}W` : "--",
        hrText: a.avgHr ? `${a.avgHr}${a.maxHr ? "/" + a.maxHr : ""}` : "--",
        decouplingText:
          a.decouplingPct !== null
            ? `${a.decouplingPct > 0 ? "+" : ""}${a.decouplingPct.toFixed(1)}%`
            : "--",
      };
    });

    this.setData({
      list,
      totals: {
        count: list.length,
        load: Math.round(totalLoad),
        durationText: fmt.formatDuration(totalDur),
        distanceText: fmt.formatDistanceKm(totalDist),
        elevText: `${Math.round(totalElev).toLocaleString()}m`,
      },
    });
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/activity-detail/index?id=${encodeURIComponent(id)}` });
  },
});
