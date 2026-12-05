export type ResponseLanguage = "en" | "hi" | "hinglish" | "auto";
export type ConversationIntent =
  | "general_conversation"
  | "question"
  | "explanation"
  | "app_planning"
  | "new_app_creation"
  | "existing_project_edit"
  | "follow_up_modification"
  | "bug_fixing"
  | "clarification"
  | "undo_revert"
  | "feature_discussion";

export interface IntentAnalysis {
  intent: ConversationIntent;
  responseLanguage: ResponseLanguage;
  shouldBuild: boolean;
  isQuestion: boolean;
  needsClarification: boolean;
  confidence: number;
  reasons: string[];
}
function isNegativeConversation(prompt?: string): boolean {
  if (!prompt?.trim()) return false;

  const text = prompt.trim().toLowerCase();

  const hasNegation =
    /\b(nahi|nhi|nai|mat|no|not|never)\b|नहीं|मत/.test(text);

  const hasExplicitAction =
    /\b(build|create|generate|develop|implement|banao|bana do|bnao|kar do|kr do|add|change|update|modify|edit|fix|remove|delete|undo|revert)\b|बनाओ|बना दो|जोड़ दो|ठीक करो|बदल दो/.test(text);

  return hasNegation && !hasExplicitAction;
}

function explicitlyDeclinesProjectChange(prompt?: string): boolean {
  if (!prompt?.trim()) return false;
  const text = prompt.trim().toLowerCase();
  const declinedActionPatterns = [
    /\b(?:don't|dont|do not|never)\s+(?:(?:want|need)\s+(?:(?:you\s+)?to\s+)?)?(?:build|create|generate|develop|implement|add|change|update|modify|edit|fix|remove|delete|replace|undo|revert|rollback|restore|start|run|queue|launch)\b/gi,
    /\b(?:mat|abhi nahi|not yet)\b.{0,24}\b(?:build|create|generate|develop|implement|add|change|update|modify|edit|fix|remove|delete|replace|undo|revert|rollback|restore|start|run|queue|launch|banao|bana|bnao|banado)\b/gi,
    /\b(?:build|create|generate|develop|implement|add|change|update|modify|edit|fix|remove|delete|replace|undo|revert|rollback|restore|start|run|queue|launch)\b.{0,24}\b(?:mat|nahi|nhi)\s+(?:karo|karna|krna|do|dijiye|please)\b/gi,
  ];
  const hasDeclinedAction = declinedActionPatterns.some((pattern) => pattern.test(text));
  if (!hasDeclinedAction) return false;

  // A constraint such as "don't change the layout" can accompany a separate
  // positive edit request. Remove only the declined action phrases before
  // deciding whether the whole message is a refusal.
  const remaining = declinedActionPatterns.reduce(
    (value, pattern) => value.replace(pattern, " "),
    text,
  ).replace(/\b(?:a|the|this|that|my)\s+(?:new\s+)?(?:build|change)\b/gi, " ");
  const positiveAction =
    /\b(?:build|create|generate|develop|implement|add|change|update|modify|edit|fix|remove|delete|replace|improve|refine|polish|make\s+(?:it|this|the|my)|banao|bana do|bnao|kar do|kr do|krdo|acha\s+(?:karo|kro|krdo)|accha\s+(?:karo|kro|krdo)|achha\s+(?:karo|kro|krdo)|behtar\s+(?:karo|kro|krdo))\b/i;
  return !positiveAction.test(remaining);
}

export function shouldAllowResolvedBuild(
  localIntent: IntentAnalysis,
  aiResult: {
    intent: ConversationIntent;
    shouldBuild: boolean;
    isQuestion: boolean;
    needsClarification: boolean;
    confidence: number;
  },
    prompt?: string,
): boolean {
  const buildIntents: ConversationIntent[] = [
    "new_app_creation",
    "existing_project_edit",
    "follow_up_modification",
    "bug_fixing",
    "undo_revert",
  ];

  return (
    !isNegativeConversation(prompt) &&
    !explicitlyDeclinesProjectChange(prompt) &&
    aiResult.shouldBuild &&
    buildIntents.includes(aiResult.intent) &&
    !aiResult.isQuestion &&
     !aiResult.needsClarification &&
    aiResult.confidence >= 0.65
  );
}

const DEVANAGARI = /[\u0900-\u097F]/;
// Unambiguous Hinglish/Roman-Hindi markers (avoid words common in plain English like "is", "me", "to", "do")
const HINGLISH_MARKERS = /\b(mujhe|muje|mujhko|mera|meri|mere|kya|kyu|kyun|kaise|kese|kaisa|kaisi|krna|karna|karo|kardo|karke|krdo|kr|bana|banao|banado|banana|banega|bnao|bna|samjha|samjhao|samjho|samajh|smajh|samjh|batao|bata|btao|dikhao|dikha|wala|waala|wali|ismein|isme|usme|usko|isko|isey|ise|nahi|nhi|nai|tha|thi|abhi|ab|bhi|thoda|zyada|bahut|accha|acha|theek|thik|galat|pehle|dobara|phir|chahiye|hogya|hogaya|raha|rahi|rahe|mein|kaam|liye|dena|kehna|keh|chahta|chahti|hu|hun|baat)\b/i;

export function detectResponseLanguage(
  text: string,
  previousUserText?: string | string[],
): ResponseLanguage {
  const history = (
    Array.isArray(previousUserText)
      ? previousUserText
      : previousUserText
        ? [previousUserText]
        : []
  ).filter((item) => item.trim());

  const getClearLanguage = (value: string): ResponseLanguage | null => {
    const sample = value.trim();

    if (!sample) return null;
    if (DEVANAGARI.test(sample)) return "hi";
    if (!/^[\p{ASCII}]*$/u.test(sample)) return null;

    const strong =
      /\b(mujhe|muje|mujhko|kya|kyu|kyun|kaise|kese|banao|banado|banana|banega|bnao|samjhao|smajh|samjha|batao|btao|dikhao|nahi|nhi|nai|mera|meri|mere|chahiye|hogaya|raha|karna|karo|kardo|krdo|isko|usko|isme|abhi|kehna|hu|hun|ho|tum|tumhe|tumko|pasand|phir|pehle|phle|kho)\b/i.test(sample);

    const markers = (
      sample.match(new RegExp(HINGLISH_MARKERS.source, "gi")) ?? []
    ).length;

    if ((strong && markers >= 1) || markers >= 2) {
      return "hinglish";
    }

    if (
      /\b(app|website|login|page|feature|backend|frontend|design|button|project|reports?|monthly|report)\b/i.test(sample) &&
      /\b(bana|banao|bnao|samjha|smajh|batao|btao|kya|kaise|kese|dikhao|kar do|kr do|krdo|theek karo|thik karo|add kar|jod do|bhi|ab)\b/i.test(sample)
    ) {
      return "hinglish";
    }

    if (
      /\b(isko|usko|isme|isey|ise)\b/i.test(sample) &&
      /\b(theek karo|thik karo|sahi karo|badal do|hata do|jod do|add kar)\b/i.test(sample)
    ) {
      return "hinglish";
    }

    if (
      /\b(i am|i'm|you are|you're|what is|what are|how do|how can|please explain|tell me|thank you|thanks|good morning|good night)\b/i.test(sample)
    ) {
      return "en";
    }

    return null;
  };

  const current = text.trim();
  const currentLanguage = getClearLanguage(current);

  if (currentLanguage) return currentLanguage;

  // Keep the established conversation language when the current
  // message is ambiguous, even if it contains several words.
  for (let i = history.length - 1; i >= 0; i--) {
    const previousLanguage = getClearLanguage(history[i]);

    if (previousLanguage) return previousLanguage;
  }
return "auto";
}
export function responseLanguageInstruction(language: ResponseLanguage): string {
  if (language === "hi") return "Respond in Hindi using Devanagari script. Do not switch to English or Roman Hindi unless quoting user text/code.";
  if (language === "hinglish") return "Respond in Hinglish/Roman Hindi (Hindi written in English/Latin letters), matching the user's script. Do not convert the response to Devanagari Hindi.";
return "Detect the language and writing script of the user's latest message. Respond naturally in that same language and script. Support any language; do not default to English. Preserve technical terms and code where appropriate.";
}

export function normalizeHinglishRecallPrompt(

  prompt: string,
  _conversation: Array<{ role: "user" | "assistant"; content: string }> = [],
): string {
  const normalized = prompt.normalize("NFKC").toLocaleLowerCase();

  const refersToPriorChat =
    /\b(phle|phlay|pehle|pahle|pichli|pichle|purani|purane)\b/i.test(normalized) &&
    /\b(chat|baat|conversation|discussion)\b/i.test(normalized);

  const asksWhatWasSaid =
    refersToPriorChat &&
    /\b(mene|maine|humne|tumne)\b/i.test(normalized) &&
    /\bkha\b.*\b(tha|thi)\b/i.test(normalized);

  const explicitFoodContext =
    /\b(khana|khane|khaya|khayi|khaye|food|meal|eat|eating|ate|breakfast|lunch|dinner|roti|dal|sabzi)\b/i.test(
      normalized,
    );

  if (!asksWhatWasSaid || explicitFoodContext) return prompt;

  return prompt.replace(/\bkha\b/i, "kaha");
}

export function asksAboutArchivedConversation(prompt: string): boolean {
  const normalized = prompt
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  const recallTerms =
    /\b(remember|recall|memory|yaad|pich|purani|purane|pehl|pahl|phl|last|previous|earlier|old|archive|history|history)\w*\b/i;

    const conversationTerms =
    /\b(chat|conversation|discussion|baat|baatein|talk|discuss|discussed|bola|boli|kaha|ka[h]?a|kha|khaa|bataya|bta|bata[iy]|pucha|puchha|puch|poocha|asked|told|said|humne|maine|tumne)\w*\b/i;

  const directRecall =
    /\b(do you remember|can you recall|what did (?:i|we) (?:say|ask|decide|discuss)|what was (?:the|our) (?:previous|last)|last time we|i (?:told|asked) you|we (?:discussed|talked) earlier|yaad hai|yaad karo|humne pehle|maine pehle|pichli chat|purani chat|pichli baat)\b/i;

  const hindiRecall =
    /(?:पिछली बातचीत|पिछली चैट|पुरानी बातचीत|पुरानी चैट|याद है|याद करो|हमने पहले|मैंने पहले)/;

  return (
    directRecall.test(normalized) ||
    hindiRecall.test(normalized) ||
    (recallTerms.test(normalized) && conversationTerms.test(normalized))
  );
}

export function normalizeConversationSearchTerm(term: string): string {
  return term
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/(.)\1{2,}/g, "$1$1")
  .replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}
const QUESTION_CUES = /^(?:\s*(?:why|how|what|where|which|when|who|can|could|would|should|is|are|do|does|did|will|explain|tell me|show me|describe|help me understand)\b)|\b(kya|kyu|kyun|kaise|kese|kaisa|kaisi|kab|kahan|kaun|batao|bata|btao|samjhao|samjha|samajh|smajh|samjh|explain karo|bata do|kaam kaise|kaise kaam|kese kaam)\b|[?？]\s*$|क्या|क्यों|कैसे|कैसा|कैसी|कब|कहाँ|कौन|बताओ|समझाओ/i;
const EXPLICIT_BUILD = /\b(build|create|generate|develop|scaffold|implement|code|make me|make a|create a|build a|develop a|start building|app bana|website bana|project bana|app banao|bana do|banao|banado|bnao|bna do|bana ke do|create kar do|implement kar do|add kar do|add kr do|add krdo|feature bana|login bana|system bana|page bana)\b|बनाओ|बना दो|बनाइए|तैयार करो|इम्प्लीमेंट करो|जोड़ दो|लागू करो/i;
const EDIT_FOLLOWUP = /\b(add|change|update|modify|edit|fix|remove|delete|replace|adjust|improve|refine|polish|refactor|rename|move|integrate|include|also add|now add|make\s+(?:it|this|the|my)|abhi|theek karo|thik karo|sahi karo|kr do|krdo|kar do|kardo|not working|working nahi|nahi ho raha|nhi ho raha|(?:acha|accha|achha|behtar|sundar)\s+(?:karo|kro|krdo))\b|ठीक करो|बदल दो|जोड़ दो|हटा दो|सुधारो|डिज़ाइन/i;
const PLANNING_DISCUSS = /\b(kya-kya|kya kya|suggest|idea|plan|scope|options?|ho sakta hai|possible|should i|recommend|soch raha|discuss|charcha|batao kya)\b|बताओ क्या|क्या-क्या|सुझाव|योजना/i;
const UNDO_REVERT = /\b(undo|revert|rollback|roll back|go back|restore|previous version|pehle jaisa|wapis|wapas|hata do last|pichla)\b|वापस|पिछला|रिवर्ट/i;
const BUG_REPORT = /\b(bug|error|issue|broken|crash|not working|doesn'?t work|fails?|failing|glitch|problem|kuch nahi ho raha|click par|galat hai|theek karo|thik karo)\b|काम नहीं|गलत|दिक्कत|एरर/i;
const NEW_APP_EXPLICIT = /^(?:please\s+)?(?:start\s+(?:a\s+)?new\s+app|start\s+from\s+scratch|create\s+a\s+brand[-\s]?new\s+project|create\s+a\s+separate\s+website)\b|(?:naya app|nayi website|bilkul naya|scratch se)\b/i;
const APP_REQUEST_NOUN = /\b(?:app|application|web ?site|websit|site|system|portal|dashboard|platform|landing page|store|shop|portfolio)\b/i;
const IMPLICIT_APP_REQUEST =
  /\b(?:i need|i want|we need|we want|mujhe|muje|mere liye|humko|hume)\b.{0,100}\b(?:app|application|web ?site|websit|site|system|portal|dashboard|platform|landing page|store|shop|portfolio)\b.{0,60}\b(?:need|want|like|chahiye|chiye|banana|banani|bnani|banaani)\b|\b(?:i need|i want|we need|we want)\b.{0,40}\b(?:app|application|web ?site|websit|site|system|portal|dashboard|platform|landing page|store|shop|portfolio)\b|\b(?:ek|aik)\b.{0,40}\b(?:app|application|web ?site|websit|site|system|portal|dashboard|platform|landing page|store|shop|portfolio)\b.{0,60}\b(?:bana|bna|banani|bnani|banaani|chahiye|chiye)\b|\b(?:app|application|web ?site|websit|site|system|portal|dashboard|platform|landing page|store|shop|portfolio)\b.{0,60}\b(?:chahiye|chiye|banana|banani|bnani|banaani)\b/i;
const CONTEXTUAL_CORRECTION =
  /\b(?:no|nahi|nhi|nai)\b.{0,50}\b(?:i mean|i meant|mera matlab|mera mtlb|mera matlab tha|i meant to say)\b.{0,120}\b(?:login|signup|teacher|student|dashboard|page|button|feature|payment|search|filter|design|color|colour)\b/i;
const CONTEXTUAL_REQUIREMENT =
  /\b(?:login|signup|payment|search|filter|dashboard|report|notification|teacher|student|profile|checkout|booking|cart)\b.{0,30}\b(?:bhi|also)\b.{0,40}\b(?:hona chahiye|chahiye|chiye|should be|needs? to|must be|include|add)\b/i;
const CLARIFY_SHORT = /^(?:hmm+|ok|okay|theek hai|haan|han|yes|no|nahi|sure|acha|accha|ठीक है|हाँ|नहीं)[.! ]*$/i;

function isQuestionLike(text: string): boolean {
  return QUESTION_CUES.test(text);
}
export function analyzeIntent(
  prompt: string,
  options: {
    hasExistingProject: boolean;
    conversation?: Array<{ role: "user" | "assistant"; content: string }>;
  }
): IntentAnalysis {

  const text = prompt.trim();
  const recentConversation = (options.conversation ?? [])
  .slice(-12)
  .map((message) => `${message.role}: ${message.content}`)
  .join("\n");

const contextText = `${recentConversation}\nuser: ${prompt}`.toLowerCase();
  const lower = text.toLowerCase();
  const previousUserTexts = (options.conversation ?? [])
  .filter((message) => message.role === "user" && message.content.trim())
  .map((message) => message.content);

const responseLanguage = detectResponseLanguage(text, previousUserTexts);
  const reasons: string[] = [`lang:${responseLanguage}`];
  if (!text) return { intent: "general_conversation", responseLanguage, shouldBuild: false, isQuestion: false, needsClarification: false, confidence: 1, reasons: ["empty"] };

  if (CLARIFY_SHORT.test(text)) {
    return { intent: "clarification", responseLanguage, shouldBuild: false, isQuestion: false, needsClarification: false, confidence: 0.7, reasons: [...reasons, "short-ack"] };
  }


  const isHinglishProjectEditStatement =
    /^\s*(?:is|iss)\s+(?:project|app|website|site|dashboard|page)\s+(?:mein|me|par|per)\b/i.test(text) &&
    EDIT_FOLLOWUP.test(lower) &&
    !/[?？]/.test(text);
  const isQuestion =
    (isQuestionLike(text) && !isHinglishProjectEditStatement) ||
    (PLANNING_DISCUSS.test(lower) && !/\b(ab|abhi|now)\b.*\b(bana|banao|bnao|build|create|add)\b/i.test(lower));
  const wantsUndo = UNDO_REVERT.test(lower);

  const priorUserContext = (options.conversation ?? [])
    .filter((message) => message.role === "user")
    .slice(-4)
    .map((message) => message.content)
    .join("\n")
    .toLowerCase();

  const lastAssistantMessage = [...(options.conversation ?? [])]
    .reverse()
    .find((message) => message.role === "assistant")
    ?.content.toLowerCase() ?? "";

  const confirmsSuggestedBuild =
    /^(?:(?:haan|han|yes|yeah|ok|okay|achha|accha|theek hai|sure)|(?:हाँ|हां|जी|ठीक है|अच्छा))[, ]*(?:ab\s+)?(?:bana do|bna do|banao|kar do|kardo|start karo|shuru karo|go ahead|please do|बना दो|बना दीजिए|बना दीजिये|बनाइए|कर दो|कर दीजिए|शुरू करो|आगे बढ़ो)[.!?। ]*$/i.test(text);

  const assistantOfferedBuild =
    /\b(should i build|shall i build|would you like me to build|i can build|want me to build|start building|build it|bana du|bana doon|bana deta|create it)\b|(?:क्या मैं|मैं).{0,100}(?:बना दूँ|बना सकता हूँ|तैयार कर दूँ|बना देता हूँ)|(?:shall i|should i).{0,60}(?:create|build)/i.test(lastAssistantMessage);

  const priorHasAppContext =
    /\b(app|application|website|web ?site|project|calculator|todo|expense tracker|dashboard|portfolio|blog|store|shop|game|portal|system)\b|ऐप|वेबसाइट|परियोजना|कैलकुलेटर|खर्च|डैशबोर्ड|पोर्टफोलियो|गेम|दुकान/i.test(priorUserContext);

  const contextualBuildConfirmation =
    confirmsSuggestedBuild && assistantOfferedBuild && priorHasAppContext;

  const implicitAppRequest =
    IMPLICIT_APP_REQUEST.test(lower) &&
    APP_REQUEST_NOUN.test(lower) &&
    !/\b(?:idea|ideas|plan|planning|learn|know|how would|how to)\b/i.test(lower);
  const wantsBuild =
    !explicitlyDeclinesProjectChange(lower) &&
    (EXPLICIT_BUILD.test(lower) ||
      contextualBuildConfirmation ||
      (!isQuestion && implicitAppRequest));
  const contextualExistingChange =
    options.hasExistingProject &&
    (CONTEXTUAL_CORRECTION.test(lower) || CONTEXTUAL_REQUIREMENT.test(lower));
  const wantsEdit =
    !explicitlyDeclinesProjectChange(lower) &&
    (EDIT_FOLLOWUP.test(lower) || contextualExistingChange);

  const bug = BUG_REPORT.test(lower);
  const explicitNew = NEW_APP_EXPLICIT.test(lower);
  const conversationalStatement = /\b(main|mein|mai|ek baat|baat kehna|bat kehna|kehna chahta|kehna chahti|bolna chahta|bolna chahti|kuch kehna|kuch bolna|sunna|sun lo|share karna)\b/i.test(lower)
    && !isQuestionLike(text) && !EXPLICIT_BUILD.test(lower) && !/\b(add|change|update|modify|edit|fix|remove|delete|replace|adjust|improve|refine|polish|refactor|rename|move|integrate|theek karo|thik karo|sahi karo|jod do|जोड़ दो|ठीक करो|बदल दो|हटा दो|सुधारो)\b/i.test(lower) && !BUG_REPORT.test(lower) && !UNDO_REVERT.test(lower);

  // "explain how login will work" / "Mujhe iska backend samjhao" -> question/explanation even if contains feature words
  const explanationAsk = /\b(explain|samjha|samjhao|batao|kaise kaam|how .* work|how will|what is|meaning|matlab|understand)\b/i.test(lower) && !/\b(add kar|bana do|banado|implement|fix kar|change kar|update kar|लागू करो|जोड़ दो)\b/i.test(lower);

  let intent: ConversationIntent = "general_conversation";
  if (conversationalStatement) intent = "general_conversation";
  else if (wantsUndo && options.hasExistingProject) intent = "undo_revert";
  else if (explanationAsk && isQuestion) intent = "explanation";
  else if (isQuestion && options.hasExistingProject && (/\b(app|project|feature|button|code|isme|is me|is project|mere app)\b/i.test(lower) || /\b(क्या|कैसे|क्यों)\b/.test(text))) intent = "question";
  else if (isQuestion) intent = PLANNING_DISCUSS.test(lower) ? "feature_discussion" : "question";
  else if (explicitNew || (wantsBuild && !options.hasExistingProject)) intent = "new_app_creation";
  else if (wantsBuild && PLANNING_DISCUSS.test(lower) && !/\b(ab|abhi|now|bana do|banado|bnao)\b/i.test(lower)) intent = "app_planning";
  else if (options.hasExistingProject && bug && wantsEdit) intent = "bug_fixing";
  else if (options.hasExistingProject && (wantsEdit || wantsBuild)) intent = "follow_up_modification";
  else if (wantsBuild) intent = options.hasExistingProject ? "existing_project_edit" : "new_app_creation";
  else if (options.hasExistingProject && wantsEdit) intent = "follow_up_modification";
  else intent = PLANNING_DISCUSS.test(lower) ? "feature_discussion" : "general_conversation";

  reasons.push(`intent:${intent}`);

  // Build only on explicit implementation/change intent, never on pure questions/discussion/explanation/statements
  let shouldBuild = (intent === "new_app_creation" || intent === "existing_project_edit" || intent === "follow_up_modification" || intent === "bug_fixing" || intent === "undo_revert")
    && !explanationAsk && !conversationalStatement
    && (wantsBuild || wantsEdit || wantsUndo || intent === "follow_up_modification" || intent === "bug_fixing");

  // For "Mujhe ek calculator banana hai, kaise banega?" user is asking -> question/discussion, not build
  if (isQuestion && /kaise ban|kese ban|कैसे बनेगा|how to build|how would you build/.test(lower) && !/\b(ab bana|bana do|banado|bnao|build it now|start building)\b/i.test(lower)) {
    return { intent: intent === "feature_discussion" || PLANNING_DISCUSS.test(lower) ? "feature_discussion" : "question", responseLanguage, shouldBuild: false, isQuestion: true, needsClarification: false, confidence: 0.85, reasons: [...reasons, "how-to-question-no-build"] };
  }

  const vagueReference = /\b(isko|usko|isey|ise|ye|wo|wahi|that|this|it|same|yeh)\b/i.test(lower);
  const hasConcreteTarget = /\b(button|page|screen|color|theme|text|title|header|footer|login|form|report|monthly|chart|table|menu|navbar|sidebar|image|icon|font|background|layout|section|card|modal|api|database|auth|error|bug)\b/i.test(lower) || /[.#][a-zA-Z][\w-]*/.test(text);
  let needsClarification = options.hasExistingProject && (intent === "follow_up_modification" || intent === "bug_fixing") && vagueReference && !hasConcreteTarget && !/\b(add|create|build|banao|bana|bnao|lagao|laga)\b/i.test(lower);
  // Unclear fix/change requests like "Isko theek karo" without target -> ask clarification instead of blind build.
  if (options.hasExistingProject && (intent === "follow_up_modification" || intent === "bug_fixing") && vagueReference && !hasConcreteTarget && /\b(fix|theek|thik|sahi|repair|correct|change|badlo|badal)\b/i.test(lower) && text.split(/\s+/).length <= 6) {
    needsClarification = true;
    shouldBuild = false;
    intent = "clarification";
    reasons.push("unclear-reference-needs-clarification");
  }
  if (conversationalStatement) {
    intent = "general_conversation";
    shouldBuild = false;
  }

  return { intent, responseLanguage, shouldBuild, isQuestion: isQuestion || explanationAsk, needsClarification, confidence: 0.8, reasons };
}

export function languageName(language: ResponseLanguage) {
  return language === "hi" ? "Hindi (Devanagari)" : language === "hinglish" ? "Hinglish (Roman Hindi)" : "English";
}

const INTENT_UNDERSTANDING: Record<ConversationIntent, string> = {
  general_conversation: "You are starting a conversation about the project",
  question: "You are asking a question about the project",
  explanation: "You want an explanation of how something works",
  app_planning: "You want to plan a new app before building it",
  new_app_creation: "You want to build a new app from your description",
  existing_project_edit: "You want to change the existing project",
  follow_up_modification: "You want to apply a follow-up change to the existing project",
  bug_fixing: "You want a bug fixed in the existing project",
  clarification: "I need a clearer target before changing the project",
  undo_revert: "You want to revert the previous change",
  feature_discussion: "You want to discuss a feature before implementing it",
};

export function intentSummary(intent: ConversationIntent): string {
  return INTENT_UNDERSTANDING[intent] ?? INTENT_UNDERSTANDING.general_conversation;
}

export interface FollowUpContext {
  hasExistingProject: boolean;
  recentFiles?: string[];
  lastAssistantMessage?: string;
}

export interface FollowUpResolution {
  referencesPrevious: boolean;
  undo: boolean;
  mentionedFiles: string[];
  previousFileContext: string | null;
}

const FOLLOW_UP_REFERENCE = /\b(previous|last|earlier|same|that change|this change|above|pichla|pichle|pichli|pehle wala|pehle wale|us wale|wapis|wapas|isko|usko|isme|is mein|is me|isey|ise|ye|yeh|wo|wahi|this|that|it)\b/i;const UNDO_CUE = /\b(undo|revert|rollback|roll back|restore|previous version|pehle jaisa|wapas wapas)\b/i;

export function resolveFollowUp(prompt: string, context: FollowUpContext): FollowUpResolution {
  const text = prompt.toLowerCase();
  const mentionedFiles = (context.recentFiles ?? []).filter((path) => {
    const base = path.split("/").pop()?.toLowerCase() ?? "";
    const stem = base.replace(/\.[^.]+$/, "");
    const spaced = stem.replace(/[-_]/g, " ");
    return stem.length > 2 && (text.includes(base) || text.includes(stem) || text.includes(spaced));
  });
  const undo = UNDO_CUE.test(text);
  return {
    referencesPrevious: undo || mentionedFiles.length > 0 || FOLLOW_UP_REFERENCE.test(text),
    undo,
    mentionedFiles,
    previousFileContext: context.lastAssistantMessage?.trim().slice(0, 600) || null,
  };
}

const APP_NOUN = /\b(app|application|website|web ?site|page|screen|game|dashboard|store|shop|portfolio|blog|tracker|chat|tool|calculator|todo|expense|report|system|portal|platform|site|landing|form|login|signup)\b/i;
const VAGUE_REFERENCE = /(?:^|\b)(?:isko|usko|isey|ise|this|that|it)\b[\s!.,]*(?:bnao|banao|banado|bna|build|create|make|design|develop|generate|implement)\b|\b(?:build|create|make|design|bnao|banao|banado|bna|develop|generate|implement)\b[\s!.,]*(?:isko|usko|isey|ise|this|that|it|ye|wo)\b/i;

export function isVagueNewAppPrompt(prompt: string): boolean {
  const text = prompt.trim();
  if (!text) return false;
  const words = text.split(/\s+/).filter(Boolean);
  if (APP_NOUN.test(text)) return false;
  if (/(?:^|\b)(?:isko|usko|isey|ise|this|that|it)\b/i.test(text)) return true;
  if (VAGUE_REFERENCE.test(text) && words.length <= 6) return true;
  return words.length <= 2 && /\b(build|create|make|design|bnao|banao|banado|bna|develop|generate)\b/i.test(text);
}
