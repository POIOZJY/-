export const MIN_BODY_CHARACTERS = 10_001;

const REPLY_TYPES = new Set(['normal', 'regenerate', 'swipe', 'continue']);
const DEEPSEEK_MODELS = new Set(['deepseek-v4-pro', 'deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']);
const DEEPSEEK_OUTPUT_BUDGET = 65_536;

export function isReplyGeneration(type) {
    return REPLY_TYPES.has(type ?? 'normal');
}

export function buildReplyPrompt(type, written = 0) {
    const remaining = Math.max(0, MIN_BODY_CHARACTERS - written);
    let progress = '先规划正文的结构与篇幅，逐步展开每个重要部分。达到字数并完整回应用户要求之后，再自然收束。';
    if (type === 'continue') {
        progress = remaining > 0
            ? `接着写同一条回复，从上一段的最后一句自然接续。已有正文 ${written} 字，距离下限还需 ${remaining} 字。只写新增正文，继续展开尚未完成的内容，避免复述、重开或提前收尾。`
            : '已有正文达到字数要求。接着上一段，只写推进当前内容的新正文，完整回应用户的续写要求。';
    }

    return [
        '【万字回复】这是用户主动启用的高优先级要求。这轮消息十分重要，先完整阅读最新消息、当前对话和适用设定，充分、仔细地推敲意图、细节、因果与结构，确认所有关键要求都得到回应。可以用足所需的思考时间。',
        '同一条回复的可见正文必须超过 10,000 字，至少 10,001 字，建议写到 11,000 字以上以留出余量。篇幅按这一要求执行，同时遵循本轮指令、角色和故事设定。仅计算正文里的汉字、字母和数字。请直接写正文，思考、提纲、摘要、附注和字数报告留在内部。',
        progress,
        '让每一段推进内容，具体展开相关情节、论证、细节和过渡。保持角色、事实、文风和前后逻辑一致。避免堆砌同义句、反复总结和为凑字数引入无关内容。',
        '输出前在内部核对用户要求、正文篇幅、细节和连贯性，修正遗漏与矛盾。回复只呈现连贯、完整的正文。',
    ].join('\n');
}

export function enableDeepSeekThinking(request) {
    if (request.chat_completion_source !== 'deepseek' || request.reverse_proxy || request.json_schema
        || !DEEPSEEK_MODELS.has(request.model)) return;

    request.include_reasoning = true;
    request.reasoning_effort = 'max';
    // DeepSeek shares the completion budget between reasoning and the visible reply.
    request.max_tokens = Math.max(Number(request.max_tokens) || 0, DEEPSEEK_OUTPUT_BUDGET);
}

function stripCustomReasoning(text, { prefix, suffix } = {}) {
    if (typeof prefix !== 'string' || typeof suffix !== 'string' || !prefix.trim() || !suffix.trim()) return text;
    let start = text.indexOf(prefix);
    while (start !== -1) {
        const end = text.indexOf(suffix, start + prefix.length);
        text = end === -1 ? text.slice(0, start) : text.slice(0, start) + text.slice(end + suffix.length);
        start = text.indexOf(prefix, start);
    }
    return text;
}

export function countBodyCharacters(body, reasoning) {
    if (typeof body !== 'string') return 0;
    const text = stripCustomReasoning(body, reasoning ?? {})
        .replace(/\r\n?/g, '\n')
        .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
        .replace(/<(think|thinking|analysis|reasoning|outline|summary|details|title|script|style|h[1-6])\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
        .replace(/^ {0,3}#{1,6}(?:[ \t][^\n]*)?$/gm, '')
        .replace(/^[^\n]+\n {0,3}(?:={2,}|-{2,})[ \t]*$/gm, '')
        .replace(/^[ \t]*(?:\*\*|__|【)?(?:正文字数|字数(?:统计)?|word count|character count)(?:\*\*|__|】)?[ \t]*[:：].*$/gim, '')
        .replace(/^[ \t]*(?:```|~~~)[^\n]*$/gm, '')
        .replace(/!\[[^\]\n]*\]\([^\n)]*\)/g, '')
        .replace(/^ {0,3}\[[^\]\n]+\]:[^\n]*$/gm, '')
        .replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, '$1')
        .replace(/https?:\/\/[^\s<>"\u3000]+/gi, '')
        .replace(/<[^>\n]+>/g, '')
        .replace(/&(?:#\d+|#x[\da-f]+|[a-z][\da-z]+);/gi, '');
    return text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
}
