import { extension_prompt_roles, extension_prompt_types } from '../../../../script.js';
import { buildReminder, buildReplyPrompt, ensureReplyPrompt } from './core.mjs';

const KEY = 'poiozjy_long_reply';
const REMINDER_KEY = KEY + '_reminder';
const BUTTON_ID = 'poiozjy-reply-control-toggle';

const getContext = () => SillyTavern.getContext();
const enabled = ctx => ctx.extensionSettings[KEY]?.enabled === true;

let request;

function setButtonState(button, on) {
    button.setAttribute('aria-pressed', String(on));
    button.title = on
        ? '深度回复已开启。每轮加强推敲和复核。点击关闭。'
        : '深度回复已关闭，点击开启。';
}

function mountButton() {
    const bar = document.getElementById('leftSendForm');
    if (!bar) return;
    const existing = document.getElementById(BUTTON_ID);
    if (existing) {
        setButtonState(existing, enabled(getContext()));
        return;
    }

    const button = document.createElement('button');
    button.id = BUTTON_ID;
    button.type = 'button';
    button.setAttribute('aria-label', '深度回复');
    button.innerHTML = `
        <svg viewBox="0 0 28 28" aria-hidden="true" focusable="false" fill="none"
             stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path class="plume" d="M6.1 21.7C6.5 12.2 13.3 4.9 25 3c-.5 4.2-1.6 7.6-3.4 10.4l-5.1 1.7 3.5.4c-2.8 3.7-7.4 6-13.9 6.2Z"/>
            <path d="M2.9 25.1Q9.4 16.2 18.7 9.2"/>
            <path fill="currentColor" stroke="none" d="M6.3 1.2C7 5 7.6 5.7 11.4 6.4 7.6 7.1 7 7.8 6.3 11.6 5.6 7.8 5 7.1 1.2 6.4 5 5.7 5.6 5 6.3 1.2Z"/>
        </svg>`;
    button.addEventListener('click', () => {
        const ctx = getContext();
        const on = !enabled(ctx);
        ctx.extensionSettings[KEY] = { ...ctx.extensionSettings[KEY], enabled: on };
        ctx.saveSettingsDebounced();
        if (!on) clearPrompts();
        setButtonState(button, on);
    });
    const wand = bar.querySelector('#extensionsMenuButton');
    if (wand) wand.after(button);
    else bar.append(button);
    setButtonState(button, enabled(getContext()));
}

function setPrompts(ctx, prompt, reminder) {
    // Use native slots so SillyTavern can budget both before trimming history.
    const { IN_PROMPT, IN_CHAT } = extension_prompt_types;
    const { SYSTEM } = extension_prompt_roles;
    ctx.setExtensionPrompt(KEY, prompt, IN_PROMPT, 0, false, SYSTEM);
    ctx.setExtensionPrompt(REMINDER_KEY, reminder, IN_CHAT, 1, false, SYSTEM);
}

function clearPrompts() {
    if (!request) return;
    request = undefined;
    setPrompts(getContext(), '', '');
}

globalThis.poiozjyLongReplyPrompt = (_chat, _contextSize, _abort, type = 'normal') => {
    const ctx = getContext();
    const prompt = enabled(ctx) ? buildReplyPrompt(type) : '';
    if (!prompt) return clearPrompts();

    const reminder = buildReminder(type);
    const { chat, chatId, groupId, characterId } = ctx;
    request = { chat, chatId, groupId, characterId, type: type ?? 'normal', prompt, reminder };
    setPrompts(ctx, prompt, reminder);
};

const { eventSource, eventTypes } = getContext();
eventSource.on(eventTypes.APP_READY, mountButton);
eventSource.on(eventTypes.CHAT_COMPLETION_SETTINGS_READY, data => {
    if (!request || (data.type ?? 'normal') !== request.type) return;

    const ctx = getContext();
    if (!enabled(ctx) || ctx.chat !== request.chat || ctx.chatId !== request.chatId
        || ctx.groupId !== request.groupId || ctx.characterId !== request.characterId) {
        return clearPrompts();
    }

    ensureReplyPrompt(data.messages, request.prompt, request.reminder);
    clearPrompts();
});

eventSource.on(eventTypes.GENERATION_STARTED, (_type, _options, dryRun) => {
    if (!dryRun) clearPrompts();
});
for (const event of [
    eventTypes.CHAT_CHANGED,
    eventTypes.GENERATION_STOPPED,
    eventTypes.GENERATION_ENDED,
    eventTypes.MAIN_API_CHANGED,
    eventTypes.CHATCOMPLETION_SOURCE_CHANGED,
    eventTypes.CHATCOMPLETION_MODEL_CHANGED,
]) {
    if (event) eventSource.on(event, clearPrompts);
}
