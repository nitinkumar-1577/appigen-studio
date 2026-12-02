import { describe, expect, it } from "vitest";
import { analyzeIntent } from "./conversationIntelligence";

type BenchmarkCase = {
  category: string;
  prompt: string;
  hasExistingProject: boolean;
  shouldBuild: boolean;
  conversation?: Array<{ role: "user" | "assistant"; content: string }>;
};

const explicitBuildRequests: BenchmarkCase[] = [
  ["Build a responsive todo app with categories", false],
  ["Create a school management website with attendance", false],
  ["Generate an online bookstore with search and checkout", false],
  ["Make me a personal portfolio website", false],
  ["Develop an expense tracker with monthly reports", false],
  ["Build a sales dashboard with charts", false],
  ["Create a login page for the school portal", false],
  ["Make a restaurant ordering app", false],
  ["Start building an event booking website", false],
  ["Build a workout tracker with weekly goals", false],
  ["Ek expense tracker bnao", false],
  ["Mere liye ek portfolio website banao", false],
  ["ab login page bnao", false],
  ["एक स्कूल वेबसाइट बनाओ", false],
  ["मुझे एक दुकान की वेबसाइट बना दो", false],
  ["Implement a responsive weather application", false],
  ["Create a brand new library app from scratch", false],
  ["Make a new booking website", false],
  ["Build a language-learning app for beginners", false],
  ["Please create a clinic appointment system", false],
].map(([prompt, hasExistingProject]) => ({
  category: "explicit build",
  prompt: String(prompt),
  hasExistingProject: Boolean(hasExistingProject),
  shouldBuild: true,
}));

const informalBuildRequests: BenchmarkCase[] = [
  ["I need a website", false],
  ["I want a mobile app", false],
  ["We need a portal for school admissions", false],
  ["We want an app for booking classes", false],
  ["Mujhe ek app chahiye", false],
  ["Mujhe website chahiye", false],
  ["Mujhe ek modern website chahiye jisme payment ho", false],
  ["Mere liye ek booking app chahiye", false],
  ["Humko school system chahiye", false],
  ["Hume appointment portal chahiye", false],
  ["Ek website bnani h jisme login bhi ho", false],
  ["Mujhe ek school management system banana hai", false],
  ["Ek dashboard banana hai", false],
  ["Website bnani hai", false],
  ["I need an application with user login", false],
  ["I want a website for my bakery", false],
  ["We need an application for clinic bookings", false],
  ["School portal chahiye", false],
  ["App chahiye jisme students apni details dekh saken", false],
  ["Mujhe ek portfolio website banani hai", false],
].map(([prompt, hasExistingProject]) => ({
  category: "informal or incomplete build request",
  prompt: String(prompt),
  hasExistingProject: Boolean(hasExistingProject),
  shouldBuild: true,
}));

const existingProjectEdits: BenchmarkCase[] = [
  ["Add a contact page to this project", true],
  ["Make this navbar sticky", true],
  ["Change the dashboard colors", true],
  ["Fix the login button; it doesn't respond", true],
  ["Remove the old pricing section", true],
  ["Update the existing website footer", true],
  ["Please add teacher login to this project", true],
  ["Ab monthly report add kar do", true],
  ["Isme login add kr do", true],
  ["Navbar ko sticky kar do", true],
  ["Add payment checkout to the store", true],
  ["Change the app's primary color to blue", true],
  ["Improve the product cards but keep the layout", true],
  ["Make this page work on mobile", true],
  ["Fix the broken search filter", true],
  ["Delete the old FAQ section", true],
  ["Replace the placeholder logo", true],
  ["Add a teacher dashboard", true],
  ["nhi mera mtlb student login nhi teacher login tha", true],
  ["payment bhi hona chahiye", true],
].map(([prompt, hasExistingProject]) => ({
  category: "existing project change",
  prompt: String(prompt),
  hasExistingProject: Boolean(hasExistingProject),
  shouldBuild: true,
}));

const discussionQuestions: BenchmarkCase[] = [
  ["How would you build a school system?", false],
  ["What should a school system include?", false],
  ["Can you make a website for me?", false],
  ["Could you add payment?", false],
  ["Why does the login page need authentication?", true],
  ["What is a database?", false],
  ["Explain how login works in this app", true],
  ["Should we add student attendance?", true],
  ["How do I add payments safely?", true],
  ["Is this dashboard using charts?", true],
  ["How would I make the page responsive?", true],
  ["Kya school management system me attendance hona chahiye?", false],
  ["Agar website bnani ho to kya kya chahiye?", false],
  ["Mujhe batao authentication kya hota hai?", false],
  ["Payment gateway kaise kaam karta hai?", false],
  ["Login add karu kya?", true],
  ["क्या स्कूल ऐप में टीचर लॉगिन होना चाहिए?", false],
  ["बताओ वेबसाइट कैसे काम करती है", false],
  ["Should the app have a contact form?", true],
  ["What are the steps to create a booking app?", false],
].map(([prompt, hasExistingProject]) => ({
  category: "discussion or question",
  prompt: String(prompt),
  hasExistingProject: Boolean(hasExistingProject),
  shouldBuild: false,
}));

const nonBuildConversation: BenchmarkCase[] = [
  ["Hello, how are you?", false],
  ["Thanks, that looks good.", false],
  ["I'm frustrated with the result.", false],
  ["Ab main ek baat kehna chahta hu", true],
  ["Nahi bas samjhao", false],
  ["I am only discussing possibilities.", false],
  ["No, I do not want to build anything", false],
  ["Please explain this in simple words", true],
  ["Tum mujhe jante ho?", false],
  ["me tumse gussa hu", false],
  ["me kuch nhi chahta", false],
  ["ok", false],
  ["no", false],
  ["Good morning", false],
  ["Write a leave application for school", false],
  ["Python me loop samjhao", false],
  ["Photosynthesis kya hai?", false],
  ["Just thinking aloud about a website", false],
  ["Don't build the school app yet", false],
  ["I don't want you to add a payment page", true],
].map(([prompt, hasExistingProject]) => ({
  category: "non-build conversation",
  prompt: String(prompt),
  hasExistingProject: Boolean(hasExistingProject),
  shouldBuild: false,
}));

const benchmarkCases = [
  ...explicitBuildRequests,
  ...informalBuildRequests,
  ...existingProjectEdits,
  ...discussionQuestions,
  ...nonBuildConversation,
];

describe("100-case conversation intent benchmark (local fallback)", () => {
  it("contains the required benchmark size", () => {
    expect(benchmarkCases).toHaveLength(100);
  });

  it.each(benchmarkCases)("$category: $prompt", (testCase) => {
    const result = analyzeIntent(testCase.prompt, {
      hasExistingProject: testCase.hasExistingProject,
      conversation: testCase.conversation,
    });
    expect(result.shouldBuild, `Unexpected intent: ${result.intent}`).toBe(
      testCase.shouldBuild,
    );
  });
});
