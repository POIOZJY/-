import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReminder, buildReplyPrompt, ensureReplyPrompt } from '../core.mjs';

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

test('质量要求涵盖长对话纠偏、事实依据、人物视角和自适应排版', () => {
    const prompt = buildReplyPrompt();
    assert.match(prompt, /重要.*每轮必须执行/);
    assert.match(prompt, /无论对话多长/);
    assert.match(prompt, /用户的修正.*纠偏/);
    assert.match(prompt, /区分事实、推断与未知/);
    assert.match(prompt, /人物各自知晓的信息/);
    assert.match(prompt, /根据内容安排层次、分段和留白.*避免固定模板/);
    assert.match(prompt, /要求简短/);
});

test('复核提醒保持简短，续写有独立要求，后台任务跳过', () => {
    const reminder = buildReminder();
    assert.match(reminder, /重要.*复核.*纠正前文偏差/);
    for (const type of ['normal', 'regenerate', 'swipe']) {
        assert.equal(buildReminder(type), reminder);
    }
    assert.match(buildReminder('continue'), /只写新增部分/);
    assert.ok(buildReminder('continue').length < 100);
    for (const type of ['quiet', 'impersonate', 'first_message', 'unknown']) {
        assert.equal(buildReminder(type), '');
    }
});

test('长对话中只补缺少的部分，保持最新消息和多段内容原样', () => {
    const prompt = buildReplyPrompt();
    const reminder = buildReminder();
    const history = Array.from({ length: 800 }, (_, i) => ({
        role: i % 2 ? 'assistant' : 'user', content: String(i),
    }));
    const user = { role: 'user', content: [{ type: 'text', text: '接下来呢？' }] };
    const main = { role: 'system', content: prompt };
    const check = { role: 'system', content: reminder };
    for (const hasMain of [true, false]) {
        for (const hasCheck of [true, false]) {
            const messages = [...history, user];
            if (hasMain) messages.unshift(main);
            if (hasCheck) messages.splice(-1, 0, check);
            ensureReplyPrompt(messages, prompt, reminder);
            ensureReplyPrompt(messages, prompt, reminder);
            assert.deepEqual(messages, [main, ...history, check, user]);
            assert.equal(messages.at(-1), user);
        }
    }
});

test('识别合并、换行转换和分段后的提示，保留工具调用和续写前缀', () => {
    const prompt = buildReplyPrompt('continue');
    const reminder = buildReminder('continue');
    const merged = { role: 'system', content: [
        { type: 'text', text: '设定\n' + prompt.replaceAll('\n', '\r\n') },
        { type: 'text', text: reminder.slice(0, 10) },
        { type: 'text', text: reminder.slice(10) },
    ] };
    const calls = [
        { role: 'assistant', tool_calls: [{ id: 'a' }], content: null },
        { role: 'tool', tool_call_id: 'a', content: '结果' },
    ];
    const prefill = { role: 'assistant', content: '一阵风吹过，' };
    const messages = [merged, ...calls, prefill];
    ensureReplyPrompt(messages, prompt, reminder);
    assert.deepEqual(messages, [merged, ...calls, prefill]);
    for (const last of [[], [prefill]]) {
        const pending = [...calls, ...last];
        ensureReplyPrompt(pending, prompt, reminder);
        assert.deepEqual(pending.slice(-2), last.length ? [{ role: 'system', content: reminder }, prefill] : calls);
        assert.equal(pending[0].content, prompt);
    }
});
