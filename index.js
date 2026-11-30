import { extension_prompt_types, isChatSaving, isGenerating } from '../../../../script.js';
import { MIN_BODY_CHARACTERS, buildReplyPrompt, countBodyCharacters, enableDeepSeekThinking, isReplyGeneration } from './core.mjs';

const KEY = 'poiozjy_long_reply';
const BUTTON_ID = 'poiozjy-reply-control-toggle';

const getContext = () => SillyTavern.getContext();
const enabled = (ctx = getContext()) => ctx.extensionSettings[KEY]?.enabled === true;
const isAssistant = message => message && !message.is_user && !message.is_system;
const countBody = (ctx, message) => countBodyCharacters(message?.mes, ctx.powerUserSettings?.reasoning);

let button;
let request;
let pendingReply;
let continuingReply;

function setButtonState(status) {
    if (!button) return;
    const on = enabled();
    button.setAttribute('aria-pressed', String(on));
    button.title = status ?? (on
        ? '万字回复已开启。正文不足时会自动续写，并调用当前 API。'
        : '万字回复已关闭，点击开启。');
}

function sameChat(ctx, scope) {
    return ctx.chatMetadata === scope.chatMetadata && ctx.chatId === scope.chatId && ctx.groupId === scope.groupId;
}

function isCurrentReply(ctx, reply) {
    return pendingReply === reply && enabled(ctx) && sameChat(ctx, reply.scope)
        && ctx.chat.at(-1) === reply.message && (reply.message.swipe_id ?? 0) === reply.swipe;
}

function cancelPending() {
    request = undefined;
    pendingReply = undefined;
    setButtonState();
}

function setPrompt(ctx, text = '') {
    ctx.setExtensionPrompt(KEY, text, extension_prompt_types.IN_PROMPT, 0);
}

function mountButton() {
    const wand = document.querySelector('#leftSendForm #extensionsMenuButton');
    if (!wand || button) return;

    button = document.createElement('button');
    button.id = BUTTON_ID;
    button.type = 'button';
    button.className = 'fa-solid fa-file-lines';
    button.setAttribute('aria-label', '万字回复');
    button.addEventListener('click', () => {
        const ctx = getContext();
        ctx.extensionSettings[KEY] = { enabled: !enabled(ctx) };
        ctx.saveSettingsDebounced();
        cancelPending();
        if (!enabled(ctx)) setPrompt(ctx);
    });
    wand.after(button);
    setButtonState();
}

globalThis.poiozjyLongReplyPrompt = (_chat, _contextSize, abort, type) => {
    const ctx = getContext();
    const continuation = type === 'continue';
    if (continuation && continuingReply && (!isCurrentReply(ctx, continuingReply)
        || continuingReply.message.mes !== continuingReply.text)) {
        setPrompt(ctx);
        abort(true);
        return;
    }

    if (!enabled(ctx) || !isReplyGeneration(type)) {
        setPrompt(ctx);
        return;
    }

    const last = ctx.chat.at(-1);
    const written = continuation && isAssistant(last) ? countBody(ctx, last) : 0;
    const prompt = buildReplyPrompt(type, written);
    request = { scope: ctx, type: type ?? 'normal', written, prompt };
    setPrompt(ctx, prompt);
};

function reportIncomplete(count) {
    const status = count < MIN_BODY_CHARACTERS
        ? `正文 ${count.toLocaleString('zh-CN')} 字，未达到 10,001 字。`
        : `正文 ${count.toLocaleString('zh-CN')} 字，续写提前结束。`;
    setButtonState(status);
    toastr.warning(status, '万字回复');
}

async function finishReply(reply, count) {
    while (count < MIN_BODY_CHARACTERS) {
        // Streaming can render before the host saves, while a group can still be generating.
        while (isCurrentReply(getContext(), reply) && (isGenerating() || isChatSaving || getContext().streamingProcessor)) {
            await new Promise(resolve => setTimeout(resolve, 40));
        }

        const ctx = getContext();
        if (!isCurrentReply(ctx, reply) || reply.message.mes !== reply.text) return;

        if (document.querySelector('#send_textarea')?.value || document.querySelector('#curEditTextarea')) {
            reportIncomplete(count);
            return;
        }

        setButtonState(`正在续写，当前正文 ${count.toLocaleString('zh-CN')} 字。`);
        continuingReply = reply;
        let result;
        try {
            // Use the host's native continuation to extend the same message and swipe.
            result = await ctx.generate('continue', { automatic_trigger: true });
        } catch (error) {
            console.warn('[万字回复] 续写失败', error);
        } finally {
            if (continuingReply === reply) continuingReply = undefined;
        }

        const current = getContext();
        if (!isCurrentReply(current, reply)) return;

        const nextCount = countBody(current, reply.message);
        const chunk = result?.messageChunk?.trim();
        if (nextCount <= count || !chunk || reply.text.trimEnd().endsWith(chunk)) {
            reportIncomplete(nextCount);
            return;
        }

        reply.text = reply.message.mes;
        count = nextCount;
    }

    if (isCurrentReply(getContext(), reply) && reply.message.mes === reply.text) {
        setButtonState(`正文 ${count.toLocaleString('zh-CN')} 字，已达标。`);
    }
}

function onReplyRendered(index, type) {
    const ctx = getContext();
    const message = ctx.chat[index];
    const renderedType = type === 'appendFinal' ? 'continue' : type ?? 'normal';
    if (!request || !enabled(ctx) || !sameChat(ctx, request.scope)
        || !isAssistant(message) || message !== ctx.chat.at(-1)) return;
    if (renderedType !== request.type && !(renderedType === 'normal' && request.type === 'regenerate')) return;

    const { written } = request;
    request = undefined;
    if ((continuingReply && renderedType === 'continue')
        || ctx.streamingProcessor?.isStopped || ctx.streamingProcessor?.abortController?.signal.aborted) return;

    const count = countBody(ctx, message);
    if (written > 0 && count <= written && count < MIN_BODY_CHARACTERS) {
        reportIncomplete(count);
        return;
    }

    const reply = { scope: ctx, message, text: message.mes, swipe: message.swipe_id ?? 0 };
    pendingReply = reply;
    // Return immediately so SillyTavern can finish rendering and saving the turn.
    setTimeout(() => {
        if (!isCurrentReply(getContext(), reply)) return;
        void finishReply(reply, count).finally(() => {
            if (pendingReply === reply) pendingReply = undefined;
        });
    }, 0);
}

const { eventSource, eventTypes } = getContext();
eventSource.on(eventTypes.APP_READY, mountButton);
eventSource.on(eventTypes.GENERATION_STARTED, (type, _options, dryRun) => {
    if (dryRun || !isReplyGeneration(type)) return;
    request = undefined;
    if (type !== 'continue' || !continuingReply) cancelPending();
});
eventSource.on(eventTypes.CHAT_COMPLETION_SETTINGS_READY, data => {
    const ctx = getContext();
    if (!request || !enabled(ctx) || !sameChat(ctx, request.scope) || (data.type ?? 'normal') !== request.type) return;

    if (Array.isArray(data.messages) && !data.messages.some(message => typeof message?.content === 'string'
        && message.content.includes(request.prompt))) {
        // Some presets remove the main prompt slot that normally carries the injection.
        data.messages.unshift({ role: 'system', content: request.prompt });
    }
    enableDeepSeekThinking(data);
});
eventSource.on(eventTypes.CHARACTER_MESSAGE_RENDERED, onReplyRendered);
for (const event of [
    eventTypes.CHAT_CHANGED,
    eventTypes.GENERATION_STOPPED,
    eventTypes.MAIN_API_CHANGED,
    eventTypes.CHATCOMPLETION_SOURCE_CHANGED,
    eventTypes.CHATCOMPLETION_MODEL_CHANGED,
]) {
    if (event) eventSource.on(event, cancelPending);
}
