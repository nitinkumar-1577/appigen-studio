import { describe, expect, it } from "vitest";
import { createImplementationPlan, formatImplementationPlan } from "./implementationPlan";

describe("universal implementation planning", () => {
  it("builds a rich, traceable specification for a complex multi-feature request", () => {
    const prompt = "Create a booking dashboard for a clinic. Receptionists must sign in, manage patient appointments, filter by doctor and date, record visit notes, and see today's totals.";
    const { implementationPlan } = createImplementationPlan({ prompt });
    const spec = implementationPlan.specification;

    expect(implementationPlan.requirements.length).toBeGreaterThanOrEqual(4);
    expect(implementationPlan.requirementTrace.map((item) => item.id)).toEqual(
      implementationPlan.requirements.map((_, index) => `REQ-${index + 1}`),
    );
    expect(spec.explicitRequirements).toEqual(implementationPlan.requirements);
    expect(spec.functionalFeatures.length).toBeGreaterThanOrEqual(4);
    expect(spec.workflows.length).toBeGreaterThanOrEqual(4);
    expect(implementationPlan.architecture.strategy).toBe("modular-multi-screen");
    expect(implementationPlan.fileBlueprint.some((file) => file.path === "src/App.tsx")).toBe(true);
    expect(implementationPlan.fileBlueprint.some((file) => file.path === "src/styles.css")).toBe(true);
    expect(implementationPlan.fileBlueprint.every((file) => (file.requirementIds?.length ?? 0) > 0)).toBe(true);
    expect(implementationPlan.qualityCriteria.length).toBeGreaterThan(0);
  });

  it("keeps simple requests simple and avoids ceremonial modules", () => {
    const { implementationPlan, architecture } = createImplementationPlan({
      prompt: "Create a single-page countdown timer with start, pause, and reset.",
    });
    expect(implementationPlan.specification.complexity).toBe("simple");
    expect(architecture.strategy).toBe("single-screen");
    expect(implementationPlan.fileBlueprint.map((file) => file.path)).toEqual(["src/App.tsx", "src/styles.css"]);
    expect(implementationPlan.fileBlueprint.some((file) => file.path.startsWith("src/hooks/"))).toBe(false);
    expect(implementationPlan.fileBlueprint.some((file) => file.path.startsWith("src/lib/"))).toBe(false);
    expect(implementationPlan.fileBlueprint.every((file) => (file.requirementIds?.length ?? 0) > 0)).toBe(true);
  });

  it("preserves multi-clause requirement details without blind splitting", () => {
    const prompt = "Receptionists must sign in, manage patient appointments, filter by doctor and date, and record visit notes with diagnosis and prescription.";
    const { implementationPlan } = createImplementationPlan({ prompt });
    expect(implementationPlan.requirements.length).toBeGreaterThanOrEqual(3);
    expect(implementationPlan.requirements.some((item) => /\bsign in\b/i.test(item))).toBe(true);
    expect(implementationPlan.requirements.some((item) => /\bmanage patient appointments\b/i.test(item))).toBe(true);
    expect(implementationPlan.requirements.some((item) => /\bfilter by doctor and date\b/i.test(item))).toBe(true);
    expect(implementationPlan.requirements.some((item) => /\brecord visit notes with diagnosis and prescription\b/i.test(item))).toBe(true);
    expect(implementationPlan.requirements.some((item) => /\bby doctor\b/i.test(item) && !/date/i.test(item))).toBe(false);
    expect(implementationPlan.requirements.some((item) => /\bdiagnosis\b/i.test(item) && !/prescription/i.test(item))).toBe(false);
  });

  it("maps traceability to genuinely relevant modules without arbitrary fallback", () => {
    const { implementationPlan } = createImplementationPlan({
      prompt: "Build a notes app where users can add notes, search notes, and switch between light and dark theme.",
    });
    const addNote = implementationPlan.requirementTrace.find((item) => /add notes/i.test(item.text));
    const search = implementationPlan.requirementTrace.find((item) => /search notes/i.test(item.text));
    const theme = implementationPlan.requirementTrace.find((item) => /dark theme|light and dark theme/i.test(item.text));
    expect(addNote?.modules.length).toBeGreaterThan(0);
    expect(addNote?.modules.some((path) => /App\.tsx$|pages\//.test(path))).toBe(true);
    expect(search?.modules.length).toBeGreaterThan(0);
    expect(theme?.modules).toContain("src/styles.css");
    expect(theme?.modules).not.toContain("src/lib/domain.ts");
    expect(theme?.modules).not.toContain("src/lib/sample-data.ts");
    for (const trace of implementationPlan.requirementTrace) {
      expect(trace.modules.length).toBeGreaterThan(0);
      expect(trace.modules.length).toBeLessThanOrEqual(3);
      expect(trace.acceptanceCriteria.length).toBeGreaterThan(0);
      expect(trace.acceptanceCriteria.some((criterion) => criterion.toLowerCase().includes(trace.text.toLowerCase().slice(0, Math.min(20, trace.text.length))))).toBe(true);
    }
    const blueprintIds = implementationPlan.fileBlueprint.map((file) => file.requirementIds ?? []);
    expect(blueprintIds.some((ids) => ids.length !== implementationPlan.requirements.length)).toBe(true);
    expect(blueprintIds.some((ids) => ids.length < implementationPlan.requirements.length)).toBe(true);
  });

  it("produces adaptive plans across varied product categories without fixed sample outputs", () => {
    const cases = [
      { prompt: "Build a personal portfolio with hero, projects, and contact form.", expect: "content" },
      { prompt: "Build a classroom quiz app where students answer questions and see their score.", expect: "quiz" },
      { prompt: "Build a recipe finder where I can search meals and save favorites.", expect: "recipe" },
      { prompt: "Build a weather dashboard showing current conditions and a 5-day forecast.", expect: "weather" },
      { prompt: "Build a habit tracker to log daily habits and view weekly progress.", expect: "habit" },
    ];
    for (const item of cases) {
      const { implementationPlan } = createImplementationPlan({ prompt: item.prompt });
      expect(implementationPlan.specification.explicitRequirements.length).toBeGreaterThan(0);
      expect(implementationPlan.requirementTrace.length).toBe(implementationPlan.requirements.length);
      expect(implementationPlan.fileBlueprint.some((file) => file.path === "src/App.tsx")).toBe(true);
      expect(implementationPlan.intent.toLowerCase()).not.toContain("ludo");
      expect(JSON.stringify(implementationPlan).toLowerCase()).not.toContain("src/lib/ludo-rules.ts");
    }
  });

  it("plans real route, template, shared navigation, and not-found files for multi-page websites", () => {
    const { implementationPlan, architecture } = createImplementationPlan({
      prompt: "Build a bookstore website with a home page, product listing, product details, cart, and checkout pages.",
    });
    const pages = implementationPlan.specification.pages;

    expect(pages.map((page) => page.path)).toEqual(["/", "/products", "/products/:slug", "/cart", "/checkout", "*"]);
    expect(pages.find((page) => page.path === "/products")?.template).toBe("product-grid");
    expect(pages.find((page) => page.path === "/products/:slug")?.template).toBe("product-detail");
    expect(architecture.routes).toEqual(pages.map(({ path, id, template }) => ({ path, pageId: id, template })));
    expect(implementationPlan.fileBlueprint.map((file) => file.path)).toEqual(expect.arrayContaining([
      "src/pages/ProductsPage.tsx",
      "src/pages/ProductDetailPage.tsx",
      "src/pages/CartPage.tsx",
      "src/pages/CheckoutPage.tsx",
      "src/pages/NotFoundPage.tsx",
      "src/components/SiteHeader.tsx",
      "src/components/SiteFooter.tsx",
    ]));
    expect(implementationPlan.specification.navigation).toEqual(["Home", "Products", "Product Details", "Cart", "Checkout"]);
    expect(architecture.routes.some((route) => route.path === "*" && route.template === "not-found")).toBe(true);
  });

  it("keeps single-page websites focused and does not add unrelated commerce routes", () => {
    const { implementationPlan, architecture } = createImplementationPlan({
      prompt: "Create a single-page portfolio website with a hero, selected projects, and contact form.",
    });
    expect(implementationPlan.specification.pages.map((page) => page.path)).toEqual(["/"]);
    expect(implementationPlan.specification.pages[0].sections).toContain("hero");
    expect(implementationPlan.specification.pages[0].sections).toContain("gallery");
    expect(architecture.routes).toHaveLength(1);
    expect(implementationPlan.fileBlueprint.map((file) => file.path)).toEqual(["src/App.tsx", "src/styles.css"]);
  });

  it("covers the requested 20-product prompt matrix without treating app screens as website routes", () => {
    const websites = [
      { prompt: "Build a business website with services and contact form.", paths: ["/", "/about", "/services", "/contact", "*"] },
      { prompt: "Build a school website for students and families.", paths: ["/", "/about", "/programs", "/admissions", "/contact", "*"] },
      { prompt: "Build a portfolio website with selected work.", paths: ["/"] },
      { prompt: "Build a blog website with recent articles.", paths: ["/", "/articles", "/articles/:slug", "*"] },
      { prompt: "Build a news website with story categories.", paths: ["/", "/articles", "/articles/:slug", "*"] },
      { prompt: "Build an online bookstore with a searchable catalog.", paths: ["/", "/products", "/products/:slug", "*"] },
      { prompt: "Build an ecommerce website with product listings and checkout.", paths: ["/", "/products", "/products/:slug", "/checkout", "*"] },
      { prompt: "Build a restaurant website with menu and reservations.", paths: ["/", "/about", "/menu", "/contact", "*"] },
      { prompt: "Build an agency website describing our services.", paths: ["/", "/about", "/services", "/contact", "*"] },
      { prompt: "Build a SaaS marketing website with features and pricing.", paths: ["/", "/services", "/pricing", "*"] },
    ];
    const apps = [
      "Build a task management app with priorities and due dates.",
      "Build an expense tracker with monthly totals.",
      "Build an inventory management app with stock alerts.",
      "Build a student management app with student records.",
      "Build a CRM with contacts, deals, and follow-up reminders.",
      "Build a booking application with available time slots.",
      "Build an analytics dashboard with date filters.",
      "Build a notes application with folders and search.",
      "Build a project management tool with milestones.",
      "Build a customer portal with account details.",
    ];

    for (const website of websites) {
      const { implementationPlan } = createImplementationPlan({ prompt: website.prompt });
      expect(implementationPlan.specification.pages.map((page) => page.path), website.prompt).toEqual(website.paths);
      expect(implementationPlan.architecture.routes.length, website.prompt).toBe(implementationPlan.specification.pages.length);
      expect(implementationPlan.fileBlueprint.some((file) => file.path === "src/App.tsx"), website.prompt).toBe(true);
      expect(implementationPlan.fileBlueprint.some((file) => file.path === "src/styles.css"), website.prompt).toBe(true);
      if (website.paths.length > 1) {
        expect(implementationPlan.fileBlueprint.some((file) => file.path === "src/pages/NotFoundPage.tsx"), website.prompt).toBe(true);
        for (const page of implementationPlan.specification.pages.filter((item) => item.path !== "/" && item.path !== "*")) {
          expect(implementationPlan.fileBlueprint.some((file) => file.path === `src/pages/${page.id.split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join("")}Page.tsx`), website.prompt).toBe(true);
        }
      }
    }
    for (const prompt of apps) {
      const { implementationPlan } = createImplementationPlan({ prompt });
      expect(implementationPlan.specification.pages, prompt).toEqual([]);
      expect(implementationPlan.fileBlueprint.some((file) => file.path === "src/App.tsx"), prompt).toBe(true);
    }
  });

  it("retains follow-up context for existing projects and targets coherent changes", () => {
    const { implementationPlan } = createImplementationPlan({
      prompt: "Add dark mode and remember the user's preference.",
      hasExistingProject: true,
      existingFiles: ["src/App.tsx", "src/pages/MainPage.tsx", "src/styles.css", "src/lib/theme.ts"],
      conversation: [
        { role: "user", content: "Build a notes app with folders and search." },
        { role: "assistant", content: "Created a notes app with folders and search." },
      ],
    });
    expect(implementationPlan.followUpContext.isFollowUp).toBe(true);
    expect(implementationPlan.followUpContext.preservedRequirements.join(" ")).toMatch(/notes app with folders and search/i);
    expect(implementationPlan.followUpContext.preservedRequirements.join(" ")).not.toContain("Add dark mode");
    expect(implementationPlan.requirements.join(" | ")).not.toMatch(/notes app with folders and search/i);
    expect(implementationPlan.requirements.join(" | ")).toMatch(/dark mode/i);
    expect(implementationPlan.existingFiles).toContain("src/lib/theme.ts");
    expect(implementationPlan.steps.join(" ")).toMatch(/Preserve/i);
    expect(implementationPlan.fileBlueprint.length).toBeLessThanOrEqual(6);
  });

  it("separates assumptions and clarifications when important details are missing", () => {
    const { implementationPlan } = createImplementationPlan({
      prompt: "Build an app with login and payments.",
    });
    expect(implementationPlan.specification.authentication.required).toBe(true);
    expect(implementationPlan.specification.externalIntegrations.some((item) => item.kind === "payments")).toBe(true);
    expect(implementationPlan.clarificationNeeded.length).toBeGreaterThan(0);
  });

  it("formats a human-readable plan with traceability and clarifications", () => {
    const { implementationPlan } = createImplementationPlan({
      prompt: "Build a support inbox where agents can view tickets, reply, and mark them resolved.",
    });
    const formatted = formatImplementationPlan(implementationPlan);
    expect(formatted).toContain("Requirement traceability:");
    expect(formatted).toContain("Planned files:");
    expect(formatted).toContain("Review and validation checklist:");
  });
});
