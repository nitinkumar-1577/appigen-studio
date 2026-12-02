import {
  analyzeIntent,
  asksAboutArchivedConversation,
  detectResponseLanguage,
  intentSummary,
  normalizeConversationSearchTerm,
  normalizeHinglishRecallPrompt,
  responseLanguageInstruction,
  shouldAllowResolvedBuild,
} from "./conversationIntelligence";

describe("resolved build safety", () => {
  const buildResult = {
    intent: "new_app_creation" as const,
    shouldBuild: true,
    isQuestion: false,
    needsClarification: false,
    confidence: 0.9,
  };


  it("allows a confident AI-approved build", () => {
    const local = analyzeIntent("Create a todo app", {
      hasExistingProject: false,
    });
    expect(shouldAllowResolvedBuild(local, buildResult)).toBe(true);
  });

  it("blocks AI decisions with low confidence", () => {
    const local = analyzeIntent("Create a todo app", {
      hasExistingProject: false,
    });
    expect(
      shouldAllowResolvedBuild(local, { ...buildResult, confidence: 0.4 }),
    ).toBe(false);
  });

  it("blocks AI decisions that are questions", () => {
    const local = analyzeIntent("Create a todo app", {
      hasExistingProject: false,
    });
    expect(
      shouldAllowResolvedBuild(local, { ...buildResult, isQuestion: true }),
    ).toBe(false);
  });

  it("blocks AI decisions that need clarification", () => {
    const local = analyzeIntent("Create a todo app", {
      hasExistingProject: false,
    });
    expect(
      shouldAllowResolvedBuild(local, {
        ...buildResult,
        needsClarification: true,
      }),
    ).toBe(false);
  });

  it("blocks normal conversation intents from starting a build", () => {
    const local = analyzeIntent("Hello, how are you?", {
      hasExistingProject: false,
    });
    expect(
      shouldAllowResolvedBuild(local, {
        ...buildResult,
        intent: "general_conversation",
      }),
    ).toBe(false);
  });
  it("blocks negative personal conversation from starting a build", () => {
    const local = analyzeIntent("me kuch nhi chahta", {
      hasExistingProject: false,
    });

    expect(
      shouldAllowResolvedBuild(local, buildResult, "me kuch nhi chahta"),
    ).toBe(false);

    expect(
      shouldAllowResolvedBuild(local, buildResult, "nhi ho"),
    ).toBe(false);

    expect(
      shouldAllowResolvedBuild(local, buildResult, "tum mujhe nhi jante"),
    ).toBe(false);
  });

  it("allows an explicit fix request despite negative wording", () => {
    const local = analyzeIntent("login nahi chal raha, fix karo", {
      hasExistingProject: true,
    });

    expect(
      shouldAllowResolvedBuild(
        local,
        { ...buildResult, intent: "bug_fixing" },
        "login nahi chal raha, fix karo",
      ),
    ).toBe(true);
  });
   it("allows AI to resolve a clear build request despite the local question heuristic", () => {
    const local = analyzeIntent("Can you build me an expense tracker?", {
      hasExistingProject: false,
    });

    expect(local.isQuestion).toBe(true);
    expect(shouldAllowResolvedBuild(local, buildResult)).toBe(true);
  });
  it("blocks AI decisions that do not approve building", () => {
    const local = analyzeIntent("Create a todo app", {
      hasExistingProject: false,
    });
    expect(
      shouldAllowResolvedBuild(local, {
        ...buildResult,
        shouldBuild: false,
      }),
    ).toBe(false);
  });
  it("never overrides an explicit request not to change or build", () => {
    for (const prompt of [
      "No, I do not want to build anything",
      "Don't start a build yet",
      "Abhi website mat banao",
      "I don't want you to add a payment page",
    ]) {
      const local = analyzeIntent(prompt, { hasExistingProject: false });
      expect(
        shouldAllowResolvedBuild(local, buildResult, prompt),
        `Unexpected build approval for: ${prompt}`,
      ).toBe(false);
    }
  });
it("allows AI-resolved follow-ups despite local clarification", () => {
  const local = analyzeIntent("Isko theek karo", {
    hasExistingProject: true,
  });

  expect(local.needsClarification).toBe(true);
  expect(shouldAllowResolvedBuild(local, buildResult)).toBe(true);
});
describe("conversation intelligence", () => {
  it("detects Hindi Devanagari and answers without build", () => {
    expect(detectResponseLanguage("मुझे लॉगिन सिस्टम समझाओ")).toBe("hi");
    const a = analyzeIntent("मुझे लॉगिन सिस्टम समझाओ", { hasExistingProject: false });
    expect(a.shouldBuild).toBe(false);
    expect(a.isQuestion).toBe(true);
      });
  });

  it("detects Hinglish (Roman Hindi) and preserves script intent", () => {
    expect(detectResponseLanguage("Mujhe batao authentication kya hota hai?")).toBe("hinglish");
    const a = analyzeIntent("Mujhe ek calculator banana hai, kaise banega?", { hasExistingProject: false });
    expect(a.responseLanguage).toBe("hinglish");
    expect(a.shouldBuild).toBe(false);
  });

  it("detects English questions", () => {
    expect(detectResponseLanguage("What features are in my app?")).toBe("en");
    const a = analyzeIntent("What features are in my app?", { hasExistingProject: true });
    expect(a.shouldBuild).toBe(false);
  });
  it("keeps the previous user language for short acknowledgements", () => {
    const hinglishReply = analyzeIntent("haan", {
      hasExistingProject: false,
      conversation: [
        { role: "user", content: "Mujhe app ke features batao" },
      ],
    });

    const hindiReply = analyzeIntent("haan", {
      hasExistingProject: false,
      conversation: [
        { role: "user", content: "मुझे ऐप के फीचर्स बताओ" },
      ],
    });

    expect(hinglishReply.responseLanguage).toBe("hinglish");
    expect(hindiReply.responseLanguage).toBe("hi");
  });
    it("inherits conversation language for longer ambiguous typo messages", () => {
    expect(
      detectResponseLanguage("mene tuse ese pucha htha", [
        "Mujhe app ke features batao",
      ]),
    ).toBe("hinglish");
  });
it("inherits language for short ambiguous replies but respects clear language switches", () => {
  expect(
    detectResponseLanguage("ho", "Mujhe app ke features batao"),
  ).toBe("hinglish");

  expect(
    detectResponseLanguage("theek hai", "मुझे ऐप के फीचर्स बताओ"),
  ).toBe("hi");

  expect(
    detectResponseLanguage("What is this?", "Mujhe batao"),
  ).toBe("en");

  expect(
    detectResponseLanguage("मुझे समझाओ", "What is this?"),
  ).toBe("hi");
});
it("uses the latest clear language from recent conversation history", () => {
  expect(
    detectResponseLanguage("ho", [
      "Mujhe app ke features batao",
      "haan",
      "theek hai",
    ]),
  ).toBe("hinglish");

  expect(
    detectResponseLanguage("ok", [
      "Mujhe app samjhao",
      "मुझे हिंदी में बताओ",
      "ठीक है",
    ]),
  ).toBe("hi");

  expect(
    detectResponseLanguage("What is this?", [
      "Mujhe batao",
      "haan",
    ]),
  ).toBe("en");

  expect(
    detectResponseLanguage("मुझे समझाओ", [
      "What is this?",
      "okay",
    ]),
  ).toBe("hi");
});
  it("treats build instructions as build in all supported languages", () => {
    expect(analyzeIntent("Create a simple responsive To-Do app with add, complete, and delete task features.", { hasExistingProject: false }).shouldBuild).toBe(true);
expect(analyzeIntent("Create an app with user authentication features.", { hasExistingProject: false }).shouldBuild).toBe(true);
    expect(analyzeIntent("Build a todo app", { hasExistingProject: false }).shouldBuild).toBe(true);
    expect(analyzeIntent("Isme login add kr do.", { hasExistingProject: true }).shouldBuild).toBe(true);
    expect(analyzeIntent("इसमें लॉगिन सिस्टम जोड़ दो।", { hasExistingProject: true }).shouldBuild).toBe(true);
    expect(analyzeIntent("Please add a login system.", { hasExistingProject: true }).shouldBuild).toBe(true);
  });

  it("does not start build on normal conversational statements", () => {
    expect(analyzeIntent("Ab main ek baat kehna chahta hu", { hasExistingProject: false }).shouldBuild).toBe(false);
    expect(analyzeIntent("Ab main ek baat kehna chahta hu", { hasExistingProject: true }).shouldBuild).toBe(false);
  });
  it("keeps diverse general-purpose topics in conversation mode", () => {
    const prompts = [
      "tum mujhe jante ho",
      "me tumse gussa hu",
      "me tumse baat nhi krunga",
      "me kuch nhi chahta",
      "nhi ho",
      "photosynthesis kya hai?",
      "Mere liye leave application likho",
      "Python me loop samjhao",
      "Mujhe history ke baare me batao",
      "Is topic par kuch creative ideas do",
    ];

    for (const prompt of prompts) {
      expect(
        analyzeIntent(prompt, { hasExistingProject: false }).shouldBuild,
        `Unexpected build for: ${prompt}`,
      ).toBe(false);
    }
  });
  it("keeps discussion-to-build transition context (discussion first)", () => {
    const discuss = analyzeIntent("Mujhe ek expense tracker banana hai. Isme kya-kya ho sakta hai?", { hasExistingProject: false });
    expect(discuss.shouldBuild).toBe(false);
    const build = analyzeIntent("Achha, ab ye app bana do.", { hasExistingProject: false });
    expect(build.shouldBuild).toBe(true);
  });

  it("treats follow-up feature addition as edit/build in existing project", () => {
    const a = analyzeIntent("Ab monthly report add kar do.", { hasExistingProject: true });
    expect(a.shouldBuild).toBe(true);
    expect(["existing_project_edit", "follow_up_modification", "bug_fixing"]).toContain(a.intent);
  });

  it("asks clarification for unclear references instead of blind build", () => {
    const a = analyzeIntent("Isko theek karo", { hasExistingProject: true });
    expect(a.shouldBuild).toBe(false);
    expect(a.needsClarification).toBe(true);
  });

  it("understands real-world Hinglish spelling variations", () => {
    expect(analyzeIntent("Mujhe smajh nhi aa rha, login kese kaam karega?", { hasExistingProject: true }).shouldBuild).toBe(false);
    expect(detectResponseLanguage("mujhe btao ye kese chalega")).toBe("hinglish");
    expect(analyzeIntent("ab login page bnao", { hasExistingProject: false }).shouldBuild).toBe(true);
    expect(analyzeIntent("isme button color change krdo", { hasExistingProject: true }).shouldBuild).toBe(true);
  });

  it("preserves user language/script in response instructions", () => {
    expect(responseLanguageInstruction("hi")).toContain("Devanagari");
    expect(responseLanguageInstruction("hinglish")).toContain("Roman");
    expect(responseLanguageInstruction("en")).toContain("English");
  });
});
describe("context-aware build confirmations", () => {
  it("builds after the assistant offers to build a discussed app", () => {
    const result = analyzeIntent("haan kar do", {
      hasExistingProject: false,
      conversation: [
        { role: "user", content: "Mujhe expense tracker banana hai. Isme kya-kya ho sakta hai?" },
        { role: "assistant", content: "I can build the expense tracker for you. Would you like me to build it?" },
      ],
    });

    expect(result.shouldBuild).toBe(true);
    expect(result.intent).toBe("new_app_creation");
  });

  it("does not build on a bare acknowledgement", () => {
    const result = analyzeIntent("haan", {
      hasExistingProject: false,
      conversation: [
        { role: "user", content: "Mujhe expense tracker banana hai." },
        { role: "assistant", content: "I can build the expense tracker for you." },
      ],
    });

    expect(result.shouldBuild).toBe(false);
  });

  it("does not build without an assistant build offer", () => {
    const result = analyzeIntent("haan kar do", {
      hasExistingProject: false,
      conversation: [
        { role: "user", content: "Mujhe expense tracker banana hai." },
        { role: "assistant", content: "Expense trackers can include categories and reports." },
      ],
    });

    expect(result.shouldBuild).toBe(false);
  });

  it("does not build when there is no previous app context", () => {
    const result = analyzeIntent("haan kar do", {
      hasExistingProject: false,
      conversation: [
        { role: "user", content: "Mujhe ek baat batani hai." },
        { role: "assistant", content: "I can help explain that." },
      ],
    });

    expect(result.shouldBuild).toBe(false);
  });
});
describe("intentSummary", () => {
  it("describes what the user asked for in a short sentence", () => {
    expect(intentSummary("new_app_creation")).toContain("new app");
    expect(intentSummary("existing_project_edit")).toContain("existing project");
    expect(intentSummary("bug_fixing")).toContain("bug");
  });
});

describe("follow-up resolution", () => {
  it("detects previous-file and undo references", async () => {
    const { resolveFollowUp } = await import("./conversationIntelligence");
    const undo = resolveFollowUp("Pichla change undo karo", { hasExistingProject: true, recentFiles: ["src/App.tsx"] });
    expect(undo.undo).toBe(true);
    expect(undo.referencesPrevious).toBe(true);

    const fileRef = resolveFollowUp("Ab isme image add karo", { hasExistingProject: true, recentFiles: ["src/components/Hero.tsx"] });
expect(fileRef.referencesPrevious).toBe(true);
    expect(resolveFollowUp("Isko professional banao", { hasExistingProject: true }).referencesPrevious).toBe(true);
expect(resolveFollowUp("Usko improve karo", { hasExistingProject: true }).referencesPrevious).toBe(true);
expect(resolveFollowUp("Make this more modern", { hasExistingProject: true }).referencesPrevious).toBe(true);
    expect(fileRef.mentionedFiles).toEqual([]);

    const named = resolveFollowUp("Hero.tsx me image add karo", { hasExistingProject: true, recentFiles: ["src/components/Hero.tsx"] });
    expect(named.mentionedFiles).toEqual(["src/components/Hero.tsx"]);
    expect(named.referencesPrevious).toBe(true);
  });
});

describe("vague new-app prompts", () => {
  it("asks for clarification when there is no target or context", async () => {
    const { isVagueNewAppPrompt } = await import("./conversationIntelligence");
    expect(isVagueNewAppPrompt("bnao isko")).toBe(true);
    expect(isVagueNewAppPrompt("design karo")).toBe(true);
    expect(isVagueNewAppPrompt("build it")).toBe(true);
    expect(isVagueNewAppPrompt("")).toBe(false);
  });

  it("does not block prompts that name a product", async () => {
    const { isVagueNewAppPrompt } = await import("./conversationIntelligence");
    expect(isVagueNewAppPrompt("Mere liye ek expense tracker banao")).toBe(false);
    expect(isVagueNewAppPrompt("Build a todo app with categories")).toBe(false);
    expect(isVagueNewAppPrompt("Isko professional banao")).toBe(true);
  });
});

describe("archived conversation recall detection", () => {
  it("detects explicit requests to recall previous chats", () => {
    expect(asksAboutArchivedConversation("Do you remember our previous chat?")).toBe(true);
    expect(asksAboutArchivedConversation("What did we discuss last time?")).toBe(true);
    expect(asksAboutArchivedConversation("Pichli chat yaad hai?")).toBe(true);
    expect(asksAboutArchivedConversation("हमने पिछली बातचीत में क्या तय किया था?")).toBe(true);
  });

  it("detects typo-heavy Hinglish references to earlier conversations", () => {
    expect(
      asksAboutArchivedConversation("pichli wali chat me mene kya bola tha"),
    ).toBe(true);

    expect(
      asksAboutArchivedConversation("phle humne kya discuss kiya tha"),
    ).toBe(true);

    expect(
      asksAboutArchivedConversation("purani baat yaad hai kya"),
    ).toBe(true);
        expect(
      asksAboutArchivedConversation("phle wali chat me mene kya kha tha"),
    ).toBe(true);

    expect(
      asksAboutArchivedConversation("purani chat me kya btaaya tha"),
    ).toBe(true);

    expect(
      asksAboutArchivedConversation("pichli baat me humne kya puchha tha"),
    ).toBe(true);
  });

  it("does not load archived chats for normal conversation or project follow-ups", () => {
    expect(asksAboutArchivedConversation("HI")).toBe(false);
    expect(asksAboutArchivedConversation("How are you?")).toBe(false);
    expect(asksAboutArchivedConversation("Explain how authentication works")).toBe(false);
    expect(asksAboutArchivedConversation("Ab isme login add kar do")).toBe(false);
    expect(asksAboutArchivedConversation("What does this button do?")).toBe(false);
  });
});
describe("conversation search term normalization", () => {
  it("normalizes repeated letters in typo-heavy words", () => {
    expect(normalizeConversationSearchTerm("heyyyy")).toBe("heyy");
    expect(normalizeConversationSearchTerm("baaaat")).toBe("baat");
  });

  it("normalizes case and punctuation", () => {
    expect(normalizeConversationSearchTerm("HELLO!!!")).toBe("hello");
    expect(normalizeConversationSearchTerm("Mujhe,")).toBe("mujhe");
  });

  it("preserves Hindi Devanagari search terms", () => {
    expect(normalizeConversationSearchTerm("नमस्ते")).toBe("नमस्ते");
  });
});
describe("Hinglish recall prompt normalization", () => {
  it("corrects typo-heavy Hinglish recall wording", () => {
    expect(
      normalizeHinglishRecallPrompt("phle wali chat me mene kya kha tha"),
    ).toBe("phle wali chat me mene kya kaha tha");
  });

  it("preserves genuine food-related wording", () => {
    expect(
      normalizeHinglishRecallPrompt("phle wali chat me mene kya khaya tha"),
    ).toBe("phle wali chat me mene kya khaya tha");
  });

  it("does not rewrite unrelated wording", () => {
    expect(normalizeHinglishRecallPrompt("mene kya kha tha")).toBe(
      "mene kya kha tha",
    );
  });
});

describe("informal prompt understanding regressions", () => {
  it("keeps ordinary discussion about project features from starting a build", () => {
    for (const prompt of [
      "I have a question about the login page",
      "I was wondering about the button on this page",
      "I want to discuss the feature for login",
    ]) {
      expect(analyzeIntent(prompt, { hasExistingProject: true }).shouldBuild).toBe(false);
    }
  });

  it("still builds when the user explicitly asks to edit a feature", () => {
    for (const prompt of [
      "Add a login button",
      "Change the page layout",
      "Make this feature responsive",
    ]) {
      expect(analyzeIntent(prompt, { hasExistingProject: true }).shouldBuild).toBe(true);
    }
  });

  it("applies requested polish while preserving explicitly protected layout", () => {
    expect(analyzeIntent(
      "Make it more professional but don't change the existing layout",
      { hasExistingProject: true },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "baaki sab jesa h wesa hi rehne do bs dashboard ka design acha kro",
      { hasExistingProject: true },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "I don't want you to add a payment page",
      { hasExistingProject: true },
    ).shouldBuild).toBe(false);
  });

  it("handles the informal Hindi, context, correction, and clarification acceptance scenarios", () => {
    expect(analyzeIntent(
      "ek website bna do jisme login bhi ho",
      { hasExistingProject: false },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "mujhe ek modren profeshnal websit chiye jisme loging or regestration ho",
      { hasExistingProject: false },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "agar mujhe ek school management system banana ho to usme kya kya hona chahiye?",
      { hasExistingProject: false },
    ).shouldBuild).toBe(false);
    expect(analyzeIntent(
      "ab isi requirements ke according school management system bana do",
      {
        hasExistingProject: false,
        conversation: [
          { role: "user", content: "What should a school management system include?" },
          { role: "assistant", content: "It could include attendance and teacher accounts." },
        ],
      },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "isme student login bhi add kro",
      { hasExistingProject: true },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "nhi mera mtlb student login nhi teacher login tha",
      {
        hasExistingProject: true,
        conversation: [{ role: "user", content: "Add student login to the school app" }],
      },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "baaki sab jesa h wesa hi rehne do bs dashboard ka design acha kro",
      { hasExistingProject: true },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "Is project mein ek modern contact page add karo",
      { hasExistingProject: true },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "API kya hoti h simple example se smjhao",
      { hasExistingProject: false },
    ).shouldBuild).toBe(false);
    expect(analyzeIntent(
      "payment bhi hona chahiye",
      { hasExistingProject: true },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "payment bhi hona chahiye",
      { hasExistingProject: false },
    ).shouldBuild).toBe(false);
  });

  it("recognizes incomplete and typo-filled app requests as explicit creation intent", () => {
    expect(analyzeIntent(
      "ek website bnani h jisme login bhi ho",
      { hasExistingProject: false },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "mujhe ek modren profeshnal websit chiye jisme loging or regestration ho",
      { hasExistingProject: false },
    ).shouldBuild).toBe(true);
  });

  it("keeps app planning questions conversational", () => {
    expect(analyzeIntent(
      "agar mujhe ek school management system banana ho to usme kya kya hona chahiye?",
      { hasExistingProject: false },
    ).shouldBuild).toBe(false);
    expect(analyzeIntent(
      "How would you build a school management system?",
      { hasExistingProject: false },
    ).shouldBuild).toBe(false);
  });

  it("uses project context to resolve a terse feature request or correction", () => {
    expect(analyzeIntent(
      "payment bhi hona chahiye",
      { hasExistingProject: true },
    ).shouldBuild).toBe(true);
    expect(analyzeIntent(
      "nhi mera mtlb student login nhi teacher login tha",
      {
        hasExistingProject: true,
        conversation: [{ role: "user", content: "Add student login to the school app" }],
      },
    ).shouldBuild).toBe(true);
  });
});
