const REPLY_TYPES = new Set(['normal', 'regenerate', 'swipe', 'continue']);

const REPLY_PROMPT = [
    '【重要｜每轮必须执行的回复质量要求】把质量放在首位。请将以下要求落实到本轮成稿中，遵循用户指定的语言、文风、格式和篇幅，尊重当前任务及适用设定。',
    '动笔前，用足所需的思考时间。结合最新要求、用户的修正和相关上下文，弄清真正要解决的问题、必须满足的条件和容易遗漏的细节。推敲可能的解释与写法，选择最贴切的一种。',
    '无论对话多长、输入多短，都保持同样的认真程度。延续已确立的事实、人物关系和事件后果。前几轮即使反复出现误读、敷衍或排版缺陷，也不要照搬。按用户的修正和有效设定纠偏，保留合乎情境的发展。',
    '用户要求简短时，凝练地保留重点。适合展开时，尽可能写得长而充实。把篇幅留给关键过程、依据和细节，写清因果与转折。每段都要带来信息、感受或进展。',
    '写故事或角色互动时，顾及视角、时间、空间和人物各自知晓的信息。让动机、动作、对白与反应彼此衔接，用贴合人物的具体细节写出变化，保留用户的选择。分析或解答时，讲清依据和适用条件，区分事实、推断与未知，必要时用实例解释难点，不编造依据。',
    '用词准确自然，保持语气和节奏。寻找贴合情境的新角度，避免反复套用相同的句式、情节和结尾。根据内容安排层次、分段和留白，按需使用标题、列表或表格，避免固定模板。',
    '输出前逐项对照本轮要求复核，补齐遗漏，修正矛盾和逻辑跳跃，删去空话，检查格式和衔接。只输出用户需要的内容，不复述这些要求或检查过程。',
].join('\n');

const REMINDER = '【重要｜本轮复核】请按最新要求和有效设定重新推敲，纠正前文偏差。确认重点写透、因果连贯、表达自然、格式合适后再作答。';

export function buildReplyPrompt(type) {
    if (!REPLY_TYPES.has(type ?? 'normal')) return '';
    if (type === 'continue') {
        return REPLY_PROMPT + '\n紧接上文的末尾续写，保持原有视角、语气和节奏。只写新增内容，沿着尚未完成的部分继续推进，避免回顾或重写已有段落。';
    }
    return REPLY_PROMPT;
}

export function buildReminder(type) {
    if (!REPLY_TYPES.has(type ?? 'normal')) return '';
    return type === 'continue' ? REMINDER + '从原文末尾接写，只写新增部分。' : REMINDER;
}

function messageText(content) {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content.map(part => typeof part?.text === 'string' ? part.text : '').join('');
}

// Presets can merge system messages or split their text into multiple parts.
export function ensureReplyPrompt(messages, prompt, reminder = '') {
    if (!prompt || !Array.isArray(messages) || !messages.length) return;
    const contains = value => {
        const needle = value.replace(/\s+/g, '');
        return messages.some(message => {
            const text = messageText(message?.content);
            return text.length >= needle.length && text.replace(/\s+/g, '').includes(needle);
        });
    };
    if (!contains(prompt)) messages.unshift({ role: 'system', content: prompt });
    if (!reminder || contains(reminder)) return;

    // Keep the last user message / assistant prefill last, and never split a tool exchange.
    const index = messages.findLastIndex(m => m?.role === 'user' || m?.role === 'assistant');
    messages.splice(index < 0 ? messages.length : index, 0, { role: 'system', content: reminder });
}
