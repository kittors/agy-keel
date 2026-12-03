import { existsSync, readFileSync } from 'node:fs';
import { CUSTOM_I18N_PATH } from '../../core/paths.mjs';

/**
 * 极轻高频简体中文词典（< 6 KB，取代 2.6 MB 的 13 国全量语言包）。
 * 仅作用于菜单、按钮、设置项与侧栏标签，绝不改写聊天正文和代码块。
 */
export const CORE_ZH_DICT = Object.freeze({
  'New conversation': '新建对话',
  'New Conversation': '新建对话',
  'Conversations': '会话列表',
  'Projects': '项目',
  'Workspaces': '工作区',
  'Customizations': '插件与定制',
  'Settings': '设置',
  'General': '常规',
  'Appearance': '外观',
  'Browser': '浏览器',
  'Models': '模型',
  'Permissions': '权限',
  'Account': '账号',
  'Search conversations': '搜索会话',
  'Search': '搜索',
  'Fork conversation': '分支出新会话',
  'Archive': '归档',
  'Unarchive': '取消归档',
  'Delete': '删除',
  'Rename': '重命名',
  'Pin': '置顶',
  'Unpin': '取消置顶',
  'Copy': '复制',
  'Retry': '重试',
  'Cancel': '取消',
  'Save': '保存',
  'Reset': '重置',
  'Approve': '允许',
  'Approve once': '仅允许本次',
  'Always approve': '始终允许',
  'Reject': '拒绝',
  'Send': '发送',
  'Stop': '停止',
  'Thinking': '思考中',
  'Running': '运行中',
  'Completed': '已完成',
  'Waiting for input': '等待输入',
  'Open in Editor': '在编辑器中打开',
  'Reveal in Finder': '在访达中显示',
  'Add Project': '添加项目',
  'Open Folder': '打开文件夹',
  'Close': '关闭',
  'Done': '完成'
});

export function loadMergedZhDict(customPath = CUSTOM_I18N_PATH) {
  const dict = { ...CORE_ZH_DICT };
  try {
    if (existsSync(customPath)) {
      const parsed = JSON.parse(readFileSync(customPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        let count = 0;
        for (const [k, v] of Object.entries(parsed)) {
          if (count++ >= 500) break;
          if (typeof k === 'string' && typeof v === 'string' && k.length <= 120 && v.length <= 160) {
            dict[k] = v;
          }
        }
      }
    }
  } catch {}
  return dict;
}
