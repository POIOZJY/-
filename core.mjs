const REPLY_TYPES = new Set(['normal', 'regenerate', 'swipe', 'continue']);

const REPLY_PROMPT = [
    '请格外重视接下来这次回复，把质量放在首位。仔细读完用户最新的要求、相关上下文和适用设定，弄清用户最在意什么。用足所需的思考时间，充分推敲后再动笔。',
    '遵循用户指定的语言、格式、文风和篇幅。在这些要求内，尽可能写得长而充实，把最值得展开的部分写深写透。每一段都应带来新的信息、感受或进展，避免用几句概述带过关键过程。',
    '写故事或角色互动时，让人物的动机、动作、对白和反应自然衔接，写出关键转折是怎样发生的，尊重角色设定和用户的选择。解释或分析时，讲清依据、因果和适用条件，必要时用具体例子说明难点。',
    '完成前对照本轮要求复核，补足遗漏，修正矛盾，删去重复和空话。内容充分展开后自然收束，只输出用户需要的内容。',
].join('\n');

export function buildReplyPrompt(type) {
    if (!REPLY_TYPES.has(type ?? 'normal')) return '';
    if (type === 'continue') {
        return REPLY_PROMPT + '\n紧接上文的末尾续写，保持原有视角、语气和节奏。只写新增内容，沿着尚未完成的部分继续推进，避免回顾或重写已有段落。';
    }
    return REPLY_PROMPT;
}

function containsPrompt(content, prompt) {
    if (typeof content === 'string') return content.includes(prompt);
    return Array.isArray(content) && content.some(part => typeof part?.text === 'string' && part.text.includes(prompt));
}

// Some presets omit the main prompt slot used by extension prompts.
export function ensureReplyPrompt(messages, prompt) {
    if (!prompt || !Array.isArray(messages)) return;
    if (messages.some(message => containsPrompt(message?.content, prompt))) return;
    messages.unshift({ role: 'system', content: prompt });
}
