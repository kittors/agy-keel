<p align="center">
  <img src="./assets/logo.svg" width="76" height="76" alt="Keel 图标" />
</p>

<h1 align="center">Keel (<code>agy-keel</code>)</h1>

<p align="center">
  <strong>专为 Antigravity 2.0 打造的超轻单进程微核增强套件：四级会话进程管理、内存与句柄守护、实时会话聚光灯、增量 SQLite 用量统计与原生工作区打磨。</strong>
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

## 为什么做 Keel？

同时安装多个重型 Antigravity 插件时，往往会拉起 3 个以上独立 Node Sidecar 与额外 MCP 进程、多套重复的 CDP 调试连接、向主窗口全量注入超过 `1.7 MB` 脚本和十余个 `MutationObserver`，并在 V8 堆中常驻数万条 JSON 用量记录，轻松吃掉 `350-750 MB` 后台内存并拖慢界面响应。

**Keel（龙骨）** 用单一极轻微核将所有日常刚需统一重构，并设立严格的架构红线门禁：

| 对比维度 | 传统多插件 / 巨石方案 | Keel（`agy-keel`） |
| :--- | :--- | :--- |
| **后台进程数** | 3 个独立 Sidecar + 额外 MCP 进程 | **1 个统一微核 Sidecar** |
| **CDP 连接** | 多套独立 WebSocket 轮询 | **1 条共享 `SharedCdpHub`** |
| **窗口脚本注入** | 约 `1.7 MB` 全量注入 + `11` 个 Observer | **`< 25 KB` 核心微壳 + 唯一节流 Observer**，关闭模块 **0 字节注入** |
| **统计数据存储** | 数万条全量 JSON 常驻 V8 堆 + 同步整块落盘 | **Node 原生 `node:sqlite` 增量游标库**，堆内存恒定极低 |
| **界面设计语言** | WebGL 流光、3D 粒子球、多层冗杂菜单 | **Antigravity 原生浅色/深色色板 + Satin 极简微交互规范** |

---

## 核心功能（100% 真·按需动态加载）

所有模块均由 `LazyModuleRegistry` 统一托管：在设置中关闭任意模块开关，即刻停止对应定时器并释放引用，未启用的功能既不加载后端代码，也不向主窗口注入任何脚本。

### 1. 四级会话进程与项目服务管理工作台
在 **进程** 页提供 **`系统进程` | `会话服务` | `端口服务`** 三档视角切换：
- **`项目 -> 会话 -> 服务分类 -> 具体服务` 四级智能聚合**：同一项目下的多个会话自动归入一级项目分区；单个会话内的多个运行中服务自动归类为 5 大实用角色（`开发与接口服务`、`数据与容器服务`、`编译与测试任务`、`AI 模型与浏览器`、`后台与终端任务`）；单分类单服务时自动不套冗余分类头，保持画面极简。
- **捕获脱离进程树的本地项目服务**：除 Antigravity 会话进程树子进程外，同步识别通过 `IsDaemon` / `nohup` 托管到 `ppid=1`、运行在已知项目工作区内的本地开发/监听服务，同时严格过滤 `/System/`、`/Applications/` 桌面软件、Antigravity 核心引擎与插件 Sidecar。
- **一键预览与四阶段微交互安全停止**：内置 22 种官方语言/运行时 SVG Logo，自动嗅探本地 HTTP/HTTPS 端口，支持一键在 Antigravity 内置浏览器打开预览、外部浏览器打开或复制地址；支持按**项目 / 会话 / 服务分类 / 单进程**四档安全停止，具备完整四阶段微交互（一触微弹绯红 + 底部 3.2s 倒计时光条 + 目标范围红晕预览 + 点空白或 `Esc` 立即取消 + 旋转加载 + 绿勾平滑折叠淡出退场 + 页底毛玻璃 Toast 精确播报）。

### 2. 内存与文件句柄守护（Memory Guard）
- **递归进程树归因**：精确区分核心引擎（`language_server`）、界面渲染窗口、图形渲染与主程序、插件后台服务以及会话子任务（对齐 macOS `phys_footprint` 真实物理内存）。
- **主动防泄漏与自愈**：支持 `GOMEMLIMIT` / `GOGC` 启动器限额守护、10,240 打开文件句柄（FD）与 `ListConversations` RPC 风暴预警、`ppid=1` 孤儿 Sidecar 自动回收，以及基于共享 CDP 的零刷新温和 V8 堆内存释放。
- **无损归档与一键还原**：将闲置会话的大体积 `brain/` 截图与陈旧 `antigravity-cli` SQLite 数据库校验打包至 `~/.gemini/archive/`，随时一键无损还原。

### 3. 实时会话聚光灯（Session Spotlight）
- **原生侧栏三态高亮**：品牌蓝（执行中 + 实时秒表）、琥珀橙（等待审批/输入 + 自动扣除等待耗时）、翡翠绿（刚完成 `✓`），温和通透不刺眼。
- **顶部可折叠活跃会话坞**：按「等待 -> 执行中 -> 刚完成」排序，点击任意会话无刷新直达，全部空闲时自动隐藏。
- **2×2 悬停遥测卡**：悬停活跃会话即刻查看总 Token、缓存命中率、参考费用与平均吞吐速度。

### 4. 增量 SQLite 用量、请求与额度三联看板
- **零拷贝增量同步**：直接解析桌面端与 `agy` CLI 会话数据库，通过 `WHERE idx > last_idx` 增量写入 `~/.gemini/antigravity/keel/usage.sqlite`。
- **多维分析与下钻**：内置双月范围日历选择器（支持 `24 小时内` / `今日` / `近 7 天` / `本月` / `近 30 天` / `全部` / `自定义`）、53 周活动热力图、模型分布环形图、P50/P90 首字延迟、短间隔异常掉缓存标红、SQL 分页请求明细展开、多账号模型额度环形图，以及支持 `USD`/`CNY` 与国际/中文（`万/亿`）单位实时切换。

### 5. 输入框内联指标器与双独立原生弹窗
- **严格单行共排**：紧邻原生模型选择器单行展示，窄屏时自动响应收起文字，绝不把模型选择器挤成两行。
- **上下文窗口构成弹窗**：点击上下文百分比圆环，查看原生 9 项上下文构成拆解（对话消息、系统工具、规则、技能、子智能体、系统提示、插件、MCP 工具、剩余空间），支持进度条与明细双向悬停联动、历史压缩次数及单步缓存复用拆解。
- **会话统计弹窗**：点击无框绿色 `tok/s` 指标，查看当前会话轮次/步数、累计 Token、API 参考费用、均值/峰值/最近速度、近期吞吐趋势平滑曲线、缓存命中及子智能体汇总。

### 6. 全面会话增强、外观深度定制与轻量简体中文界面
- **12 项原生会话增强（CDP 增量按需远程分片，关闭即 0 字节加载）**：
  - **完整文件右键菜单**（兼容消息链接与文件树：按 VS Code / Cursor 含行号打开、访达定位、引用到输入框、复制路径/行号）、**识别粘贴 SSH 命令**（自动提取 `user@host:port` 并剥离密码）、**粘贴长文本转附件**（`1 MiB` 内转原生 `.txt` 附件，`1~32 MiB` 落盘本地引用，支持 `1K/2K/5K/10K` 阈值）、**拖拽文件夹到侧边栏创建项目与自动置顶**、**流式全文检索直达轮次高亮**（覆盖正文、代码块与终端命令）、**原位消息编辑并重新生成**、**分支会话（Fork）**、**严格白名单自动权限审批**（默认关闭，绝不误点普通问答或永久授权），以及**非侵入式内置会话规则托管**（阶段汇报、并行检索与读取，自动与 `agy-fast` 协同且关闭即零残留）。
- **高阶智能辅助**：**思考过程与步骤摘要双语翻译**（免登录轻量或自定义 OpenAI 兼容端点）、不污染主上下文的 **`/btw` 支线问答浮窗**，以及输入框与额度页签可选的 **本地 Codex 5 小时/周限额双环**。
- **外观与布局定制**：紧凑对话排版、轮次导航大纲常显、右侧 Overview 保持展开/窄屏固定、侧栏项目显示上限、自定义字体/字重、用户消息气泡色板与浓度、在线热更新自定义 CSS 编辑器、窗口标题未读数 `(N)` 与超轻 `< 18 KB` 简体中文界面词典。

---

## 如何在 Antigravity 2.0 中安装与使用

### 环境要求
- **Antigravity 2.0**（推荐 macOS；核心验证与统计模块同时兼容 Linux）
- **Node.js `>= 22.18.0`**（100% 纯 TypeScript 原生运行、零第三方运行时依赖、直接调用内置 `node:sqlite`）

### 第一步：安装插件

任选以下三种方式之一即可：

#### 方式一：通过官方 `agy` CLI 一键安装（推荐）
```bash
agy plugin install https://github.com/kittors/agy-keel
```

#### 方式二：从 GitHub Releases 下载离线压缩包安装
前往 [Releases 页面](https://github.com/kittors/agy-keel/releases) 下载最新版本的 `agy-keel-v*.tar.gz`（或 `.zip`）与 `SHA256SUMS.txt`：
```bash
# 校验安装包完整性
sha256sum -c SHA256SUMS.txt

# 解压并安装到 ~/.gemini/config/plugins/agy-keel
tar -xzf agy-keel-v0.3.0.tar.gz
cd agy-keel-v0.3.0
sh ./install.sh
```

#### 方式三：克隆源码安装（适合二次开发与调试）
```bash
git clone https://github.com/kittors/agy-keel.git
cd agy-keel

# 拷贝安装到 ~/.gemini/config/plugins/agy-keel
sh ./install.sh

# 或使用软链安装，修改源码后可直接热重载生效
sh ./install.sh --link
```

### 第二步：校验与启用（支持零重启热重载）

安装完成后，无需重启 Antigravity 也不会打断正在进行的会话，直接用 CLI 校验并启用：

```bash
# 严格校验插件清单
agy plugin validate ~/.gemini/config/plugins/agy-keel --strict

# 立即启用 Keel 微核插件
agy plugin enable agy-keel

# 查看当前插件列表与状态
agy plugin list
```

> **零重启热重载技巧**：后续更新代码或升级版本后，执行下面一行命令即可热重启 Keel 微核，全程无需关闭 Antigravity：
> ```bash
> agy plugin disable agy-keel && sleep 1 && agy plugin enable agy-keel
> ```

### 第三步：在 Antigravity 界面中使用 Keel

启用后，Keel 会以 3 个完全原生的入口融入 Antigravity 2.0：

1. **右上角顶栏快捷抽屉**：点击主窗口右上角的 **Keel** 按钮，呼出 `440px` 悬浮抽屉面板（随时点击右上角 `×` 或按 `Esc` 收起）。
2. **原生侧栏独立面板 Tab**：在右侧面板 Tab 栏打开 **Keel**，获得宽屏舒展视角，自由切换 **用量**、**请求**、**额度**、**监控**、**进程** 五大工作区。
3. **原生设置中心（`设置 -> Keel`）**：打开 Antigravity **设置**，点击左侧导航中的 **Keel**，可按需开关六大模块、切换内存守护档位、调整聚光灯高亮风格、切换币种与计数单位，以及一键导入/导出配置。

#### 高频日常使用场景

| 你想做什么 | 操作入口 | 实际体验 |
| :--- | :--- | :--- |
| **管理项目里运行的服务和端口** | **Keel -> 进程 -> 会话服务 / 端口服务** | 按 `项目 -> 会话 -> 分类` 一目了然看到当前正在跑的 Web 服务、数据库和编译测试；点蓝色地址胶囊直接在内置浏览器预览，点会话标题直达对话，支持按类/按会话/按项目安全停止。 |
| **排查卡顿、释放页面内存与归档** | **Keel -> 监控** / **进程 -> 系统进程** | 实时看核心引擎内存增速、文件句柄数和各窗口 JS 堆；点「释放页面内存」无刷新触发温和 V8 GC，点「体检并归档」无损回收闲置截图与旧库。 |
| **多任务并发盯盘** | **左侧原生侧栏（顶部活跃会话坞）** | 同时跑多个会话时，在侧栏顶部一眼区分等待审批、正在执行与刚完成任务，点击无刷新跳转，悬停查看实时费用与速度。 |
| **实时看上下文构成与输出速度** | **对话框底部输入框栏** | 点百分比圆环查看 9 项上下文窗口详细占比和压缩次数；点绿色 `tok/s` 查看当前会话速度趋势曲线和子智能体消耗汇总。 |
| **复盘账单、掉缓存和模型额度** | **Keel -> 用量 / 请求 / 额度** | 按自定义日期、账号、模型精准筛选；一眼定位短间隔异常掉缓存请求，检查各账号模型剩余额度。 |
| **直接用自然语言让 Agent 调用** | **任意对话窗口** | 插件内置 `keel` 技能，可直接对 Agent 说「帮我体检一下 Antigravity 内存和句柄健康」或「汇总我本周的 Token 用量和缓存命中率」。 |

### 无感自动开启调试端口（免换 Dock 图标、免改应用签名）

Keel 默认开启 **「设置 -> Keel -> 模块 -> 启动时自动开启调试端口」**：无论你通过原生 Dock 图标冷启动，还是 Antigravity 自动升级后重启，只要当前处于冷启动且没有进行中的对话，Keel 都会在数秒内优雅重拉一次并自动带上 `--remote-debugging-port=0`、`GOMEMLIMIT` 与 `GOGC`，无需修改 `/Applications/Antigravity.app` 签名，也不必更换 Dock 图标。连接成功后自动清锁，此后重启多少次均可无感生效。

如果你希望冷启动零重拉闪烁，也可在 **设置 -> Keel -> 守护** 中按需生成带原版图标的 `~/Applications/Antigravity (Keel).app`。

---

## 本地存储与隐私安全

Keel **100% 本地离线运行**，内部通信绑定 `127.0.0.1` 并使用每次启动随机生成的 Auth Token 鉴权，绝不向任何外部服务器上传对话内容、提示词或用量记录。

| 本地路径 | 用途说明 |
| :--- | :--- |
| `~/.gemini/config/plugins/agy-keel` | 插件安装目录 |
| `~/.gemini/antigravity/keel/config.json` | 模块开关与偏好配置 |
| `~/.gemini/antigravity/keel/usage.sqlite` | 增量 SQLite 用量统计数据库 |
| `~/.gemini/antigravity/keel/custom.css` | 可选自定义工作区样式文件 |
| `~/.gemini/archive/` | 无损 `.tar.gz` 截图与 CLI 数据库归档（卸载绝不删除） |

---

## 卸载方式

```bash
# 完整卸载插件并清理 Keel 本地缓存（~/.gemini/antigravity/keel）
sh ./uninstall.sh

# 仅卸载插件，保留个人配置与 usage.sqlite 统计数据以便日后重装
sh ./uninstall.sh --keep-config
```

卸载操作绝不会触碰你的聊天记录、无损归档文件（`~/.gemini/archive/`）或其他已安装插件。

---

## 常见问题（FAQ）

- **为什么「宿主界面增强」或「渲染窗口 JS 堆」提示未连接调试通道？**
  宿主界面注入、JS 堆查看与温和 V8 GC 需要 Antigravity 本地调试端口（`DevToolsActivePort`）。Keel 默认已开启冷启动自动补开（无需换 Dock 图标）；若是在已经打开的老窗口里刚装好插件，点击 Keel 面板顶部的「以调试模式重启」或常规重启一次 Antigravity 即可恢复全部界面增强。
- **本机同时安装了 Powertools 会冲突吗？**
  不会。Keel 的输入框内联指标器检测到 Powertools 同类控件时会自动退避，避免界面出现重复指示器。
- **后续怎么升级到最新版本？**
  使用 `agy plugin install https://github.com/kittors/agy-keel` 重新安装，或下载最新 Release 后执行 `sh ./install.sh`，然后运行 `agy plugin disable agy-keel && sleep 1 && agy plugin enable agy-keel` 即可零重启完成升级。

---

## 本地开发、测试与 CI/CD 发版

```bash
npm run typecheck   # 严格 TypeScript 类型检查 (tsc --noEmit)
npm run verify      # 三清单版本号同步、100% 纯 TS（单文件 <= 400 行）、核心微壳 <= 25 KB、单 Observer 与 Satin 门禁
npm test            # 运行全部单元测试与端到端测试 (node --test test/*.test.ts)
npm run pack:plugin # 打包 .tar.gz、.zip 与 SHA256SUMS.txt 至 dist/
npm run preview     # 启动本地预览服务 http://127.0.0.1:4192
```

### GitHub Actions 自动化 CI/CD
- **持续集成（`.github/workflows/ci.yml`）**：每次推送到 `main` 或发起 Pull Request，自动在 **`ubuntu-latest` / `macos-latest` × Node `22` / `24`** 四组矩阵上运行 `npm run typecheck`、`npm run verify`、`npm test`、发版压缩包构建、`SHA256SUMS.txt` 校验、解包内容核验并上传构建产物。
- **自动发版（`.github/workflows/release.yml`）**：推送语义化标签 `v*`（或在 GitHub Actions 页面手动触发 `workflow_dispatch` 填入目标版本号）后，自动校验版本号一致、执行全套门禁与单测、打包 `agy-keel-v*.tar.gz` / `.zip` / `SHA256SUMS.txt` 并发布 GitHub Release。

## 开源协议

[MIT](./LICENSE)
