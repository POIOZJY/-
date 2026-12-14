import { extension_prompt_types } from '../../../../script.js';
import { buildReplyPrompt, ensureReplyPrompt } from './core.mjs';

const KEY = 'poiozjy_long_reply';
const BUTTON_ID = 'poiozjy-reply-control-toggle';

const getContext = () => SillyTavern.getContext();
const enabled = ctx => ctx.extensionSettings[KEY]?.enabled === true;

let button;
let request;

function setButtonState(on) {
    button.setAttribute('aria-pressed', String(on));
    button.title = on
        ? '深度回复已开启。优先保证质量，尽量充分展开。点击关闭。'
        : '深度回复已关闭，点击开启。';
}

function clearPrompt() {
    if (!request) return;
    request = undefined;
    getContext().setExtensionPrompt(KEY, '', extension_prompt_types.IN_PROMPT, 0);
}

function mountButton() {
    const wand = document.querySelector('#leftSendForm #extensionsMenuButton');
    if (!wand || button) return;

    button = document.createElement('button');
    button.id = BUTTON_ID;
    button.type = 'button';
    button.className = 'fa-solid fa-file-lines';
    button.setAttribute('aria-label', '深度回复');
    button.addEventListener('click', () => {
        const ctx = getContext();
        const on = !enabled(ctx);
        ctx.extensionSettings[KEY] = { ...ctx.extensionSettings[KEY], enabled: on };
        ctx.saveSettingsDebounced();
        if (!on) clearPrompt();
        setButtonState(on);
    });
    wand.after(button);
    setButtonState(enabled(getContext()));
}

globalThis.poiozjyLongReplyPrompt = (_chat, _contextSize, _abort, type) => {
    const ctx = getContext();
    const prompt = enabled(ctx) ? buildReplyPrompt(type) : '';
    request = prompt ? { scope: ctx, type: type ?? 'normal', prompt } : undefined;
    ctx.setExtensionPrompt(KEY, prompt, extension_prompt_types.IN_PROMPT, 0);
};

const { eventSource, eventTypes } = getContext();
eventSource.on(eventTypes.APP_READY, mountButton);
eventSource.on(eventTypes.CHAT_COMPLETION_SETTINGS_READY, data => {
    if (!request || (data.type ?? 'normal') !== request.type) return;

    const ctx = getContext();
    const { scope, prompt } = request;
    if (!enabled(ctx) || ctx.chatMetadata !== scope.chatMetadata
        || ctx.chatId !== scope.chatId || ctx.groupId !== scope.groupId) return;

    ensureReplyPrompt(data.messages, prompt);
});

for (const event of [
    eventTypes.CHAT_CHANGED,
    eventTypes.GENERATION_STOPPED,
    eventTypes.GENERATION_ENDED,
    eventTypes.MAIN_API_CHANGED,
    eventTypes.CHATCOMPLETION_SOURCE_CHANGED,
    eventTypes.CHATCOMPLETION_MODEL_CHANGED,
]) {
    if (event) eventSource.on(event, clearPrompt);
}
