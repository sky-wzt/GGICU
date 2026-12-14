const api = require("../../utils/api");
const fmt = require("../../utils/format");

const ZONE_COLORS = ["#94a3b8", "#38bdf8", "#10b981", "#f59e0b", "#f97316", "#e11d48", "#7c3aed"];

Page({
  data: {
    id: "",
    loading: true,
    error: "",
    activity: null,
    icuMetrics: null,
    sportMeta: null,
    durationText: "--",
    distanceText: "--",
    speedText: "--",
    feelLabel: "--",
    powerZones: [],
    hrZones: [],
    // ICU Edit modal state
    editing: false,
    saving: false,
    editName: "",
    editFeel: null,
    editRpe: "",
    editDesc: "",
    feelOptions: [
      { value: 1, label: "1 极佳" },
      { value: 2, label: "2 不错" },
      { value: 3, label: "3 一般" },
      { value: 4, label: "4 偏累" },
      { value: 5, label: "5 极差" },
    ],
  },

  onLoad(options) {
    const id = decodeURIComponent(options.id || "");
    this.setData({ id });
    if (id) this.loadDetail();
  },

  async loadDetail() {
    this.setData({ loading: true, error: "" });
    try {
      const res = await api.fetchActivityDetail(this.data.id);
      const act = res.activity;
      const m = res.icuMetrics || {};
      const sportMeta = fmt.getSportMeta(act.sportType);

      const rawPower = res.powerZonesLabeled || [];
      const totalP = rawPower.reduce((s, z) => s + (z.secs || 0), 0);
      const powerZones = rawPower
        .filter((z) => z.secs > 0)
        .map((z, idx) => ({
          id: z.id,
          pct: totalP > 0 ? Math.round((z.secs / totalP) * 100) : 0,
          dur: fmt.formatDuration(z.secs),
          color: ZONE_COLORS[idx % ZONE_COLORS.length],
        }));

      const rawHr = act.hrZonesSec || [];
      const totalH = rawHr.reduce((s, v) => s + (v || 0), 0);
      const hrZones = rawHr
        .map((secs, idx) => ({
          id: `Z${idx + 1}`,
          secs,
          pct: totalH > 0 ? Math.round((secs / totalH) * 100) : 0,
          dur: fmt.formatDuration(secs),
          color: ZONE_COLORS[idx % ZONE_COLORS.length],
        }))
        .filter((z) => z.secs > 0);

      this.setData({
        loading: false,
        activity: act,
        icuMetrics: m,
        sportMeta,
        durationText: fmt.formatDuration(act.durationSec),
        distanceText: fmt.formatDistanceKm(act.distanceM),
        speedText:
          act.sportType === "Run"
            ? fmt.formatPace(act.avgSpeedMps)
            : fmt.formatSpeedKmh(act.avgSpeedMps),
        feelLabel: m.feel ? `${m.feel}/5 · ${fmt.FEEL_LABELS[m.feel] || ""}` : "未填写",
        powerZones,
        hrZones,
      });
    } catch (err) {
      this.setData({
        loading: false,
        error: err.message || "加载活动详情失败",
      });
    }
  },

  openEditor() {
    const act = this.data.activity;
    const m = this.data.icuMetrics || {};
    if (!act) return;
    this.setData({
      editing: true,
      editName: act.name || "",
      editFeel: m.feel || null,
      editRpe: m.rpe ? String(m.rpe) : "",
      editDesc: m.description || "",
    });
  },

  closeEditor() {
    this.setData({ editing: false });
  },

  onEditName(e) {
    this.setData({ editName: e.detail.value });
  },

  onPickFeel(e) {
    const val = Number(e.currentTarget.dataset.val);
    this.setData({ editFeel: this.data.editFeel === val ? null : val });
  },

  onEditRpe(e) {
    this.setData({ editRpe: e.detail.value });
  },

  onEditDesc(e) {
    this.setData({ editDesc: e.detail.value });
  },

  async onSaveEdit() {
    if (this.data.saving) return;
    const name = (this.data.editName || "").trim();
    if (!name) {
      wx.showToast({ title: "活动名称不能为空", icon: "none" });
      return;
    }
    const rpeNum = this.data.editRpe.trim() === "" ? null : Number(this.data.editRpe);
    if (rpeNum !== null && (Number.isNaN(rpeNum) || rpeNum < 1 || rpeNum > 10)) {
      wx.showToast({ title: "RPE 需在 1-10 之间", icon: "none" });
      return;
    }

    this.setData({ saving: true });
    wx.showLoading({ title: "同步至 ICU..." });
    try {
      await api.patchActivity(this.data.id, {
        name,
        feel: this.data.editFeel,
        rpe: rpeNum,
        description: this.data.editDesc,
      });
      wx.hideLoading();
      wx.showToast({ title: "已更新并同步 ICU", icon: "success" });
      this.setData({ editing: false, saving: false });
      this.loadDetail();
    } catch (err) {
      wx.hideLoading();
      this.setData({ saving: false });
      wx.showToast({ title: err.message || "保存失败", icon: "none", duration: 2800 });
    }
  },
});
