import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { createElement } from "react";
import { createRequire } from "node:module";
import { posix } from "node:path";
import * as ts from "typescript";
import { createImplementationPlan } from "../../../src/lib/projects/implementationPlan";
import { buildDocFromPrompt } from "../../../src/lib/preview/buildDocFromPrompt";
import { validateGeneratedCode } from "../../../src/lib/preview/validateGeneratedCode";

type FixturePlan = ReturnType<typeof createImplementationPlan>["implementationPlan"];
type FixturePage = FixturePlan["specification"]["pages"][number];

const websitePrompts = [
  "Build a business website with services and contact form.",
  "Build a school website for students and families.",
  "Build a portfolio website with selected work.",
  "Build a blog website with recent articles.",
  "Build a news website with story categories.",
  "Build an online bookstore with a searchable catalog.",
  "Build an ecommerce website with product listings and checkout.",
  "Build a restaurant website with menu and reservations.",
  "Build an agency website describing our services.",
  "Build a SaaS marketing website with features and pricing.",
];

const applicationCases = [
  { prompt: "Build a task management app with priorities, due dates, and task search.", title: "Task Management", noun: "task", action: "Add task" },
  { prompt: "Build an expense tracker with monthly totals and category filters.", title: "Expense Tracker", noun: "expense", action: "Add expense" },
  { prompt: "Build inventory management with stock alerts and item search.", title: "Inventory Management", noun: "inventory item", action: "Add item" },
  { prompt: "Build student management with editable student records.", title: "Student Management", noun: "student", action: "Add student" },
  { prompt: "Build a CRM with contact search, deals, and follow-up reminders.", title: "Customer Relationship Manager", noun: "contact", action: "Add contact" },
  { prompt: "Build a booking application with available time slots and reservations.", title: "Booking Manager", noun: "booking", action: "Add booking" },
  { prompt: "Build an analytics dashboard with date filters and monthly totals.", title: "Analytics Dashboard", noun: "report", action: "Add report" },
  { prompt: "Build a notes application with folders and note search.", title: "Notes", noun: "note", action: "Add note" },
  { prompt: "Build project management with milestones and task filters.", title: "Project Management", noun: "milestone", action: "Add milestone" },
  { prompt: "Build a customer portal with editable account details.", title: "Customer Portal", noun: "account detail", action: "Add detail" },
];

function componentId(page: FixturePage) {
  return page.componentName ?? `${page.id.split(/[^a-z0-9]+/i).map((part) => part[0]?.toUpperCase() + part.slice(1)).join("")}Page`;
}

function navTarget(page: FixturePage) {
  return page.path.includes(":") ? page.path.replace(/:[^/]+/g, "sample-item") : page.path;
}

function makeWebsitePage(page: FixturePage, plan: FixturePlan) {
  const component = componentId(page);
  const needsParams = page.path.includes(":");
  const detailsHook = needsParams ? 'import { useParams } from "react-router-dom";\n' : "";
  const params = needsParams ? "const { slug } = useParams();" : "";
  const detailContent = needsParams ? '<p className="route-value">Selected item: {slug}</p>' : "";
  const isListing = page.template === "product-grid" || page.template === "listing";
  const isDetail = page.template === "product-detail" || page.template === "detail";
  const detailPage = plan.specification.pages.find((item) => item.path.includes(":") && item.template !== "not-found");
  const target = detailPage ? navTarget(detailPage) : "/";
  const listingSearch = isListing && /search|filter/i.test(plan.specification.explicitRequirements.join(" "))
    ? `const [query, setQuery] = useState("");\nconst entries = ["Featured collection", "Readers choice", "New release"];\nconst visibleEntries = entries.filter((entry) => entry.toLowerCase().includes(query.toLowerCase()));`
    : "";
  const searchUi = listingSearch
    ? '<label>Search this collection<input aria-label="Search this collection" value={query} onChange={(event) => setQuery(event.target.value)} /></label><ul>{visibleEntries.map((entry) => <li key={entry}><Link to="' + target + '">{entry}</Link></li>)}</ul>'
    : isListing ? '<ul><li><Link to="' + target + '">Featured ' + page.name + '</Link></li><li>Recently added ' + page.name + '</li></ul>' : "";
  const contentForm = page.sections.includes("contact-form")
    ? 'const [email, setEmail] = useState("");\nconst [sent, setSent] = useState(false);'
    : "";
  const formUi = page.sections.includes("contact-form")
    ? '<form onSubmit={(event) => { event.preventDefault(); setSent(true); }}><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><button type="submit">Send ' + page.name + ' request</button><output>{sent ? "Request saved" : ""}</output></form>'
    : "";
  const actionLabel = page.template === "product-detail" ? "Add to basket" : isDetail ? "Save for later" : "Highlight this page";
  const action = `const [highlighted, setHighlighted] = useState(false);`;
  const nextPage = plan.specification.pages.find((item) => item.path !== page.path && item.path !== "*");
  const nextLink = nextPage ? `<Link to="${navTarget(nextPage)}">Explore ${nextPage.name}</Link>` : "";
  return `import { useState } from "react";\nimport { Link } from "react-router-dom";\n${detailsHook}export default function ${component}() {\n${params}\n${listingSearch}\n${contentForm}\n${action}\nreturn <main className="page page-${page.id}" data-template="${page.template}"><section><p className="eyebrow">${page.name}</p><h1>${page.name} for ${plan.specification.category}</h1><p>${page.purpose}</p>${detailContent}${searchUi}${formUi}<button type="button" onClick={() => setHighlighted((value) => !value)}>{highlighted ? "Highlighted" : "${actionLabel}"}</button>${nextLink}</section></main>;\n}`;
}

function makeWebsiteFixture(plan: FixturePlan): string {
  const files = new Map<string, string>();
  const pages = plan.specification.pages;
  const appPath = plan.architecture.appShell || "src/App.tsx";
  const appImports = [
    'import { BrowserRouter, Routes, Route } from "react-router-dom";',
    ...pages.filter((page) => page.filePath && page.path !== "/" || page.filePath && pages.length > 1).map((page) => `import ${componentId(page)} from "./pages/${componentId(page)}";`),
  ];
  for (const page of pages) {
    if (pages.length === 1 && page.path === "/") continue;
    const filePath = page.filePath ?? `src/pages/${componentId(page)}.tsx`;
    files.set(filePath, makeWebsitePage(page, plan));
  }
  const hasHeader = plan.fileBlueprint.some((file) => /SiteHeader\.tsx$/.test(file.path));
  const hasFooter = plan.fileBlueprint.some((file) => /SiteFooter\.tsx$/.test(file.path));
  if (hasHeader) {
    const links = pages.filter((page) => page.path !== "*" && !page.path.includes(":")).map((page) => `<Link to="${page.path}">${page.name}</Link>`).join("");
    files.set("src/components/SiteHeader.tsx", `import { Link } from "react-router-dom";\nexport default function SiteHeader() { return <header><Link to="/" aria-label="Home">${plan.specification.category}</Link><nav aria-label="Main navigation">${links}</nav></header>; }`);
  }
  if (hasFooter) files.set("src/components/SiteFooter.tsx", 'import { Link } from "react-router-dom";\nexport default function SiteFooter() { return <footer><Link to="/">Return home</Link><span>Made for curious visitors</span></footer>; }');
  const headerImport = hasHeader ? 'import SiteHeader from "./components/SiteHeader";' : "";
  const footerImport = hasFooter ? 'import SiteFooter from "./components/SiteFooter";' : "";
  const routeJsx = pages.map((page) => `<Route path="${page.path}" element={<${componentId(page)} />} />`).join("");
  const singlePage = pages.length === 1;
  const home = pages.find((page) => page.path === "/");
  if (singlePage && home) {
    const content = makeWebsitePage(home, plan);
    files.set(appPath, `import "./styles.css";\n${content.replace(/import \{ Link \} from "react-router-dom";\n/g, "").replace(/import \{ useParams \} from "react-router-dom";\n/g, "").replace(`export default function ${componentId(home)}()`, "export default function App()")}`);
  } else {
    files.set(appPath, `import "./styles.css";\n${appImports.join("\n")}\n${headerImport}\n${footerImport}\nexport default function App() { return <BrowserRouter>${hasHeader ? "<SiteHeader />" : ""}<Routes>${routeJsx}</Routes>${hasFooter ? "<SiteFooter />" : ""}</BrowserRouter>; }`);
  }
  files.set("src/styles.css", ":root { font-family: system-ui, sans-serif; color: #132238; background: #f7f9fc; } body { margin: 0; } header, footer { display: flex; justify-content: space-between; gap: 1rem; padding: 1rem 5vw; } nav { display: flex; flex-wrap: wrap; gap: 1rem; } main { width: min(100% - 2rem, 72rem); margin: 3rem auto; } section { padding: clamp(1.5rem, 5vw, 4rem); border-radius: 1.5rem; background: white; } input, button { min-height: 2.75rem; margin: .35rem; padding: .5rem .8rem; } a:focus-visible, button:focus-visible, input:focus-visible { outline: 3px solid #2678d9; outline-offset: 2px; } @media (max-width: 640px) { header, footer, nav { align-items: flex-start; flex-direction: column; } main { margin: 1rem auto; } } ");
  const expected = new Set(plan.fileBlueprint.map((file) => file.path));
  for (const path of expected) {
    if (files.has(path)) continue;
    files.set(path, path.startsWith("src/components/")
      ? `export default function ${path.split("/").at(-1)!.replace(/\.tsx$/, "")}() { return <section aria-label="Reusable site section"><h2>Supporting content</h2><p>Reusable, responsive content for this requested website.</p><button onClick={() => {}}>Open details</button></section>; }`
      : `export const ${path.split("/").at(-1)!.replace(/\W/g, "").replace(/\.[jt]sx?$/, "")} = "${plan.specification.category}";`);
  }
  return [...files].map(([path, content]) => `// FILE: ${path}\n${content}`).join("\n\n");
}

function titleForPrompt(prompt: string) {
  const match = applicationCases.find((item) => item.prompt === prompt);
  return match?.title ?? prompt.replace(/^(build|create)\s+/i, "").replace(/\s+app.*/, "").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Runs only the deterministic, repository-authored fixture output under the jsdom test runner. */
function renderGeneratedFixture(source: string) {
  const markers = [...source.matchAll(/^\/\/ FILE: ([^\n]+)$/gm)];
  const files = new Map<string, string>();
  markers.forEach((marker, index) => {
    const start = marker.index! + marker[0].length;
    const end = markers[index + 1]?.index ?? source.length;
    files.set(marker[1], source.slice(start, end).trim());
  });
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const nodeRequire = createRequire(import.meta.url);
  const resolveFile = (from: string, specifier: string) => {
    let base = specifier.startsWith("@/") ? `src/${specifier.slice(2)}` : posix.join(posix.dirname(from), specifier);
    base = posix.normalize(base).replace(/\.(tsx?|jsx?)$/, "");
    return [base, `${base}.tsx`, `${base}.ts`, `${base}.jsx`, `${base}.js`].find((path) => files.has(path));
  };
  const load = (path: string): { exports: Record<string, unknown> } => {
    const cached = cache.get(path);
    if (cached) return cached;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(path, module);
    const output = ts.transpileModule(files.get(path) ?? "", {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
      fileName: path,
    }).outputText;
    const requireFixture = (specifier: string) => {
      if (specifier.endsWith(".css")) return {};
      if (specifier.startsWith(".") || specifier.startsWith("@/")) {
        const resolved = resolveFile(path, specifier);
        if (!resolved) throw new Error(`Fixture module ${path} could not resolve ${specifier}`);
        return load(resolved).exports;
      }
      return nodeRequire(specifier);
    };
    // The source is generated by makeWebsiteFixture/makeAppFixture above, never supplied by a provider.
    new Function("require", "module", "exports", output)(requireFixture, module, module.exports);
    return module;
  };
  return load("src/App.tsx").exports;
}

function makeAppFixture(plan: FixturePlan, prompt: string): string {
  const definition = applicationCases.find((item) => item.prompt === prompt) ?? { prompt, title: titleForPrompt(prompt), noun: "record", action: "Add record" };
  const files = new Map<string, string>();
  const pagePath = plan.architecture.pages.find((page) => page.path.startsWith("src/pages/"))?.path;
  const components = plan.architecture.components.filter((file) => file.path.startsWith("src/components/"));
  const primaryView = components.find((file) => file.path.endsWith("/PrimaryView.tsx"));
  const inputPanel = components.find((file) => file.path.endsWith("/InputPanel.tsx"));
  const insightPanel = components.find((file) => file.path.endsWith("/InsightPanel.tsx"));
  const hookPath = plan.architecture.hooks.find((file) => file.path.endsWith("/useAppState.ts"))?.path;
  const domainPath = plan.architecture.utils.find((file) => file.path.endsWith("/domain.ts"))?.path;
  const samplePath = plan.architecture.utils.find((file) => file.path.endsWith("/sample-data.ts"))?.path;
  if (hookPath) files.set(hookPath, `import { useState } from "react";\nexport function useAppState() { const [records, setRecords] = useState(["${definition.noun} example"]); return { records, setRecords }; }`);
  if (domainPath) files.set(domainPath, 'export function filterRecords(records: string[], query: string) { return records.filter((record) => record.toLowerCase().includes(query.toLowerCase())); }');
  if (samplePath) files.set(samplePath, `export const sampleRecords = ["${definition.noun} example"];`);
  for (const component of components) {
    if (component.path === primaryView?.path) files.set(component.path, 'export default function PrimaryView({ children }: { children: React.ReactNode }) { return <section className="primary-view">{children}</section>; }');
    else if (component.path === inputPanel?.path) files.set(component.path, 'export default function InputPanel({ value, onChange, onSubmit }: { value: string; onChange: (value: string) => void; onSubmit: () => void }) { return <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }}><label>New record<input aria-label="New record" value={value} onChange={(event) => onChange(event.target.value)} /></label><button type="submit">Add record</button></form>; }');
    else if (component.path === insightPanel?.path) files.set(component.path, 'export default function InsightPanel({ count }: { count: number }) { return <section aria-label="Summary"><h2>Current total</h2><output>{count}</output></section>; }');
    else files.set(component.path, `export default function ${component.path.split("/").at(-1)!.replace(/\.tsx$/, "")}() { return <section><h2>${definition.title} controls</h2><button onClick={() => {}}>Apply</button></section>; }`);
  }

  const relativeImport = (target: string) => `${pagePath ? "../" : "./"}${target.replace(/^src\//, "")}`;
  const pageImports = [
    'import { useState } from "react";',
    ...(primaryView ? [`import PrimaryView from "${relativeImport(primaryView.path)}";`] : []),
    ...(inputPanel ? [`import InputPanel from "${relativeImport(inputPanel.path)}";`] : []),
    ...(insightPanel ? [`import InsightPanel from "${relativeImport(insightPanel.path)}";`] : []),
    ...(hookPath ? [`import { useAppState } from "${relativeImport(hookPath)}";`] : []),
    ...(domainPath ? [`import { filterRecords } from "${relativeImport(domainPath)}";`] : []),
    ...(samplePath && !hookPath ? [`import { sampleRecords } from "${relativeImport(samplePath)}";`] : []),
  ];
  const stateLine = hookPath
    ? "const { records, setRecords } = useAppState();"
    : `const [records, setRecords] = useState(${samplePath ? "sampleRecords" : `["${definition.noun} example"]`});`;
  const filteredExpression = domainPath ? "filterRecords(records, query)" : "records.filter((record) => record.toLowerCase().includes(query.toLowerCase()))";
  const addAction = "if (!draft.trim()) return; setRecords((current) => [...current, draft.trim()]); setDraft(\"\"); setNotice(\"Record saved\");";
  const content = `${pageImports.join("\n")}\nexport default function ${pagePath ? pagePath.split("/").at(-1)!.replace(/\.tsx$/, "") : "App"}() {\n${stateLine}\nconst [draft, setDraft] = useState(""); const [query, setQuery] = useState(""); const [notice, setNotice] = useState("");\nconst visibleRecords = ${filteredExpression};\nreturn ${primaryView ? "<PrimaryView>" : "<main className=\"app-shell\""}${primaryView ? "<main className=\"app-shell\"" : ""} aria-label="${definition.title}"><header><p>Workspace</p><h1>${definition.title}</h1><p>Manage ${definition.noun} records, review status, and keep changes in view.</p></header>${inputPanel ? `<InputPanel value={draft} onChange={setDraft} onSubmit={() => { ${addAction} }} />` : `<form onSubmit={(event) => { event.preventDefault(); ${addAction} }}><label>New ${definition.noun}<input aria-label="New ${definition.noun}" value={draft} onChange={(event) => setDraft(event.target.value)} /></label><button type="submit">${definition.action}</button></form>`}<label>Search ${definition.noun} records<input aria-label="Search ${definition.noun} records" value={query} onChange={(event) => setQuery(event.target.value)} /></label><ul>{visibleRecords.map((record, index) => <li key={record + index}><span>{record}</span><button type="button" onClick={() => setRecords((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove ${definition.noun}</button></li>)}</ul>${insightPanel ? "<InsightPanel count={records.length} />" : ""}<output aria-live="polite">{notice}</output><button type="button" onClick={() => setNotice("View saved")}>Save view</button></main>${primaryView ? "</PrimaryView>" : ""};\n}`;
  if (pagePath) files.set(pagePath, content);
  const appImports = ['import "./styles.css";', ...(pagePath ? [`import MainScreen from "./${pagePath.replace(/^src\//, "")}";`] : [])];
  files.set("src/App.tsx", pagePath
    ? `${appImports.join("\n")}\nexport default function App() { return <MainScreen />; }`
    : `${appImports.join("\n")}\n${content.replace(/export default function [^{]+/, "export default function App()")}`);
  files.set("src/styles.css", ":root { font-family: system-ui, sans-serif; color: #152238; background: #f3f6fa; } body { margin: 0; } .app-shell, .primary-view { width: min(100% - 2rem, 68rem); margin: 2rem auto; padding: clamp(1rem, 4vw, 3rem); border-radius: 1rem; background: white; } input, button { min-height: 2.75rem; margin: .35rem; padding: .55rem .8rem; } li { display: flex; justify-content: space-between; gap: 1rem; padding: .75rem 0; } button:focus-visible, input:focus-visible { outline: 3px solid #2678d9; outline-offset: 2px; } @media (max-width: 640px) { li { align-items: flex-start; flex-direction: column; } }");
  for (const file of plan.fileBlueprint) {
    if (files.has(file.path)) continue;
    files.set(file.path, file.path.startsWith("src/components/")
      ? `export default function ${file.path.split("/").at(-1)!.replace(/\.tsx$/, "")}() { return <section><h2>${definition.title} supporting view</h2><button onClick={() => {}}>Apply action</button></section>; }`
      : `export const ${file.path.split("/").at(-1)!.replace(/\W/g, "").replace(/\.[jt]sx?$/, "")} = "${definition.title}";`);
  }
  return [...files].map(([path, code]) => `// FILE: ${path}\n${code}`).join("\n\n");
}

describe("deterministic generated-project acceptance fixtures", () => {
  let validatePlannedFiles: (source: string, plan: unknown) => string | null;

  beforeAll(async () => {
    (globalThis as typeof globalThis & { Deno?: { env: { get: () => undefined }; serve: ReturnType<typeof vi.fn> } }).Deno = {
      env: { get: () => undefined }, serve: vi.fn(),
    };
    ({ validatePlannedFiles } = await import("./index.ts"));
  });

  it("builds and validates complete, navigable website project outputs for the 10 website fixture prompts", () => {
    for (const prompt of websitePrompts) {
      const { implementationPlan } = createImplementationPlan({ prompt });
      const source = makeWebsiteFixture(implementationPlan);
      const staticError = validateGeneratedCode(source, true);
      expect(staticError ? `${staticError}\n${source}` : staticError, prompt).toBeNull();
      expect(validatePlannedFiles(source, implementationPlan), prompt).toBeNull();
      for (const page of implementationPlan.specification.pages) {
        const routeFile = implementationPlan.specification.pages.length === 1 ? "src/App.tsx" : page.filePath;
        expect(source, `${prompt}: page ${page.path}`).toContain(`// FILE: ${routeFile}`);
        if (implementationPlan.specification.pages.length > 1) {
          expect(source, `${prompt}: route ${page.path}`).toContain(`<Route path="${page.path}" element={<${componentId(page)} />} />`);
        }
      }
      expect(source, prompt).toContain("onClick");
      expect(source, prompt).toContain("@media (max-width: 640px)");
      if (implementationPlan.specification.pages.some((page) => page.sections.includes("contact-form"))) expect(source, prompt).toContain("<form");
      const preview = buildDocFromPrompt(prompt, source);
      expect(preview, prompt).toContain("window.__appigenMarkMounted");
      expect(preview, prompt).toContain(implementationPlan.specification.pages[0].name);
      const restored = JSON.parse(JSON.stringify({ projectId: "fixture-project", code: source })) as { projectId: string; code: string };
      expect(buildDocFromPrompt(prompt, restored.code), `${prompt}: restored preview`).toBe(preview);

      const fixture = renderGeneratedFixture(restored.code);
      const app = fixture.default as Parameters<typeof createElement>[0];
      window.history.replaceState(null, "", "/");
      const rendered = render(createElement(app));
      expect(rendered.container.querySelector("main"), prompt).not.toBeNull();
      const heading = rendered.container.querySelector("h1")?.textContent ?? "";
      expect(heading, prompt).toContain(implementationPlan.specification.pages[0].name);
      const highlight = screen.getByRole("button", { name: "Highlight this page" });
      fireEvent.click(highlight);
      expect(screen.getByRole("button", { name: "Highlighted" }), prompt).toBeTruthy();
      const nextPage = implementationPlan.specification.pages.find((page) => page.path !== "/" && page.path !== "*");
      if (nextPage) {
        const navigationLink = screen.getByRole("link", { name: `Explore ${nextPage.name}` });
        fireEvent.click(navigationLink);
        expect(rendered.container.querySelector("h1")?.textContent, prompt).toContain(nextPage.name);
      }
      cleanup();
    }
  });

  it("builds and validates complete, interactive application outputs for the 10 application fixture prompts", () => {
    for (const item of applicationCases) {
      const { implementationPlan } = createImplementationPlan({ prompt: item.prompt });
      const source = makeAppFixture(implementationPlan, item.prompt);
      expect(validateGeneratedCode(source, true), item.prompt).toBeNull();
      const emitted = [...source.matchAll(/^\/\/ FILE: ([^\n]+)$/gm)].map((match) => match[1]);
      for (const file of implementationPlan.fileBlueprint) expect(emitted, `${item.prompt}: ${file.path}`).toContain(file.path);
      expect(source, item.prompt).toContain(`<h1>${item.title}</h1>`);
      expect(source, item.prompt).toContain("onSubmit");
      expect(source, item.prompt).toContain("onChange");
      expect(source, item.prompt).toContain("onClick");
      expect(source, item.prompt).toContain("useState");
      expect(source, item.prompt).toContain("@media (max-width: 640px)");
      if (/search|filter/i.test(item.prompt)) expect(source, item.prompt).toContain("Search ");
      const preview = buildDocFromPrompt(item.prompt, source);
      expect(preview, item.prompt).toContain("window.__appigenMarkMounted");
      const restored = JSON.parse(JSON.stringify({ id: "fixture-app", title: item.title, code: source }));
      expect(buildDocFromPrompt(item.prompt, restored.code), `${item.prompt}: restored preview`).toBe(preview);
      const fixture = renderGeneratedFixture(restored.code);
      const app = fixture.default as Parameters<typeof createElement>[0];
      const rendered = render(createElement(app));
      expect(screen.getByRole("heading", { name: item.title }), item.prompt).toBeTruthy();
      const recordInput = screen.getAllByRole("textbox")[0];
      fireEvent.change(recordInput, { target: { value: "Generated fixture record" } });
      fireEvent.submit(rendered.container.querySelector("form")!);
      expect(screen.getByText("Generated fixture record"), item.prompt).toBeTruthy();
      fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`Remove ${item.noun}`, "i") }).at(-1)!);
      expect(screen.queryByText("Generated fixture record"), item.prompt).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Save view" }));
      expect(screen.getByText("View saved"), item.prompt).toBeTruthy();
      if (/search|filter/i.test(item.prompt)) {
        const search = screen.getAllByRole("textbox")[1];
        fireEvent.change(search, { target: { value: "example" } });
        expect(screen.getByText(`${item.noun} example`), item.prompt).toBeTruthy();
      }
      cleanup();
    }
  });
});
