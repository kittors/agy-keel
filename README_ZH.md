<p align="center">
  <img src="./assets/logo.svg" width="76" height="76" alt="Keel 图标" />
</p>

<h1 align="center">Keel (<code>agy-keel</code>)</h1>

<p align="center">
  <strong>专为 Antigravity 2.0 打造的超轻单进程微核增强套件：融合内存守护、实时会话聚光灯、增量 SQLite 用量统计与原生工作区体验打磨。</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/零第三方依赖-0-2f75c3.svg" alt="零第三方依赖" />
  <img src="https://img.shields.io/badge/node-%3E%3D22.5-2f75c3.svg" alt="Node.js >= 22.5" />
  <img src="https://img.shields.io/badge/license-MIT-3f3f46.svg" alt="MIT License" />
  <img src="https://img.shields.io/badge/注入微壳-%3C25KB-047857.svg" alt="微壳小于 25KB" />
</p>

---

## 为什么做 Keel？

同时安装多个重型 Antigravity 插件时，往往会拉起 3 个独立 Node Sidecar 与额外 MCP 进程、3 条重复的 CDP 调试连接、向主窗口全量注入超过 `1.7 MB` 脚本和十余个 `MutationObserver`，并在 V8 堆中常驻数万条 JSON 用量记录，轻松吃掉 `500-750 MB` 插件内存并拖慢渲染进程。

**Keel（龙骨）** 用单一极轻微核将所有高频刚需统一重构：

| 对比维度 | 传统多插件 / 巨石方案 | Keel（`agy-keel`） |
| :--- | :--- | :--- |
| **后台进程数** | 3 个独立 Sidecar + 额外 MCP 进程 | **1 个统一微核 Sidecar** |
| **CDP 连接** | 多套独立 WebSocket 轮询 | **1 条共享 `SharedCdpHub`** |
| **窗口脚本注入** | 约 `1.7 MB` 全量注入 + `11` 个 Observer | **约 `8 KB` 核心微壳 + 唯一节流 Observer**，关闭模块 **0 字节注入** |
| **统计数据存储** | 20,000 条全量 JSON 常驻内存 + 同步整块落盘 | **Node 原生 `node:sqlite` 增量游标库**，堆内存恒定极低 |
| **界面设计语言** | WebGL 流光、3D 粒子球、多层冗杂菜单 | **Antigravity 原生纯白/深石墨色板 + Satin 去 AI 规范**（零左侧竖条、零 GPU 玩具） |

---

## 核心模块（全部真·按需动态加载）

所有模块统一由 `LazyModuleRegistry` 管理：关闭开关即彻底停止定时器并释放引用，未开启的功能既不 `import` 也不向主窗口注入任何代码。

1. **内存守护（Memory Guard）**：
   - 全进程树递归归因，清晰区分 Antigravity 本体与会话派生子任务（对齐 macOS `phys_footprint`）；
   - 高占用会话子任务精准识别（MLX/PyTorch、Go 编译、Vite 开发服等）与二次确认安全停止；
   - 核心引擎 `GOMEMLIMIT` / `GOGC` 启动器限额守护、10,240 FD 文件句柄与 RPC 轮询风暴监测；
   - 闲置截图与陈旧 CLI 数据库无损压缩归档至 `~/.gemini/archive/`，支持校验与一键还原；
   - 通过共享 CDP 触发零刷新温和 V8 内存释放，以及 `PPID=1` 孤儿 Sidecar 自动回收。
2. **会话聚光灯（Session Spotlight）**：
   - 原生侧栏三态高亮（品牌蓝运行中 + 实时秒表、琥珀等待输入/审批 + 自动扣除等待时长、翡翠绿刚完成 `✓`），默认采用纯净无左侧竖条胶囊风格；
   - 侧栏顶部可折叠活跃会话坞（按等待 -> 运行 -> 完成排序，一键无刷新跳转，空闲自动隐藏）；
   - 2×2 原生悬停遥测卡片（总 Token、缓存命中率、参考费用、平均吞吐）。
3. **增量 SQLite 用量统计与全文检索**：
   - 零拷贝 Protobuf 解码 + `WHERE idx > last_idx` 增量同步桌面端与 `agy` CLI 会话数据库至 `~/.gemini/antigravity/keel/usage.sqlite`；
   - 周期总览（今日 / 7 天 / 30 天 / 全部）、53 周热力图、模型分布、P50/P90 首字延迟、短间隔异常掉缓存标红与 SQL 分页请求下钻；
   - 支持 USD/CNY 与国际/中文（`万/亿`）计数单位即时切换，内置有界增量全文检索（对话正文、代码块、工具命令）。
4. **输入框极简指标与工作区体验**：
   - 输入框旁极简上下文圆环、吞吐速度码表与子智能体摘要；
   - 紧凑排版、窄屏左侧会话大纲保活、窗口标题 `(N)` 未读数提醒、长文本粘贴自动转附件、自定义字体/气泡着色/`custom.css`；
   - 可选极轻简体中文界面词典（`< 18 KB` + 支持 `custom-i18n.json` 热重载）。
5. **原生双入口与 macOS 直启器**：
   - 顶栏极简状态入口、Antigravity 原生 **设置 -> Keel** 统一配置中心；
   - 支持在 `~/Applications` 一键生成免改原版签名的 `Antigravity (Keel).app` 直启图标（自动带调试端口与内存限额启动）。

---

## 安装与卸载（Antigravity 2.0）

### 环境要求
- **Antigravity 2.0**
- **Node.js `>= 22.5.0`**（零第三方 npm 依赖，直接调用内置 `node:sqlite`）

### 方式一：通过 `agy` 官方 CLI 安装
```bash
agy plugin install https://github.com/kittors/agy-keel
```

### 方式二：运行零依赖安装脚本
```bash
git clone https://github.com/kittors/agy-keel.git
cd agy-keel

# 拷贝安装到 ~/.gemini/config/plugins/agy-keel
sh ./install.sh

# 或软链安装（适合本地开发热改）
sh ./install.sh --link
```

### 卸载
```bash
# 附加 --keep-config 可保留 ~/.gemini/antigravity/keel 配置与统计库
sh ./uninstall.sh --keep-config
```

卸载绝不触碰聊天记录、无损归档文件（`~/.gemini/archive/`）或其他插件。

---

## 本地开发与门禁校验

```bash
npm run verify      # 清单同步、全仓语法、核心微壳 <= 25 KB、单 Observer 与无左侧竖条门禁
npm test            # 运行全部单元测试与端到端测试 (node --test)
npm run pack:plugin # 打包 .tar.gz、.zip 与 SHA256SUMS.txt 至 dist/
npm run preview     # 启动本地预览服务 http://127.0.0.1:4192
```

## 开源协议

[MIT](./LICENSE)
