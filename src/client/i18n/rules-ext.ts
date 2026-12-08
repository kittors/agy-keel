import '../types.d.ts';

const keelI18nApi = window.__AGY_KEEL__;
if (keelI18nApi) {
  type TrFn = (s: string) => string | null;
  type Rule = [RegExp, (m: RegExpExecArray, tr: TrFn, isAttr?: boolean) => string];
  const sub = (s: string, tr: TrFn): string => tr(s) || s;
  const PREFIX_MAP: Record<string, string> = {
    organization: '组织', 'project id': '项目 ID', 'your plan': '当前方案', project: '项目',
    plugin: '插件', permission: '权限', location: '位置', error: '错误', failed: '失败',
    keep: '保留', revoke: '撤销', 'revoke all': '全部撤销', dismiss: '忽略', 'cost summary': '费用摘要',
    conversation: '会话', 'side question': '侧边提问'
  };
  const FAIL_VERB: Record<string, string> = {
    save: '保存', delete: '删除', update: '更新', create: '创建', start: '启动',
    archive: '归档', unarchive: '取消归档', select: '选择', load: '加载'
  };
  const ACTION_VERB: Record<string, string> = {
    open: '打开', close: '关闭', delete: '删除', remove: '移除', configure: '配置',
    enable: '启用', disable: '停用', connect: '连接', disconnect: '断开', stop: '停止',
    restart: '重启', toggle: '切换', view: '查看', show: '显示', hide: '隐藏',
    install: '安装', preview: '预览', cancel: '取消', trust: '信任', untrust: '取消信任', add: '添加'
  };

  const RULES: Rule[] = [
    [/^Show\s+(\d+)\s+More$/i, m => `展开其余 ${m[1]} 项`],
    [/^(?:Show|See)\s+all\s*\((\d+)\)$/i, m => `查看全部 (${m[1]})`],
    [/^Thought for\s+(.+)$/i, m => `思考用时 ${m[1]}`],
    [/^Worked for\s+(.+)$/i, m => `用时 ${m[1]}`],
    [/^(\d+)\s+tasks?\s+running$/i, m => `${m[1]} 个任务运行中`],
    [/^(\d+)\s+files?\s+changed$/i, m => `已修改 ${m[1]} 个文件`],
    [/^(\d+)\s+subagents?\s+running$/i, m => `${m[1]} 个子代理运行中`],
    [/^(\d+)\s+tools?\s+(enabled|disabled)$/i, m => `已${m[2][0].toLowerCase() === 'e' ? '启用' : '停用'} ${m[1]} 个工具`],
    [/^(\d+)\s+selected$/i, m => `已选 ${m[1]} 项`],
    [/^(.+?)\s+\(experimental\)$/i, (m, tr) => `${tr(m[1]) || m[1]}（实验性）`],
    [/^Small holiday details through\s+(.+)$/i, m => `至 ${m[1]} 的节日小装饰`],
    [/^Configure what the agent can do in local and .+ conversations\.?$/i, () => '配置智能体在本地和云端会话中可执行的操作。'],
    [/^When toggled on,\s+(.+?)\s+collects usage data to help Google enhance performance and features\.?$/i, m => `开启后，${m[1]} 将收集使用数据以帮助 Google 改进性能与功能。`],
    [/^Receive product updates, tips, and promotions from Google\s+(.+?)\s+via email\.?$/i, m => `通过邮件接收来自 Google ${m[1]} 的产品更新、使用技巧与活动信息。`],
    [/^Manage\s+(.+?)\s+(?:desktop|app|application)\s+settings\.?$/i, m => `管理 ${m[1]} 应用设置。`],
    [/^Choose\s+(.+?)'s Voice$/i, m => `选择 ${m[1]} 的语音`],
    [/^Show\s+(\d+)\s+More\s+subagents?$/i, m => `展开其余 ${m[1]} 个子代理`],
    [/^Show\s+(\d+)\s+more\s*\((\d+)\s+remaining\)$/i, m => `再显示 ${m[1]} 项（剩余 ${m[2]} 项）`],
    [/^Show\s+(\d+)\s+earlier\s+steps?$/i, m => `展开前 ${m[1]} 个步骤`],
    [/^(?:Show|See)\s+(\d+)\s+more$/i, m => `展开其余 ${m[1]} 项`],
    [/^\+(\d+)\s+more\s*\(Show all\)$/i, m => `还有 ${m[1]} 项（查看全部）`],
    [/^(?:·\s*)?\+(\d+)\s+more$/i, m => (m[0].startsWith('·') ? `· 还有 ${m[1]} 项` : `还有 ${m[1]} 项`)],
    [/^Add\s*\((\d+)\)$/i, m => `添加 (${m[1]})`],
    [/^Send all\s*\((\d+)\)$/i, m => `全部发送 (${m[1]})`],
    [/^Upload all local\s*\((\d+)\)$/i, m => `全部上传本地文件 (${m[1]})`],
    [/^Show in Sidebar\s*\(([^)]+)\)$/i, m => `在侧边栏中显示 (${m[1]})`],
    [/^Showing first\s+(\d+)\s+references?$/i, m => `显示前 ${m[1]} 条引用`],
    [/^(\d+)\s+tools?$/i, m => `${m[1]} 个工具`],
    [/^(\d+)\s+accounts?$/i, m => `${m[1]} 个账号`],
    [/^(\d+)\s+comments?$/i, m => `${m[1]} 条评论`],
    [/^(\d+)\s+repl(?:y|ies)$/i, m => `${m[1]} 条回复`],
    [/^(\d+)\s+users?$/i, m => `${m[1]} 位用户`],
    [/^(\d+)\s*\/\s*(\d+)\s+rows?$/i, m => `${m[1]} / ${m[2]} 行`],
    [/^(\d+)\s+rows?$/i, m => `${m[1]} 行`],
    [/^(\d+)\s+archived$/i, m => `已归档 ${m[1]} 项`],
    [/^(\d+)\s+deleted$/i, m => `已删除 ${m[1]} 项`],
    [/^(\d+)\s+days?$/i, m => `${m[1]} 天`],
    [/^(\d+)\s+seconds?$/i, m => `${m[1]} 秒`],
    [/^(\d+)\s+needing your input$/i, m => `${m[1]} 项待你输入`],
    [/^(\d+)\s+lines?\s+added,\s*(\d+)\s+lines?\s+removed$/i, m => `新增 ${m[1]} 行，删除 ${m[2]} 行`],
    [/^(\d+(?:\.\d+)?)%\s+of the context window used$/i, m => `上下文窗口已使用 ${m[1]}%`],
    [/^Plan,\s*(\d+)\s+of\s+(\d+)\s+steps?\s+done$/i, m => `计划：已完成 ${m[1]} / ${m[2]} 步`],
    [/^(\d+)\s+of\s+(\d+)\s+steps?\s+done$/i, m => `已完成 ${m[1]} / ${m[2]} 步`],
    [/^\((\d+)\s+steps?\)$/i, m => `(${m[1]} 步)`],
    [/^Step\s+(\d+)\s+of\s+(\d+)$/i, m => `第 ${m[1]} / ${m[2]} 步`],
    [/^Question\s+(\d+)\s+of\s+(\d+)$/i, m => `问题 ${m[1]} / ${m[2]}`],
    [/^Go to turn\s+(\d+)\s+of\s+(\d+)$/i, m => `跳转到第 ${m[1]} / ${m[2]} 轮`],
    [/^Turn\s+(\d+)\s+of\s+(\d+)$/i, m => `第 ${m[1]} / ${m[2]} 轮`],
    [/^Turn\s+(\d+)$/i, m => `第 ${m[1]} 轮`],
    [/^Chunk\s+(\d+)$/i, m => `分块 ${m[1]}`],
    [/^Source\s+(\d+)$/i, m => `来源 ${m[1]}`],
    [/^Go to slide\s+(\d+)$/i, m => `跳转到第 ${m[1]} 页幻灯片`],
    [/^Go to page\s+(\d+)$/i, m => `跳转到第 ${m[1]} 页`],
    [/^Page\s+(\d+)\s+failed to load$/i, m => `第 ${m[1]} 页加载失败`],
    [/^Unfold lines\s+(\d+)-(\d+)$/i, m => `展开第 ${m[1]}-${m[2]} 行`],
    [/^Playback speed\s+([0-9.]+)x$/i, m => `播放速度 ${m[1]}x`],
    [/^Zoom\s+(\d+)%,\s*reset to fit$/i, m => `缩放 ${m[1]}%，点击重置适应窗口`],
    [/^Low contrast ratio\s*\(([^)]+)\)\.\s*Text may be hard to read\.?$/i, m => `对比度较低 (${m[1]})，文字可能不易辨认。`],
    [/^Running for\s+(.+)$/i, m => `已运行 ${m[1]}`],
    [/^Waiting for command completion\s*\(up to\s+(\d+)\s+seconds?\)$/i, m => `等待命令执行完成（最多 ${m[1]} 秒）`],
    [/^Retrying transcription\s*\(attempt\s+(\d+)\)\.{3}$/i, m => `正在重试语音转写（第 ${m[1]} 次）…`],
    [/^·\s*Expires\s+(.+?)\s*\((\d+)d left\)$/i, m => `· ${m[1]} 到期（剩余 ${m[2]} 天）`],
    [/^,\s*expires\s+(.+)$/i, m => `，${m[1]} 到期`],
    [/^Triggered\s+(.+)$/i, m => `触发于 ${m[1]}`],
    [/^Controls permissions for\s+(.+?)\s+conversations\.?$/i, (m, tr) => `控制${sub(m[1], tr)}会话的权限策略。`],
    [/^(Organization|Project ID|Your plan|Project|Plugin|Permission|Location|Error|Failed|Keep|Revoke|Revoke all|Dismiss|Cost summary|Conversation|Side Question):\s*(.+)$/i, (m, tr) => `${PREFIX_MAP[m[1].toLowerCase()] || m[1]}：${sub(m[2], tr)}`],
    [/^Edit side question title:\s*(.+)$/i, m => `编辑侧边提问标题：${m[1]}`],
    [/^Load older messages,\s*showing\s+(\d+)\s+of\s+(\d+)$/i, m => `加载更早的消息，当前显示 ${m[1]} / ${m[2]} 条`],
    [/^Select model,\s*current:\s*(.+?)\.\s*Applies to \/btw and messages sent after this turn$/i, m => `选择模型，当前：${m[1]}（适用于 /btw 与本轮之后发送的消息）`],
    [/^Select model,\s*current:\s*(.+)$/i, m => `选择模型，当前：${m[1]}`],
    [/^Agent permissions preset:\s*(.+?),\s*Permissions cannot be changed while the agent is running$/i, (m, tr) => `智能体权限预设：${sub(m[1], tr)}（智能体运行期间无法修改权限）`],
    [/^Agent permissions preset:\s*(.+)$/i, (m, tr) => `智能体权限预设：${sub(m[1], tr)}`],
    [/^Open conversation\s+([A-Za-z0-9_-]{6,64})$/i, m => `打开会话 ${m[1]}`],
    [/^Open Subagent:\s*(.+)$/i, m => `打开子代理：${m[1]}`],
    [/^Move to Group:\s*(.+)$/i, m => `移动到分组：${m[1]}`],
    [/^Edit comment:\s*(.+)$/i, m => `编辑评论：${m[1]}`],
    [/^Fix with Agent:\s*(.+)$/i, m => `使用智能体修复：${m[1]}`],
    [/^Connect GitHub:\s*(.+)$/i, m => `连接 GitHub：${m[1]}`],
    [/^Filter skills and rules:\s*(.+)$/i, m => `筛选技能与规则：${m[1]}`],
    [/^Open URL in system browser:\s*(.+)$/i, m => `在系统浏览器中打开网址：${m[1]}`],
    [/^Account this MCP server uses:\s*(.+)$/i, m => `此 MCP 服务使用的账号：${m[1]}`],
    [/^Available AI credits:\s*(.+)$/i, m => `可用 AI 额度点数：${m[1]}`],
    [/^View Diff for\s+(.+)$/i, m => `查看 ${m[1]} 的差异`],
    [/^More (?:actions|options) for\s+(.+)$/i, m => `${m[1]} 的更多操作`],
    [/^More for\s+(.+)$/i, m => `${m[1]} 的更多选项`],
    [/^Details for\s+(.+)$/i, m => `${m[1]} 详情`],
    [/^Permission for\s+(.+)$/i, m => `${m[1]} 的权限`],
    [/^Label for\s+(.+)$/i, m => `${m[1]} 的标签`],
    [/^Auth(?:orization)? code for\s+(.+)$/i, m => `${m[1]} 的授权码`],
    [/^App view for\s+(.+)$/i, m => `${m[1]} 应用视图`],
    [/^Keyboard input for\s+(.+)$/i, m => `${m[1]} 键盘输入`],
    [/^Live tab of\s+(.+)$/i, m => `${m[1]} 的实时标签页`],
    [/^Message from\s+(.+)$/i, m => `来自 ${m[1]} 的消息`],
    [/^Forked from\s+(.+)$/i, m => `分支自 ${m[1]}`],
    [/^Clone from\s+(.+)$/i, m => `克隆自 ${m[1]}`],
    [/^Detached at\s+(.+)$/i, m => `分离头指针于 ${m[1]}`],
    [/^(?:·\s*)?Verified by\s+(.+)$/i, m => (m[0].startsWith('·') ? `· 已由 ${m[1]} 验证` : `已由 ${m[1]} 验证`)],
    [/^Preview unavailable\s*[\u2014-]\s*(.+)$/i, (m, tr) => `暂不支持预览：${sub(m[1], tr)}`],
    [/^System default\s*\((.+)\)$/i, (m, tr) => `跟随系统 (${sub(m[1], tr)})`],
    [/^Switch environment\s*\((.+)\)$/i, (m, tr) => `切换环境 (${sub(m[1], tr)})`],
    [/^Version\s+([0-9][0-9A-Za-z._-]*)$/i, m => `版本 ${m[1]}`],
    [/^Open the\s+(.+?)\s+plugin$/i, m => `打开 ${m[1]} 插件`],
    [/^Open\s+(.+?)\s+skill$/i, m => `打开 ${m[1]} 技能`],
    [/^Run\s+(.+?)\s+now$/i, m => `立即运行 ${m[1]}`],
    [/^Delete cookies for\s+(.+)$/i, m => `清除 ${m[1]} 的 Cookie`],
    [/^Delete all\s+(.+?)\s+data\??$/i, m => `删除全部 ${m[1]} 数据${m[0].endsWith('?') ? '？' : ''}`],
    [/^Remove\s+(.+?)\s+from list$/i, m => `从列表中移除 ${m[1]}`],
    [/^Remove\s+(.+?)\s+from Recent$/i, m => `从最近记录中移除 ${m[1]}`],
    [/^Remove context from\s+(.+)$/i, m => `移除 ${m[1]} 的上下文`],
    [/^Remove from\s+(.+)$/i, (m, tr) => `从${sub(m[1], tr)}移除`],
    [/^Move to\s+(.+)$/i, (m, tr) => `移动到${sub(m[1], tr)}`],
    [/^Show\s+(.+?)\s+in folder$/i, m => `在文件夹中显示 ${m[1]}`],
    [/^View\s+(.+?)\s+full screen$/i, m => `全屏查看 ${m[1]}`],
    [/^Sign in to\s+(.+?)\s*\((.+)\)$/i, m => `登录 ${m[1]} (${m[2]})`],
    [/^Sign in to\s+(.+)$/i, m => `登录 ${m[1]}`],
    [/^Connected to\s+(.+)$/i, m => `已连接到 ${m[1]}`],
    [/^Couldn't connect to\s+(.+)$/i, m => `无法连接到 ${m[1]}`],
    [/^Reset\s+(.+?)\s+to default$/i, (m, tr) => `将${sub(m[1], tr)}恢复默认`],
    [/^Reset\s+(\d+)\s+overrides?$/i, m => `重置 ${m[1]} 项覆盖`],
    [/^Select\s+(.+?)\s+Theme$/i, (m, tr) => `选择${sub(m[1], tr)}主题`],
    [/^Edit\s+(.+?)\s+in chat$/i, m => `在对话中编辑 ${m[1]}`],
    [/^Edit\s+(.+?)\s+name$/i, (m, tr) => `编辑${sub(m[1], tr)}名称`],
    [/^Review\s+(.+?)\s+before installing$/i, m => `安装前检查 ${m[1]}`],
    [/^Upload\s+(.+?)\s+to Remote$/i, m => `上传 ${m[1]} 到远程`],
    [/^Retry uploading\s+(.+)$/i, m => `重试上传 ${m[1]}`],
    [/^Upload failed for\s+(.+)$/i, m => `${m[1]} 上传失败`],
    [/^Uploading\s+(.+)$/i, m => `正在上传 ${m[1]}`],
    [/^Loading\s+(.+?)\.{3}$/i, (m, tr) => `正在加载${sub(m[1], tr)}…`],
    [/^Add shortcut for\s+(.+)$/i, (m, tr) => `为${sub(m[1], tr)}添加快捷键`],
    [/^Remove shortcut\s+(.+?)\s+for\s+(.+)$/i, (m, tr) => `移除${sub(m[2], tr)}的快捷键 ${m[1]}`],
    [/^Shortcut\s+(.+?)\s+for\s+(.+)$/i, (m, tr) => `${sub(m[2], tr)}的快捷键 ${m[1]}`],
    [/^Recording shortcut for\s+(.+?)\.\s*Press keys to bind,\s*Enter to save,\s*Escape to cancel\.?$/i, (m, tr) => `正在录制「${sub(m[1], tr)}」的快捷键：按键绑定，Enter 保存，Esc 取消。`],
    [/^Plugins in\s+(.+)$/i, m => `${m[1]} 中的插件`],
    [/^React with\s+(.+)$/i, m => `添加 ${m[1]} 表情回应`],
    [/^Reply in thread to\s+(.+)$/i, m => `在话题中回复 ${m[1]}`],
    [/^Search Google for\s+"(.+)"$/i, m => `在 Google 中搜索“${m[1]}”`],
    [/^No connectors match\s+"(.+)"$/i, m => `没有匹配“${m[1]}”的连接器`],
    [/^No MCP servers found for\s+"(.+)"$/i, m => `未找到与“${m[1]}”匹配的 MCP 服务`],
    [/^No matching languages for\s+"(.+)"$/i, m => `未找到匹配“${m[1]}”的语言`],
    [/^No\s+([a-z][a-z\s-]{1,28})\s+found$/i, (m, tr) => `未找到${sub(m[1].trim(), tr)}`],
    [/^Nothing is running on port\s+(\d+)$/i, m => `端口 ${m[1]} 上没有正在运行的服务`],
    [/^The preview did not respond on port\s+(\d+)\.?$/i, m => `端口 ${m[1]} 上的预览服务未响应。`],
    [/^The\s+(.+?)\s+workspace is not running$/i, m => `${m[1]} 工作区未在运行`],
    [/^Changes take effect after restarting\s+(.+?)\.?$/i, m => `重启 ${m[1]} 后更改生效。`],
    [/^Saved Gemini API key ending in\s+(.+)$/i, m => `已保存尾号为 ${m[1]} 的 Gemini API 密钥`],
    [/^Welcome to\s+(.+?)!$/i, m => `欢迎使用 ${m[1]}！`],
    [/^Help us improve\s+(.+?)\.?$/i, m => `帮助我们改进 ${m[1]}。`],
    [/^(.+?)\s+is offline$/i, m => `${m[1]} 当前离线`],
    [/^A file already exists at\s+(.+?)\.?$/i, m => `${m[1]} 处已存在同名文件。`],
    [/^Install folder\s+"(.+?)"\s+is already in use$/i, m => `安装目录“${m[1]}”已被占用`],
    [/^Always allow\s+(.+?)\s*\(still asks before deleting or sending\)$/i, m => `始终允许 ${m[1]}（删除或发送前仍会询问）`],
    [/^Never allow\s+(.+)$/i, m => `永不允许 ${m[1]}`],
    [/^Trust folders in\s+(.+?)\?$/i, m => `是否信任 ${m[1]} 中的文件夹？`],
    [/^Allow\s+(.+?)\?$/i, m => `允许 ${m[1]} 吗？`],
    [/^Stop\s+(\d+)\s+selected$/i, m => `停止已选的 ${m[1]} 项`],
    [/^Stop\s+(.+?)\?$/i, m => `确认停止 ${m[1]}？`],
    [/^Move this conversation to\s+"(.+?)"\?$/i, m => `确认将此会话移动到“${m[1]}”？`],
    [/^Remove this conversation from its\s+(.+?)\?$/i, (m, tr) => `确认将此会话从所属${sub(m[1], tr)}中移除？`],
    [/^Relaunch\s+(.+?)\s+to finish Screen Recording\.?$/i, m => `重新启动 ${m[1]} 以完成屏幕录制授权。`],
    [/^Relaunch\s+(.+?)\s+for\s+(.+)$/i, m => `为 ${m[2]} 重新启动 ${m[1]}`],
    [/^Deleted\s+"(.+?)"\.?$/i, m => `已删除“${m[1]}”。`],
    [/^Started\s+"(.+?)"\.?$/i, m => `已启动“${m[1]}”。`],
    [/^Restarted\s+"(.+?)"\.?$/i, m => `已重启“${m[1]}”。`],
    [/^Enabled\s+"(.+?)"\.?$/i, m => `已启用“${m[1]}”。`],
    [/^Created automation\s+"(.+?)"\.?$/i, m => `已创建自动化“${m[1]}”。`],
    [/^Blocked navigation to\s+"(.+?)"$/i, m => `已阻止跳转至“${m[1]}”`],
    [/^Blocked popup to\s+"(.+?)"$/i, m => `已阻止弹出窗口“${m[1]}”`],
    [/^Blocked external popup navigation to\s+"(.+?)"$/i, m => `已阻止外部弹窗跳转至“${m[1]}”`],
    [/^Blocked cross-origin subframe\s+"(.+?)"$/i, m => `已阻止跨域子框架“${m[1]}”`],
    [/^The browser blocked the download of\s+(.+)$/i, m => `浏览器已阻止下载 ${m[1]}`],
    [/^Failed to (save|delete|update|create|start|archive|unarchive|select|load)\s+(.+)$/i, (m, tr) => `${FAIL_VERB[m[1].toLowerCase()] || m[1]}失败：${sub(m[2], tr)}`],
    [/^(\d+)\s+agents?\s+working quietly in the background\.\s*Anything that needs your input will show up here\.?$/i, m => `${m[1]} 个智能体正在后台静默工作，需要你参与的事项会显示在这里。`],
    [/^You have\s+(\d+)\s+conversations?\s+in progress\.\s*Updating will interrupt them,\s*and they will automatically resume once the update completes\.?$/i, m => `当前有 ${m[1]} 个进行中的会话。更新将暂时中断它们，更新完成后会自动恢复。`],
    [/^You have\s+(\d+)\s+conversations?\s+in progress\.\s*Updating will cancel them and you'll need to manually restart them\.?$/i, m => `当前有 ${m[1]} 个进行中的会话。更新将取消它们，之后需要你手动重新启动。`],
    [/^(.+?)\s+color picker$/i, (m, tr) => `${sub(m[1], tr)}取色器`],
    [/^(.+?)\s+download progress$/i, m => `${m[1]} 下载进度`],
    [/^(.+?):\s*([0-9,]+)\s+tokens?$/i, (m, tr) => `${sub(m[1], tr)}：${m[2]} Token`],
    [/^(Open|Close|Delete|Remove|Configure|Enable|Disable|Connect|Disconnect|Stop|Restart|Toggle|View|Show|Hide|Install|Preview|Cancel|Trust|Untrust|Add)\s+([^\r\n]{1,64})$/i, (m, tr, isAttr) => {
      const rest = m[2].trim();
      const trRest = tr(rest);
      if (!isAttr && !trRest) return '';
      return `${ACTION_VERB[m[1].toLowerCase()] || m[1]} ${trRest || rest}`;
    }]
  ];

  interface CompiledTpl {
    re: RegExp;
    zh: string;
    slots: number[];
    attrOnly: boolean;
    score: number;
  }
  const tplBuckets: Record<string, CompiledTpl[]> = {};
  const tplWild: CompiledTpl[] = [];
  const tplCache = new Map<string, string | null>();
  const escRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const compileTemplates = (pairs: Array<readonly [string, string]>): void => {
    for (const k in tplBuckets) delete tplBuckets[k];
    tplWild.length = 0;
    tplCache.clear();
    const list: Array<{ bKey: string; item: CompiledTpl }> = [];
    for (const pair of pairs) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') continue;
      const en = pair[0].replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...').replace(/\s+/g, ' ').trim();
      const zh = pair[1];
      if (!en || !zh || !en.includes('{0}')) continue;
      const parts = en.split(/(\{\d+\})/);
      let pat = '^';
      const slots: number[] = [];
      let staticLen = 0;
      for (let i = 0; i < parts.length; i++) {
        const seg = parts[i];
        const sm = /^\{(\d+)\}$/.exec(seg);
        if (sm) {
          const idx = Number(sm[1]);
          const prev = parts[i - 1] || '';
          const next = parts[i + 1] || '';
          const isPlural = /[A-Za-z]$/.test(prev) && !zh.includes(`{${idx}}`) && (!next || /^[\s.,!?:;)]/.test(next));
          if (isPlural) {
            pat += '(?:s|es|ies)?';
          } else {
            slots.push(idx);
            pat += i === parts.length - 1 ? '(.+)' : '(.+?)';
          }
        } else if (seg) {
          staticLen += seg.length;
          pat += escRe(seg).replace(/\\ /g, '\\s+');
        }
      }
      if (!slots.length || staticLen < 3) continue;
      pat += '$';
      let re: RegExp;
      try { re = new RegExp(pat, 'i'); } catch { continue; }
      const firstSeg = (parts[0] || '').trim();
      const attrOnly = firstSeg.length > 0 && !firstSeg.includes(' ') && parts.length <= 3 && !(parts[2] || '').trim();
      const bKey = firstSeg ? firstSeg[0].toLowerCase() : '*';
      list.push({ bKey, item: { re, zh, slots, attrOnly, score: staticLen } });
    }
    list.sort((a, b) => b.item.score - a.item.score);
    for (const entry of list) {
      if (entry.bKey === '*') tplWild.push(entry.item);
      else (tplBuckets[entry.bKey] ||= []).push(entry.item);
    }
  };

  const SLOT_ENUM: Record<string, string> = {
    remote: '远程', cloud: '云端', local: '本地', locally: '本地', remotely: '远程',
    'in the cloud': '云端', 'on this computer': '本机', desktop: '桌面端', web: '网页端'
  };
  const matchTemplate = (n: string, tr: TrFn, isAttr = false): string | null => {
    const ck = `${isAttr ? '1' : '0'}:${n}`;
    if (tplCache.has(ck)) return tplCache.get(ck) ?? null;
    const cands = tplBuckets[n[0]?.toLowerCase() || ''];
    const tryList = (arr?: CompiledTpl[]): string | null => {
      if (!arr) return null;
      for (const item of arr) {
        const m = item.re.exec(n);
        if (!m) continue;
        if (item.attrOnly && !isAttr) {
          const v0 = (m[1] || '').trim();
          if (!tr(v0)) continue;
        }
        let out = item.zh;
        for (let i = 0; i < item.slots.length; i++) {
          const raw = (m[i + 1] || '').trim();
          let rep = raw.length <= 48 ? (SLOT_ENUM[raw.toLowerCase()] || tr(raw) || raw) : raw;
          if (rep === raw && /\b(?:days?|hours?|minutes?|mins?|seconds?|secs?)\b/i.test(raw)) {
            rep = raw
              .replace(/\b(\d+)\s+days?\b/gi, '$1 天')
              .replace(/\b(\d+)\s+hours?\b/gi, '$1 小时')
              .replace(/\b(\d+)\s+min(?:ute)?s?\b/gi, '$1 分钟')
              .replace(/\b(\d+)\s+sec(?:ond)?s?\b/gi, '$1 秒')
              .replace(/,\s*/g, ' ');
          }
          out = out.split(`{${item.slots[i]}}`).join(rep);
        }
        return out.replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, '$1$2');
      }
      return null;
    };
    const hit = tryList(cands) || tryList(tplWild);
    if (tplCache.size > 2400) tplCache.clear();
    tplCache.set(ck, hit);
    return hit;
  };

  keelI18nApi.addI18nRules?.(RULES);
  keelI18nApi.setI18nTemplates = (pairs: Array<readonly [string, string]>) => {
    compileTemplates(pairs);
    keelI18nApi.triggerI18nSweep?.();
  };
  keelI18nApi.matchI18nTemplate = matchTemplate;
  const pending = keelI18nApi.getPendingI18nTemplates?.();
  if (pending && pending.length) {
    compileTemplates(pending);
    keelI18nApi.triggerI18nSweep?.();
  }
}
