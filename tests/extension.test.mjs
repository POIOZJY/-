import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { buildReminder, buildReplyPrompt } from '../core.mjs';

const KEY = 'poiozjy_long_reply';

// Load the real entry point at its SillyTavern path with only the host API stubbed.
async function loadExtension(t) {
    const root = await mkdtemp(join(tmpdir(), 'deep-reply-'));
    t.after(async () => {
        delete globalThis.SillyTavern;
        delete globalThis.poiozjyLongReplyPrompt;
        await rm(root, { recursive: true, force: true });
    });
    const dir = join(root, 'scripts/extensions/third-party/deep-reply');
    await mkdir(dir, { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'script.js'), `
        export const extension_prompt_types = { IN_PROMPT: 0, IN_CHAT: 1 };
        export const extension_prompt_roles = { SYSTEM: 0 };
    `);
    for (const file of ['index.js', 'core.mjs']) {
        await copyFile(new URL('../' + file, import.meta.url), join(dir, file));
    }
    const slots = new Map();
    const ctx = {
        chat: [], chatId: 'A', characterId: 1, groupId: null,
        extensionSettings: {},
        eventSource: new EventEmitter(),
        eventTypes: new Proxy({}, { get: (_, name) => name }),
        setExtensionPrompt(key, ...args) { slots.set(key, args); },
    };
    globalThis.SillyTavern = { getContext: () => ({ ...ctx }) };
    await import(pathToFileURL(join(dir, 'index.js')));
    const start = type => globalThis.poiozjyLongReplyPrompt(ctx.chat, 8192, () => assert.fail(), type);
    const active = () => [...slots.values()].filter(([text]) => text);
    return { ctx, start, active, emit: ctx.eventSource.emit.bind(ctx.eventSource) };
}

test('仅在启用的可见回复中设置两处系统提示，不改聊天记录或模型参数', async t => {
    const { ctx, start, active, emit } = await loadExtension(t);
    start();
    assert.deepEqual(active(), []);
    ctx.extensionSettings[KEY] = { enabled: true };
    for (const type of [undefined, 'normal', 'swipe', 'regenerate', 'continue']) {
        start(type);
        assert.deepEqual(active(), [
            [buildReplyPrompt(type), 0, 0, false, 0],
            [buildReminder(type), 1, 1, false, 0],
        ]);
        const user = { role: 'user', content: '继续' };
        const params = { messages: [user], type, max_tokens: 700, temperature: 0.8 };
        emit('CHAT_COMPLETION_SETTINGS_READY', params);
        assert.deepEqual(params.messages, [
            { role: 'system', content: buildReplyPrompt(type) },
            { role: 'system', content: buildReminder(type) }, user,
        ]);
        assert.equal(params.max_tokens, 700);
        assert.equal(params.temperature, 0.8);
        assert.deepEqual(ctx.chat, []);
        assert.deepEqual(active(), []);
    }
});

test('中断、切换聊天或模型、关闭及后台请求都不会沿用上一轮的提示', async t => {
    const { ctx, start, active, emit } = await loadExtension(t);
    ctx.extensionSettings[KEY] = { enabled: true };
    for (const event of ['GENERATION_STOPPED', 'GENERATION_ENDED', 'CHAT_CHANGED',
        'MAIN_API_CHANGED', 'CHATCOMPLETION_SOURCE_CHANGED', 'CHATCOMPLETION_MODEL_CHANGED']) {
        start('normal');
        emit(event);
        assert.deepEqual(active(), []);
    }
    const messages = [{ role: 'user', content: '原文' }];
    start();
    emit('GENERATION_STARTED', 'normal', {}, true);
    emit('CHAT_COMPLETION_SETTINGS_READY', { messages, type: 'quiet' });
    assert.equal(active().length, 2);
    ctx.chatId = 'B';
    emit('CHAT_COMPLETION_SETTINGS_READY', { messages, type: 'normal' });
    assert.deepEqual(active(), []);
    start('normal');
    start('quiet');
    assert.deepEqual(active(), []);
    start('normal');
    ctx.extensionSettings[KEY].enabled = false;
    emit('CHAT_COMPLETION_SETTINGS_READY', { messages });
    assert.deepEqual(active(), []);
    assert.deepEqual(messages, [{ role: 'user', content: '原文' }]);
});
