import type { KeelClientBoot } from '../types.d.ts';

export interface ApprovalCandidateMeta {
  buttonText: string;
  containerText: string;
  disabled?: boolean;
  insideSettings?: boolean;
  insideOwnRoot?: boolean;
  hasQuestionInputs?: boolean;
}

const SINGLE_ALLOW_RE = /^(?:run|allow|allow once|approve|accept|confirm|yes,\s*allow|allow command|run command|运行|允许|允许一次|批准|同意|放行|执行)$/i;
const FORBIDDEN_BTN_RE = /(?:always|forever|all future|don'?t ask|trust|yolo|permanent|allow all|never ask|cancel|reject|deny|decline|stop|delete|reset|drop|submit|skip|other|全部允许|始终|永久|不再询问|全局|拒绝|取消|停止|删除|提交|跳过|其他)/i;
const PERMISSION_CONTEXT_RE = /(?:run command|execute|permission|approve|subagent|allow this|command execution|tool call|terminal|wants to run|needs approval|运行命令|执行命令|权限|审批|子智能体|子代理|请求执行|是否允许)/i;
const QUESTION_CONTEXT_RE = /(?:ask_question|select all that apply|choose an option|other\.\.\.|请选择|多项选择|自定义回答)/i;

/**
 * 严格白名单审批判定：
 * 1) 永不触碰设置弹窗、自身节点、禁用按钮、普通问答（含单选/多选/Submit）以及任何永久/全局授权按钮；
 * 2) 仅放行明确位于命令或子智能体权限审批容器内的单次允许按钮。
 */
export function classifyApprovalButton(meta: ApprovalCandidateMeta): { allow: boolean; reason: string } {
  if (meta.disabled) return { allow: false, reason: 'disabled' };
  if (meta.insideSettings) return { allow: false, reason: 'settings_dialog' };
  if (meta.insideOwnRoot) return { allow: false, reason: 'own_root' };
  if (meta.hasQuestionInputs) return { allow: false, reason: 'ask_question_inputs' };

  const btn = String(meta.buttonText || '').replace(/\s+/g, ' ').trim();
  const ctx = String(meta.containerText || '').replace(/\s+/g, ' ').trim();
  if (!btn || btn.length > 32) return { allow: false, reason: 'invalid_label' };
  if (FORBIDDEN_BTN_RE.test(btn)) return { allow: false, reason: 'forbidden_keyword' };
  if (QUESTION_CONTEXT_RE.test(ctx)) return { allow: false, reason: 'question_context' };
  if (!SINGLE_ALLOW_RE.test(btn)) return { allow: false, reason: 'not_whitelisted' };
  if (!PERMISSION_CONTEXT_RE.test(ctx)) return { allow: false, reason: 'missing_permission_context' };
  return { allow: true, reason: 'single_permission_allow' };
}

const api = typeof window !== 'undefined' ? window.__AGY_KEEL__ : undefined;
if (api) {
  const TOAST_ID = 'agy-keel-ux-toast';
  const clickedButtons = new WeakSet<HTMLButtonElement>();
  let lastClickMs = 0;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const showHint = (msg: string): void => {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      el.setAttribute('data-agy-ext-root', api.EXT_ROOT);
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el?.classList.remove('is-show'); }, 1800);
  };

  const scanAndApprove = (boot: KeelClientBoot | null): void => {
    if (!boot?.config?.ux?.autoApprovePermission) return;
    const now = Date.now();
    if (now - lastClickMs < 800) return;

    const scopes = document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [role="alertdialog"], main [data-testid*="approval"], main [data-testid*="permission"], main [data-testid*="command"], main [class*="approval"], main [class*="permission"]'
    );
    for (const scope of scopes) {
      if (scope.querySelector('[data-testid="settings-search-input"]')) continue;
      if (scope.closest(`[data-agy-ext-root="${api.EXT_ROOT}"]`)) continue;
      const hasQuestionInputs = Boolean(scope.querySelector('input[type="radio"], input[type="checkbox"], [role="radiogroup"], [role="radio"]'));
      const containerText = (scope.textContent || '').slice(0, 600);
      const buttons = scope.querySelectorAll<HTMLButtonElement>('button');
      for (const btn of buttons) {
        if (clickedButtons.has(btn)) continue;
        const rect = btn.getBoundingClientRect();
        if (rect.width < 12 || rect.height < 12) continue;
        const verdict = classifyApprovalButton({
          buttonText: btn.textContent || btn.getAttribute('aria-label') || '',
          containerText,
          disabled: btn.disabled || btn.getAttribute('aria-disabled') === 'true',
          insideSettings: Boolean(btn.closest('[data-testid="settings-dialog"]')),
          insideOwnRoot: Boolean(btn.closest(`[data-agy-ext-root="${api.EXT_ROOT}"]`)),
          hasQuestionInputs
        });
        if (verdict.allow) {
          clickedButtons.add(btn);
          lastClickMs = now;
          try { btn.click(); } catch {}
          showHint(`已自动放行单次审批：${(btn.textContent || '').trim()}`);
          return;
        }
      }
    }
  };

  api.registerSlice('ux-auto-approve', {
    init(_a, boot) { scanAndApprove(boot); },
    onState(_s, boot) { scanAndApprove(boot); },
    onTick(_s, boot) { scanAndApprove(boot); },
    dispose() {
      if (toastTimer) clearTimeout(toastTimer);
    }
  });
}
