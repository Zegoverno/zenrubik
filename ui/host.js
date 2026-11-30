// The host side: MCP Apps (zenbot, Claude, ChatGPT) when we are inside one, nothing when we are not.
// Under zenbot (its `zen` host context) the cube also takes part in zenbot's keyboard model: it declares its
// commands (zen/commands), forwards the keys it does not use (zen/key), runs zen/command, and takes the
// focus on zen/focus (PLUGINS.md, "Keys and commands"). Elsewhere none of those notifications is sent.
import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

export const host = { connected: false, zen: false, pane: '', slot: '' };

const note = method => z.object({ method: z.literal(method), params: z.unknown().optional() });

/**
 * Connects when this page is inside a host's frame; resolves to `app` or null (standalone, or no answer in time).
 * `on` handles: command(id), focus(), toolResult(structuredContent).
 */
export async function connectHost(version, on) {
  if (window.parent === window) return null;
  const app = new App({ name: 'zenrubiks', version });
  const apply = ctx => {
    if (!ctx) return;
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    const zen = ctx.zen && typeof ctx.zen === 'object' ? ctx.zen : null;
    host.zen = !!zen; host.pane = zen?.pane === 'board' || zen?.pane === 'side' ? zen.pane : ''; host.slot = typeof zen?.slot === 'string' ? zen.slot : '';
    document.documentElement.toggleAttribute('data-zen', host.zen);
  };
  app.onhostcontextchanged = ctx => apply({ ...app.getHostContext(), ...ctx });
  app.ontoolresult = r => on.toolResult?.(r?.structuredContent);
  app.setNotificationHandler(note('zen/command'), n => { const id = n.params?.id; if (typeof id === 'string') on.command(id); });
  app.setNotificationHandler(note('zen/focus'), n => { if (n.params?.focused === true) on.focus(); });
  try {
    await Promise.race([app.connect(), new Promise((_, no) => setTimeout(() => no(new Error('no host')), 2500))]);
  } catch { return null; }
  apply(app.getHostContext());
  host.connected = true;
  return app;
}

export const zenSend = (app, method, params) => app?.notification({ method, params }).catch(() => {});
