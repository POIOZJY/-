import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReplyPrompt, ensureReplyPrompt } from '../core.mjs';

test('可见回复以质量为先，鼓励充分思考和长篇展开，尊重用户的篇幅要求', () => {
    const prompt = buildReplyPrompt('normal');
    assert.match(prompt, /质量放在首位/);
    assert.match(prompt, /用足所需的思考时间/);
    assert.match(prompt, /用户指定的.*篇幅/);
    assert.match(prompt, /尽可能写得长而充实/);
    assert.match(prompt, /对照本轮要求复核/);
    assert.doesNotMatch(prompt, /\d|[千萬万]字/);
    for (const type of [undefined, 'regenerate', 'swipe']) {
        assert.equal(buildReplyPrompt(type), prompt);
    }
});

test('续写保留质量要求，接着上文只写新增内容', () => {
    const prompt = buildReplyPrompt('continue');
    assert.ok(prompt.startsWith(buildReplyPrompt('normal')));
    assert.match(prompt, /紧接上文.*只写新增内容/);
    assert.doesNotMatch(prompt, /\d|[千萬万]字/);
});

test('静默生成、代写和其他后台任务不添加提示词', () => {
    for (const type of ['quiet', 'impersonate', 'first_message', 'unknown']) {
        const prompt = buildReplyPrompt(type);
        assert.equal(prompt, '');
        const messages = [];
        ensureReplyPrompt(messages, prompt);
        assert.deepEqual(messages, []);
    }
});

test('预设遗漏提示词时只补一次，保留原始消息顺序与内容', () => {
    const prompt = buildReplyPrompt('normal');
    const original = [{ role: 'system', content: '已有设定' }, { role: 'user', content: '继续故事' }];
    const messages = structuredClone(original);
    ensureReplyPrompt(messages, prompt);
    ensureReplyPrompt(messages, prompt);
    assert.deepEqual(messages, [{ role: 'system', content: prompt }, ...original]);
});

test('识别已合并的系统消息和多段文本，跳过非消息数组', () => {
    const prompt = buildReplyPrompt('continue');
    for (const content of ['已有设定\n' + prompt, [{ type: 'text', text: prompt }]]) {
        const messages = [{ role: 'system', content }];
        ensureReplyPrompt(messages, prompt);
        assert.deepEqual(messages, [{ role: 'system', content }]);
    }
    assert.doesNotThrow(() => ensureReplyPrompt('文本补全', prompt));
});
