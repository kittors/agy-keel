<p align="center">
  <img src="./assets/logo.svg" width="80" height="80" alt="Keel 图标" />
</p>

<h1 align="center">Keel (<code>agy-keel</code>)</h1>

<p align="center">
  <strong>专为 Antigravity 2.0 打造的超轻单进程微核套件 — 无中断一键内存瘦身、四级会话进程管理、实时会话聚光灯、每分钟并发与 SQLite 增量遥测、Satin 极致微动效与 SHA-256 校验在线更新。</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <a href="https://github.com/kittors/agy-keel/actions/workflows/ci.yml"><img src="https://github.com/kittors/agy-keel/actions/workflows/ci.yml/badge.svg" alt="CI 状态" /></a>
  <a href="https://github.com/kittors/agy-keel/releases"><img src="https://img.shields.io/github/v/release/kittors/agy-keel?display_name=tag&color=2f75c3" alt="最新版本" /></a>
  <img src="https://img.shields.io/badge/纯%20TypeScript-100%25-2f75c3.svg" alt="100% 纯 TypeScript" />
  <img src="https://img.shields.io/badge/零运行时依赖-0-2f75c3.svg" alt="零运行时依赖" />
  <img src="https://img.shields.io/badge/node-%3E%3D22.18-2f75c3.svg" alt="Node.js >= 22.18" />
  <img src="https://img.shields.io/badge/注入微壳-%3C25KB-047857.svg" alt="核心微壳小于 25KB" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-3f3f46.svg" alt="MIT 开源协议" /></a>
</p>

---

## 为什么选择 Keel？

同时安装多个重型 Antigravity 插件，往往会拉起 3 个以上独立 Node Sidecar 与额外 MCP 进程、多套重复 CDP 连接、向主窗口全量注入超过 `1.7 MB` 脚本与十余个 `MutationObserver`，轻松消耗 `350–750 MB` 后台内存并拖慢界面响应。

**Keel（龙骨）** 以单一超轻微核重构全部日常刚需，采用 **100% 纯 TypeScript、零第三方运行时依赖**，并由自动化架构门禁严守每一项性能预算：

| 对比维度 | 传统多插件 / 巨石方案 | Keel（`agy-keel`） |
| :--- | :--- | :--- |
| **后台进程开销** | 3+ 个独立 Sidecar + 额外 MCP（`350–750 MB`） | **1 个统一微核 Sidecar**（`--max-old-space-size=48`） |
| **CDP 调试通道** | 多套重复 WebSocket 轮询 | **1 条共享 `SharedCdpHub`**，自动去重复用 |
| **窗口脚本注入** | 约 `1.7 MB` 全量注入 + `11` 个 Observer | **`< 25 KB` 核心微壳 + 唯一节流 `MutationObserver`**，关闭模块 **0 字节** |
| **遥测存储引擎** | 全量 JSON 常驻 V8 堆 + 同步整块写盘 | **Node 内置 `node:sqlite` 增量游标库**，堆内存恒定极低 |
| **加载与动效质感** | 切页白屏闪烁、数值生硬跳变 | **全 6 页 1:1 几何同构骨架屏**（视口统一扫光、300ms 宽限防闪）+ **Satin `NumberFlow` 里程表滚轮** |
| **版本更新体验** | 手动下包替换、看不到清晰更新说明 | **内置 SHA-256 校验一键在线更新**、安全 Markdown 渲染日志（随系统语言自动中英文）、零重启热重载 |

### 微核架构总览

```text
Antigravity 2.0 宿主 (Electron / Hub + language_server)
   │  ▲
   │  │  < 25 KB 核心微壳 + 按需远程分片（未启用模块 0 字节）
   ▼  │  单一共享 SharedCdpHub（V8 GC、内存页回收、聚光灯、增强、额度）
┌─────────────────────────────────────────────────────────────────────────┐
│                       Keel 单进程统一微核 Sidecar                        │
│                  （仅监听 127.0.0.1 随机端口 + 随机 Token）               │
├──────────────────────┬───────────────────────┬──────────────────────────┤
│  LazyModuleRegistry  │   增量遥测与配额引擎    │     平台集成与交付层       │
│  • 无中断内存守护     │   • node:sqlite WAL   │   • 冷启动自动补开 CDP    │
│  • 实时会话聚光灯     │   • 每分钟并发扫描线   │   • macOS Dock 零重启直启 │
│  • 增量用量统计       │   • 多账号额度追踪     │   • 一键在线更新引擎      │
│  • 12 项工作区增强    │   • 本地 Codex 限额   │     (SHA-256 + 自动回滚)  │
│  • 全量简体中文界面   │   • 全站精确数值提示   │   • Satin 6 大视图工作台  │
└──────────────────────┴───────────────────────┴──────────────────────────┘
```

---

## 核心功能（100% 真·按需动态加载）

所有后端引擎与前端分片均由 `LazyModuleRegistry` 托管：在设置中关闭任意模块开关，即刻停止定时器、释放内存，并向 Antigravity 注入 **0 字节**。

### 1. 无中断内存与文件句柄守护（Memory Guard）
- **一键安全深度瘦身（活跃会话零中断）**：告警横幅直接露出快捷按钮，进程页核心引擎行同样提供就地瘦身入口。全程**绝不重启 `language_server`、绝不断开任何运行中会话任务**，自动串联 5 步安全回收：
  1. 跨所有渲染窗口与 Webview 执行温和 V8 GC（`HeapProfiler.collectGarbage`）+ Chromium `Memory.forciblyPurgeMemory` 主动归还 DOM/图片/布局缓存页；
  2. 无损打包归档闲置高密度 `brain/` 截图与陈旧 `antigravity-cli` SQLite 库至 `~/.gemini/archive/`（含完整性校验与一键还原）；
  3. 清理 `ppid=1` 无主孤儿插件进程与过期临时大输出；
  4. 按需温和重启超出预警线的异常高占第三方托管 Sidecar；
  5. 自动同步启动器 `GOMEMLIMIT` / `GOGC` 限额并修剪 Keel 自身堆内存。
- **智能限额对齐防误报**：识别运行中核心引擎的实际生效 `GOMEMLIMIT`，内存正处于安全区间并持续回落时不再误报扰人黄灯；所有内存指标均支持悬停 80ms 弹出精确 `MB` 分项构成。
- **递归进程树物理内存归因**：对齐 macOS `phys_footprint`，清晰拆解核心引擎、渲染窗口、图形与主程序、插件服务及会话派生任务。

### 2. 四级会话进程与项目服务工作台
在 **进程** 页提供 **`系统进程` | `会话服务` | `端口服务`** 三档切换：
- **`项目 -> 会话 -> 服务分类 -> 具体服务` 四级聚合**：自动归并同项目多会话，将服务划分为 5 类角色（`开发与接口服务`、`数据与容器服务`、`编译与测试任务`、`AI 模型与浏览器`、`后台与终端任务`），并自动聚合同一父进程下的同质并发 Worker 池（如 Vitest/Jest 多 Worker）为单张 `×N 进程` 卡片，支持一键停止整组。
- **捕获脱离进程树的本地项目服务**：除直接子进程外，同步识别通过 `IsDaemon` / `nohup` 托管到 `ppid=1` 的工作区开发服务，严格排除系统服务与桌面软件。
- **一键预览与四阶段确认微交互**：内置 22 种官方运行时 SVG Logo、自动嗅探本地 HTTP/HTTPS 端口一键内置浏览器预览或复制；支持按**项目 / 会话 / 分类 / 单进程**四档安全停止（微弹绯红 + 3.2s 倒计时光条 + 范围高亮预览 + `Esc`/空白取消 + 平滑折叠退场 + 毛玻璃 Toast）。

### 3. 增量 SQLite 用量、每分钟请求并发与多账号额度
- **实时每分钟请求并发数**：基于请求起止与流式耗时区间扫描线，实时计算 **近 1 分钟并发峰值**、**每分钟请求数（RPM）**、**当前在途并发**、**近 5 分钟均速** 与 **所选周期最高并发**，在 **用量页顶栏** 与 **请求页汇总条** 通过 `NumberFlow` 实时跳动呈现。
- **全站缩写数值 80ms 极速精确 Tooltip**：鼠标悬停在任意紧凑数值上（`20.07K`、`5.03B`、`\$2,009.81`、双环形图中心、模型分布行、请求表单元格、额度芯片、监控 GB 内存），立即弹出精确到个位的请求数、Token 三项拆解（新输入 / 缓存读取 / 输出）及 4 位小数美元与人民币折算。
- **全景分析与多账号额度**：双月自定义范围日历（`24 小时内` / `今日` / `近 7 天` / `本月` / `近 30 天` / `全部` / `自定义`）、53 周活动热力图、模型调用稳定性时间轨、TTFT P50/P90、短间隔异常掉缓存标红、SQL 分页请求展开、多账号及本地 Codex 5h/周额度追踪。

### 4. Satin 极致微动效与全 6 页 1:1 几何同构骨架屏
- **彻底告别白屏闪烁**：用量、请求、额度、监控、进程（含三档视角实时切换形态）与设置页全部配备与真实布局 1:1 同构的骨架屏，共享**视口同步统一扫光（`background-attachment: fixed`）**、**300ms 宽限期（快响应零骨架闪屏）**、**防闪驻留**与 **32ms 错峰落定显影**。
- **原汁原味 Satin `NumberFlow` 数值滚动**：仅变化位滚轮（变大上滚、变小下滚），从个位错峰 `30ms` 连锁反应，大号 KPI 自带竖直 SVG `<feGaussianBlur>` 运动模糊与自动滤镜回收，支持位数 `0px` 宽平滑伸缩、中途新值无缝续滚与 `prefers-reduced-motion` 无障碍降级。

### 5. 实时会话聚光灯与极简输入框指标器
- **Swarm 与虚拟滚动不丢失**：直读宿主 Redux `trajectorySummaries` 并将后台 Swarm 子代理活跃态向上归因到协调者主会话，侧边栏虚拟滚动时活跃会话永不跳动或消失。
- **原生三态高亮与 2×2 悬停遥测卡**：品牌蓝（运行中 + 秒表）、琥珀橙（等待确认 + 自动扣除等待时长）、翡翠绿（刚完成 `✓`），悬停即见 Token、缓存命中率、参考费用与吞吐速度。
- **输入框单行指标器与双弹窗**：紧邻模型选择器单行共排，点击弹出原生 9 项 **上下文窗口拆解** 与 **会话统计弹窗**（检测到 Powertools 自动退避）。

### 6. 一键在线更新、全量简体中文与工作区增强
- **真·一键在线更新（SHA-256 校验 + 双语 Markdown 日志）**：内置于 **设置 -> 外观 -> 在线更新**（发现新版本时面板右上角设置图标自动亮起微蓝提示点）。拉取 GitHub Releases 后以零依赖防 XSS 渲染器将更新日志精美排版（**绝不显示原始 `#`/`**`/`-` 文本**），界面文案与更新内容**自动跟随系统语言（或设置偏好）切换中英文**；点击「立即在线更新」自动完成白名单 HTTPS 下载、SHA-256 校验、备份原子替换（失败自动回滚）与零重启热重载。
- **Antigravity 2.38 全量简体中文界面**：高覆盖率按需远程词典（`i18n-settings` / `i18n-ext`），支持大小写与空白归一化匹配，完整翻译常规、应用（含通知设置、打开系统偏好设置、版本）、外观（含对比度、字体、节日氛围、主题预设与颜色）、快捷键、通知、模型、环境、浏览器、权限、自动化与插件等界面，同时严格隔离对话正文与代码块。
- **12 项按需工作区增强**：防重叠精准文件右键菜单（支持 `Shift`+右键直通系统菜单）、SSH 命令粘贴提取、**长文本与视频/`xlsx`/PDF 等非图片大文件复制/拖入自动压成本地文件链接（始终保留微信/高清图片原生上传，并支持超 1 MB 图片画质无损感本地压缩与可调压缩比以加速 AI 识图响应，另提供默认关闭的「批量图片超 9 张自动输出绝对路径」开关）**、拖拽文件夹创建与置顶项目、流式全文检索直达轮次、原位消息编辑与分支会话、严格白名单自动审批、托管会话规则、思考过程双语翻译、`/btw` 支线问答、自定义字体/气泡色板与实时 `custom.css`。

---

## 安装与升级指南

### 环境要求
- **Antigravity 2.0**（推荐 macOS；核心能力同步兼容 Windows 与 Linux）
- **Node.js `>= 22.18.0`**（原生 TypeScript 类型剥离 + 内置 `node:sqlite`）

### 安装插件

```bash
# 方式一：官方 agy CLI 一键安装（推荐）
agy plugin install https://github.com/kittors/agy-keel
agy plugin enable agy-keel

# 方式二：GitHub Releases 离线校验安装
# 前往 Releases 下载 agy-keel-v0.4.0.tar.gz 与 SHA256SUMS.txt
sha256sum -c SHA256SUMS.txt
tar -xzf agy-keel-v0.4.0.tar.gz && cd agy-keel-v0.4.0 && sh ./install.sh
agy plugin enable agy-keel

# 方式三：本地源码软链安装（开发者推荐）
git clone https://github.com/kittors/agy-keel.git && cd agy-keel
sh ./install.sh --link
agy plugin enable agy-keel
```

### 零重启升级与热重载
- **面板内一键在线更新**：打开 **Keel 设置 -> 外观 -> 在线更新**（或点击版本号徽章 / 顶栏蓝色更新小圆点），阅读完整渲染的更新日志后点击 **立即在线更新**。
- **CLI 热重载（不中断运行中的会话）**：
  ```bash
  agy plugin disable agy-keel && sleep 1 && agy plugin enable agy-keel
  ```

### 冷启动自动补开 CDP 与可选 Dock 零重启直启
默认开启 **启动时自动开启调试端口**：冷启动 Antigravity 且当前无活跃对话时，自动以 `--remote-debugging-port=0`、`GOMEMLIMIT` 与 `GOGC` 优雅重启一次，不改动原版应用签名。macOS 用户亦可在设置中一键启用 **Dock 零重启直启器**。

---

## 本地数据、隐私与安全边界

Keel 100% 运行在本地 `127.0.0.1` 并采用单会话随机 Token 认证，绝不上传任何对话、提示词或凭据。在线更新严格限制官方 GitHub HTTPS 域名白名单并强制校验 SHA-256。

| 本地路径 | 用途说明 |
| :--- | :--- |
| `~/.gemini/config/plugins/agy-keel` | 插件安装目录 |
| `~/.gemini/antigravity/keel/config.json` | 模块开关、语言与阈值配置（`0600` 权限） |
| `~/.gemini/antigravity/keel/usage.sqlite` | 增量 SQLite 遥测数据库（WAL 模式） |
| `~/.gemini/antigravity/keel/custom.css` | 自定义工作区样式表 |
| `~/.gemini/archive/` | 无损 `.tar.gz` 截图与 CLI 库归档（卸载不删除） |

---

## 开发与架构门禁

每次提交与发版均强制通过以下自动化红线：

```bash
npm run typecheck   # tsc --noEmit（100% 纯 TypeScript）
npm run verify      # 版本一致性、0 JS 源码、单文件 <= 400 行、微壳 <= 25 KB、内联 <= 160 KB、唯一 MutationObserver、0 Satin 违规
npm test            # 全量 node:test 单元与集成测试套件
npm run pack:plugin # 生成 .tar.gz、.zip 与 SHA256SUMS.txt 发版产物
```

---

## 卸载说明

```bash
sh ./uninstall.sh               # 卸载插件并清理 Keel 缓存
sh ./uninstall.sh --keep-config # 保留配置文件与 usage.sqlite 以便后续重装
```

卸载绝不会触碰 Antigravity 会话记录、无损归档目录（`~/.gemini/archive/`）或其他已安装插件。
