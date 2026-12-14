# Garmin × Intervals.icu 微信小程序端

基于原生微信小程序（WXML / WXSS / Canvas 2D）构建，直接复用本地或云端 Next.js 后端 API，风格与桌面/网页端 Komoot 户外美学保持一致。

## 快速在 iPhone 微信上运行

1. 下载并打开 **微信开发者工具**（Windows 版）。
2. 选择「导入项目」→ 目录选择 `E:\garmin-icu-dashboard\miniprogram`。
3. AppID 可直接点击 **「测试号」**（或填入你自己的小程序 AppID）。
4. 右上角 **详情 → 本地设置** → 勾选 **「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」**。
5. 确保电脑端本地服务正在运行（监听 `0.0.0.0:3000`，默认地址 `http://192.168.3.12:3000`），点击顶部 **「预览」**，用 iPhone 微信扫码即可真机体验！

## 已包含页面
- **总览 (`pages/dashboard`)**：恢复与身体状态、体能与训练状态（CTL/ATL/TSB/eFTP）、原生 Canvas PMC 趋势图、Garmin 4周负荷聚焦、近期活动记录。
- **恢复 (`pages/wellness`)**：7D/30D/90D 切换、HRV + 基线带、Body Battery 峰谷区间 + 压力、睡眠时长 Canvas 高清曲线。
- **活动 (`pages/activities` + `pages/activity-detail`)**：搜索、运动类型与时间范围筛选、累计统计、活动详情指标、功率/心率区间分布，以及**直接编辑 ICU 活动名称/感受/RPE/备注并实时回写 Intervals.icu**。
- **设置 (`pages/settings`)**：自定义后端服务地址、一键测速连通性、查看双平台同步状态与手动触发同步。
