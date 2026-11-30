import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIN_BODY_CHARACTERS, buildReplyPrompt, countBodyCharacters, enableDeepSeekThinking, isReplyGeneration } from '../core.mjs';

test('要求重视本轮、充分思考并复核，目标严格超过一万字', () => {
    assert.equal(MIN_BODY_CHARACTERS, 10_001);
    const prompt = buildReplyPrompt('normal');
    assert.match(prompt, /高优先级要求/);
    assert.match(prompt, /充分、仔细地推敲/);
    assert.match(prompt, /至少 10,001 字/);
    assert.match(prompt, /输出前在内部核对/);
});

test('续写以同一条回复累计，恰好一万字仍需续写', () => {
    assert.match(buildReplyPrompt('continue', 10_000), /已有正文 10000 字，距离下限还需 1 字/);
    assert.match(buildReplyPrompt('continue', 10_001), /已有正文达到字数要求/);
    assert.equal(countBodyCharacters('字'.repeat(10_000) + '<think>这里还有一万字</think>'), 10_000);
});

test('正文计数忽略内嵌思考、标题、字数说明和格式', () => {
    const message = [
        '# 大标题',
        '<title>网页标题</title><think>反复思考</think><analysis>其他计划</analysis>',
        '<details><summary>思考</summary>想一想</details>',
        '你好，世界 2026。',
        '![描述](https://example.test/image) [链接](https://example.test/url)',
        '<!-- 批注 -->',
        '**正文字数**：10000',
    ].join('\n');
    assert.equal(countBodyCharacters(message), 10);
    assert.equal(countBodyCharacters('已有正文<think>这里是还没结束的思考'), 4);
    assert.equal(countBodyCharacters('[[推敲]]密集思考[[结束]]正文甲', { prefix: '[[推敲]]', suffix: '[[结束]]' }), 3);
    assert.equal(countBodyCharacters('正文<tHiNk>思考</ThInK>二𠮷２！'), 5);
});

test('官方 DeepSeek 设为最高思考并保留足够的输出额度', () => {
    const request = { chat_completion_source: 'deepseek', model: 'deepseek-v4-pro', max_tokens: 4_096, include_reasoning: false };
    enableDeepSeekThinking(request);
    assert.equal(request.include_reasoning, true);
    assert.equal(request.reasoning_effort, 'max');
    assert.ok(request.max_tokens >= 65_536);
    request.max_tokens = 100_000;
    enableDeepSeekThinking(request);
    assert.equal(request.max_tokens, 100_000);
});

test('其他连接与代写、静默请求走原有生成参数', () => {
    for (const data of [
        { chat_completion_source: 'openai', model: 'gpt-4o-mini' },
        { chat_completion_source: 'deepseek', model: 'deepseek-v4-pro', reverse_proxy: 'https://example.test' },
        { chat_completion_source: 'deepseek', model: 'deepseek-v4-pro', json_schema: {} },
    ]) {
        const original = structuredClone(data);
        enableDeepSeekThinking(data);
        assert.deepEqual(data, original);
    }
    for (const type of ['quiet', 'impersonate', 'first_message']) assert.equal(isReplyGeneration(type), false);
    for (const type of [undefined, 'normal', 'regenerate', 'swipe', 'continue']) assert.equal(isReplyGeneration(type), true);
});
