import { beforeAll, describe, expect, it, vi } from "vitest";

describe("Appigen v126 provider and review behavior", () => {
  let providerErrorCode: (status: number, metadata?: string) => string;
  let providerErrorMetadata: (text: string, apiKey?: string) => string;
  let incrementalReviewResponse: (code: string) => Record<string, unknown>;
  let splitPromptIntoChunks: (prompt: string, maxCharacters?: number) => string[];
  let mergeProjectFiles: (original: string, generated: string) => string;
  let providerRequestBody: (provider: string, body: Record<string, unknown>) => Record<string, unknown>;
  let providerStreamingRequest: (provider: string, apiKey: string, body: Record<string, unknown>) => { url: string; headers: Record<string, string>; body: string };
  let providerFallbackOrder: (providers: Record<string, string>, requested: string) => string[];
  let executeProviderFailover: <T>(providers: Record<string, string>, requested: string, attempt: (provider: string) => Promise<T>) => Promise<{ provider: string; value: T }>;
  let isProviderUnavailable: (error: unknown) => boolean;
  let relevantProjectSource: (source: string, prompt: string) => string;
  let outputTokenBudget: (provider: string, inputCharacters?: number) => number;
  let validatePlannedFiles: (source: string, plan: unknown) => string | null;
  let ensureAppStylesImport: (source: string) => string;
  let responseRegenerationInstruction: (enabled: boolean) => string;
  beforeAll(async () => {
    (globalThis as typeof globalThis & {
      Deno?: { env: { get: () => undefined }; serve: ReturnType<typeof vi.fn> };
    }).Deno = {
      env: { get: () => undefined },
      serve: vi.fn(),
    };
  ({ providerErrorCode, providerErrorMetadata, incrementalReviewResponse, splitPromptIntoChunks, mergeProjectFiles, providerRequestBody, providerStreamingRequest, providerFallbackOrder, executeProviderFailover, isProviderUnavailable, relevantProjectSource, outputTokenBudget, validatePlannedFiles,ensureAppStylesImport, responseRegenerationInstruction } = await import("./index.ts"));
  });

  const routePlan = {
    fileBlueprint: [
      "src/App.tsx", "src/styles.css", "src/pages/HomePage.tsx", "src/pages/ProductsPage.tsx",
      "src/pages/ProductDetailPage.tsx", "src/pages/ArticlesPage.tsx", "src/pages/ArticleDetailPage.tsx",
      "src/pages/NotFoundPage.tsx", "src/components/SiteHeader.tsx",
    ].map((path) => ({ path })),
    architecture: { appShell: "src/App.tsx" },
    specification: { pages: [
      { id: "home", path: "/", template: "home", componentName: "HomePage", filePath: "src/pages/HomePage.tsx" },
      { id: "products", path: "/products", template: "product-grid", componentName: "ProductsPage", filePath: "src/pages/ProductsPage.tsx" },
      { id: "product-detail", path: "/products/:slug", template: "product-detail", componentName: "ProductDetailPage", filePath: "src/pages/ProductDetailPage.tsx" },
      { id: "articles", path: "/articles", template: "listing", componentName: "ArticlesPage", filePath: "src/pages/ArticlesPage.tsx" },
      { id: "article-detail", path: "/articles/:slug", template: "detail", componentName: "ArticleDetailPage", filePath: "src/pages/ArticleDetailPage.tsx" },
      { id: "not-found", path: "*", template: "not-found", componentName: "NotFoundPage", filePath: "src/pages/NotFoundPage.tsx" },
    ] },
  };
  const validRouteProject = () => [
    "// FILE: src/App.tsx",
    'import { BrowserRouter, Routes, Route } from "react-router-dom";',
    'import HomePage from "./pages/HomePage";',
    'import ProductsPage from "./pages/ProductsPage";',
    'import ProductDetailPage from "./pages/ProductDetailPage";',
    'import ArticlesPage from "./pages/ArticlesPage";',
    'import ArticleDetailPage from "./pages/ArticleDetailPage";',
    'import NotFoundPage from "./pages/NotFoundPage";',
    'import SiteHeader from "./components/SiteHeader";',
    'export default function App() { return <BrowserRouter><SiteHeader /><Routes><Route path="/" element={<HomePage />} /><Route path="/products" element={<ProductsPage />} /><Route path="/products/:slug" element={<ProductDetailPage />} /><Route path="/articles" element={<ArticlesPage />} /><Route path="/articles/:slug" element={<ArticleDetailPage />} /><Route path="*" element={<NotFoundPage />} /></Routes></BrowserRouter>; }',
    "// FILE: src/styles.css",
    "body { margin: 0; }",
    "// FILE: src/components/SiteHeader.tsx",
    'import { Link } from "react-router-dom"; export default function SiteHeader() { return <nav><Link to="/">Home</Link><Link to="/products">Products</Link><Link to="/products/quiet-book">Featured book</Link><Link to="/articles">Articles</Link></nav>; }',
    "// FILE: src/pages/HomePage.tsx",
    'export default function HomePage() { return <main><h1>Books for curious readers</h1><p>Explore a considered collection.</p></main>; }',
    "// FILE: src/pages/ProductsPage.tsx",
    'import { Link } from "react-router-dom"; export default function ProductsPage() { return <main><h1>Book catalog</h1><Link to="/products/quiet-book">Open Quiet Book</Link><button onClick={() => {}}>Add to basket</button></main>; }',
    "// FILE: src/pages/ProductDetailPage.tsx",
    'import { useParams } from "react-router-dom"; export default function ProductDetailPage() { const { slug } = useParams(); return <main><h1>Product detail</h1><p>{slug}</p></main>; }',
    "// FILE: src/pages/ArticlesPage.tsx",
    'import { Link } from "react-router-dom"; export default function ArticlesPage() { return <main><h1>Reading journal</h1><Link to="/articles/reading-guide">Read guide</Link></main>; }',
    "// FILE: src/pages/ArticleDetailPage.tsx",
    'import { useParams } from "react-router-dom"; export default function ArticleDetailPage() { const { slug } = useParams(); return <main><h1>Article story</h1><p>{slug}</p></main>; }',
    "// FILE: src/pages/NotFoundPage.tsx",
    'import { Link } from "react-router-dom"; export default function NotFoundPage() { return <main><h1>Page not found</h1><Link to="/">Return home</Link></main>; }',
  ].join("\n");

  it("validates a complete website route table, component map, navigation, and dynamic details", () => {
    expect(validatePlannedFiles(validRouteProject(), routePlan)).toBeNull();
  });

  it("does not count route-looking comments or plain strings as route registration", () => {
    const source = validRouteProject()
      .replace('<Route path="/articles/:slug" element={<ArticleDetailPage />} />', "")
      .replace('export default function App()', '/* <Route path="/articles/:slug" element={<ArticleDetailPage />} /> */ const unused = "/articles/:slug"; export default function App()');
    expect(validatePlannedFiles(source, routePlan)).toContain("missing route registrations for: /articles/:slug");
  });

  it("rejects routes rendered by the wrong page component", () => {
    const source = validRouteProject().replace('<Route path="/products" element={<ProductsPage />} />', '<Route path="/products" element={<HomePage />} />');
    expect(validatePlannedFiles(source, routePlan)).toContain("must render ProductsPage");
  });

  it("rejects a missing page import, missing export, or omitted component file", () => {
    const withoutImport = validRouteProject().replace('import ProductsPage from "./pages/ProductsPage";\n', "");
    expect(validatePlannedFiles(withoutImport, routePlan)).toContain("must import ProductsPage");
    const withoutExport = validRouteProject().replace("export default function ProductsPage()", "function ProductsPage()");
    expect(validatePlannedFiles(withoutExport, routePlan)).toContain("is not exported");
    const withoutFile = validRouteProject().replace(/\/\/ FILE: src\/pages\/ProductsPage\.tsx[\s\S]*?(?=\/\/ FILE:)/, "");
    expect(validatePlannedFiles(withoutFile, routePlan)).toContain("missing planned files");
  });

  it("rejects dead navigation links", () => {
    const source = validRouteProject().replace('<Link to="/articles">Articles</Link>', '<Link to="/articles-archive">Articles</Link>');
    expect(validatePlannedFiles(source, routePlan)).toContain("navigation points to unregistered route /articles-archive");
  });

  it("requires dynamic detail pages to read route parameters", () => {
    const source = validRouteProject().replace('const { slug } = useParams(); return <main><h1>Product detail</h1><p>{slug}</p></main>;', 'return <main><h1>Product detail</h1><p>Example</p></main>;');
    expect(validatePlannedFiles(source, routePlan)).toContain("does not read its route parameters");
  });

  it("requires distinct product, article, and not-found page content", () => {
    const productListing = 'import { Link } from "react-router-dom"; export default function ProductsPage() { return <main><h1>Book catalog</h1><Link to="/products/quiet-book">Open Quiet Book</Link><button onClick={() => {}}>Add to basket</button></main>; }';
    const duplicatedHome = validRouteProject().replace(/\/\/ FILE: src\/pages\/HomePage\.tsx\n[^\n]+/, `// FILE: src/pages/HomePage.tsx\n${productListing.replace("ProductsPage", "HomePage")}`);
    expect(validatePlannedFiles(duplicatedHome, routePlan)).toContain("Distinct website routes must render distinct page content");
    const missingNotFound = validRouteProject().replace('<Route path="*" element={<NotFoundPage />} />', "");
    expect(validatePlannedFiles(missingNotFound, routePlan)).toContain("missing route registrations for: *");
  });
  it("requests real token streaming from the configured chat provider", () => {
    const request = providerStreamingRequest("groq", "test-key", {
      model: "test-model",
      messages: [{ role: "user", content: "Explain APIs" }],
    });

    expect(request.url).toContain("/chat/completions");
    expect(request.headers.Accept).toBe("text/event-stream");
    expect(request.headers.Authorization).toBe("Bearer test-key");
    expect(JSON.parse(request.body)).toMatchObject({
      model: "test-model",
      stream: true,
      messages: [{ role: "user", content: "Explain APIs" }],
    });
  });
  it("restores the app stylesheet import when it is missing", () => {
  const source = [
    "// FILE: src/App.tsx",
    "export default function App() { return null; }",
    "// FILE: src/styles.css",
    "body { margin: 0; }",
  ].join("\n");

  const result = ensureAppStylesImport(source);

  expect(result).toContain('import "./styles.css";');
  expect(result).toContain("// FILE: src/styles.css");
});

it("does not duplicate an existing app stylesheet import", () => {
  const source = [
    "// FILE: src/App.tsx",
    'import "./styles.css";',
    "export default function App() { return null; }",
    "// FILE: src/styles.css",
    "body { margin: 0; }",
  ].join("\n");

  const result = ensureAppStylesImport(source);
  expect((result.match(/import ["']\.\/styles\.css["']/g) ?? []).length).toBe(1);
});

it("does not add an import when the app stylesheet file is absent", () => {
  const source = [
    "// FILE: src/App.tsx",
    "export default function App() { return null; }",
  ].join("\n");

  expect(ensureAppStylesImport(source)).not.toContain('import "./styles.css";');
});
it("keeps response regeneration in chat-only mode", () => {
  expect(responseRegenerationInstruction(false)).toBe("");
  expect(responseRegenerationInstruction(true)).toContain("Do not start a build");
  expect(responseRegenerationInstruction(true)).toContain("existing conversation and project source");
});
  it("rejects generation when any planned file is missing", () => {
    const plan = {
      fileBlueprint: [
        { path: "src/App.tsx" },
        { path: "src/styles.css" },
        { path: "src/pages/HomePage.tsx" },
      ],
    };

    const source = [
      "// FILE: src/App.tsx",
      "export default function App() { return null; }",
      "// FILE: src/styles.css",
      "body { margin: 0; }",
    ].join("\n");

    expect(validatePlannedFiles(source, plan)).toContain(
      "src/pages/HomePage.tsx",
    );
  });

  it("passes when every planned file is generated", () => {
    const plan = {
      fileBlueprint: [
        { path: "src/App.tsx" },
        { path: "src/styles.css" },
      ],
    };

    const source = [
      "// FILE: src/App.tsx",
      "export default function App() { return null; }",
      "// FILE: src/styles.css",
      "body { margin: 0; }",
    ].join("\n");

    expect(validatePlannedFiles(source, plan)).toBeNull();
  });

  it("rejects planned websites that omit a route mapping", () => {
    const plan = {
      fileBlueprint: [
        { path: "src/App.tsx" },
        { path: "src/styles.css" },
        { path: "src/pages/AboutPage.tsx" },
        { path: "src/pages/NotFoundPage.tsx" },
      ],
      specification: { pages: [{ path: "/" }, { path: "/about" }, { path: "*" }] },
    };
    const source = [
      "// FILE: src/App.tsx",
      'import Home from "./pages/HomePage"; import About from "./pages/AboutPage"; import NotFound from "./pages/NotFoundPage";',
      'export default function App() { return <><Route path="/" element={<Home/>}/><Route path="/about" element={<About/>}/></>; }',
      "// FILE: src/styles.css",
      "body {}",
      "// FILE: src/pages/AboutPage.tsx",
      "export default function About() { return <main />; }",
      "// FILE: src/pages/NotFoundPage.tsx",
      "export default function NotFound() { return <main />; }",
    ].join("\n");

    expect(validatePlannedFiles(source, plan)).toContain("missing route registrations for: *");
  });

  it("passes website route validation when all planned paths are registered", () => {
    const plan = {
      fileBlueprint: [{ path: "src/App.tsx" }, { path: "src/styles.css" }],
      specification: { pages: [{ path: "/" }, { path: "/about" }, { path: "*" }] },
    };
    const source = [
      "// FILE: src/App.tsx",
      'export default function App() { return <><Route path="/"/><Route path="/about"/><Route path="*"/></>; }',
      "// FILE: src/styles.css",
      "body {}",
    ].join("\n");

    expect(validatePlannedFiles(source, plan)).toBeNull();
  });

  it("rejects an empty implementation file blueprint", () => {
    expect(validatePlannedFiles("", { fileBlueprint: [] })).toContain(
      "no project file blueprint",
    );
  });
  it("preserves provider output budgets for per-file generation", () => {
    expect(outputTokenBudget("groq", 100)).toBe(4000);
    expect(outputTokenBudget("groq", 9000)).toBe(4500);
    expect(outputTokenBudget("nvidia", 9000)).toBe(4500);
  });

  it("classifies Groq token-limit HTTP 413 responses as rate limited", () => {
    expect(providerErrorCode(413, "provider_code=rate_limit_exceeded provider_type=tokens"))
      .toBe("RATE_LIMITED");
  });

  it("does not classify unrelated HTTP 413 responses as rate limited", () => {
    expect(providerErrorCode(413, "provider_code=bad_request provider_type=tokens"))
      .toBe("REQUEST_REJECTED");
  });

  it("returns existing generated code with the incremental review skip metadata", () => {
    expect(incrementalReviewResponse("generated source")).toEqual({
      code: "generated source",
      mode: "review",
      reviewSkipped: true,
      reviewReason: "incremental_edit_token_saving",
    });
  });

  it("splits long requirements without dropping text", () => {
      const prompt = "First requirement. ".repeat(20) + "\n\nSecond requirement. ".repeat(20);
      const chunks = splitPromptIntoChunks(prompt, 100);
      expect(chunks.length).toBeGreaterThan(1);
      expect(chunks.join(" ")).toContain("First requirement.");
      expect(chunks.join(" ")).toContain("Second requirement.");
    });

  it("merges generated files over untouched existing files", () => {
      const original = "// FILE: src/App.tsx\nold app\n\n// FILE: src/Keep.tsx\nkeep me";
      const generated = "// FILE: src/App.tsx\nnew app";
      expect(mergeProjectFiles(original, generated)).toContain("// FILE: src/Keep.tsx\nkeep me");
      expect(mergeProjectFiles(original, generated)).toContain("// FILE: src/App.tsx\nnew app");
    });

  it("maps provider-specific output token parameters", () => {
      const body = { messages: [], max_completion_tokens: 1234 };
      expect(providerRequestBody("nvidia", body)).toMatchObject({ max_tokens: 1234 });
      const nvidiaBody = providerRequestBody("nvidia", body);
      expect(nvidiaBody).toMatchObject({ max_tokens: 1234, stream: false });
      expect(nvidiaBody).not.toHaveProperty("max_completion_tokens");
      expect(nvidiaBody).not.toHaveProperty("chat_template");
      expect(providerRequestBody("gemini", body)).toMatchObject({ generationConfig: { maxOutputTokens: 1234 } });
  });

  it("sends Groq requests through the OpenAI-compatible gateway shape", () => {
    const body = { messages: [], max_completion_tokens: 1234, reasoning_effort: "low", include_reasoning: false };
    const groqBody = providerRequestBody("groq", body);
    expect(groqBody).toMatchObject({ max_completion_tokens: 1234, stream: false, include_reasoning: false });
  });

  it("fails over only across the three active providers", () => {
    expect(providerFallbackOrder({ groqKey: "groq", nvidiaKey: "nvidia", geminiKey: "gemini" }, "groq"))
      .toEqual(["groq", "nvidia", "gemini"]);
    expect(providerFallbackOrder({ groqKey: "groq", nvidiaKey: "nvidia" }, "nvidia"))
      .toEqual(["nvidia", "groq"]);
  });

  it("keeps a successful primary result without calling fallback", async () => {
    const calls: string[] = [];
    const result = await executeProviderFailover({ groqKey: "groq", nvidiaKey: "nvidia" }, "groq", async (provider) => {
      calls.push(provider);
      return "generated";
    });
    expect(result).toEqual({ provider: "groq", value: "generated" });
    expect(calls).toEqual(["groq"]);
  });

  it("falls back once for timeout and rate-limit failures", async () => {
    for (const error of [new Error("Groq 504 [TIMEOUT]"), new Error("Groq 429 [RATE_LIMITED]")]) {
      const calls: string[] = [];
      const result = await executeProviderFailover({ groqKey: "groq", nvidiaKey: "nvidia" }, "groq", async (provider) => {
        calls.push(provider);
        if (provider === "groq") throw error;
        return "fallback output";
      });
      expect(result).toEqual({ provider: "nvidia", value: "fallback output" });
      expect(calls).toEqual(["groq", "nvidia"]);
    }
  });

  it("reports both transient provider failures and never retries a provider", async () => {
    const calls: string[] = [];
    await expect(executeProviderFailover({ groqKey: "groq", nvidiaKey: "nvidia" }, "groq", async (provider) => {
      calls.push(provider);
      throw new Error(`${provider} 503 temporarily unavailable`);
    })).rejects.toThrow(/Groq.*NVIDIA/);
    expect(calls).toEqual(["groq", "nvidia"]);
  });

  it("fails over when a provider rejects its request and reports every failure", async () => {
    const calls: string[] = [];
    await expect(executeProviderFailover({ groqKey: "groq", nvidiaKey: "nvidia" }, "groq", async (provider) => {
      calls.push(provider);
      throw new Error(`${provider} 400 [REQUEST_REJECTED]`);
    })).rejects.toThrow(/Groq.*NVIDIA.*400/);
    expect(calls).toEqual(["groq", "nvidia"]);
    expect(isProviderUnavailable(new Error("Groq 400 [REQUEST_REJECTED]"))).toBe(true);
  });

  it("includes a sanitized provider error reason without exposing the API key", () => {
    const apiKey = "nvapi-secret-value-123456789";
    const metadata = providerErrorMetadata(JSON.stringify({
      error: { message: `Unknown request field. ${apiKey}`, type: "Bad Request", param: "chat_template" },
      code: "invalid_request",
    }), apiKey);
    expect(metadata).toContain("provider_param=chat_template");
    expect(metadata).toContain("provider_message=Unknown request field. [REDACTED]");
    expect(metadata).not.toContain(apiKey);
  });

  it("tries only the configured active providers during fallback", () => {
    expect(providerFallbackOrder({ groqKey: "groq", nvidiaKey: "nvidia", geminiKey: "gemini" }, "groq"))
      .toEqual(["groq", "nvidia", "gemini"]);
  });
it("reads and sanitizes NVIDIA-style provider error details", () => {
  const metadata = providerErrorMetadata(JSON.stringify({
    type: "about:blank",
    title: "Gone",
    status: 410,
    detail: "The requested model endpoint is no longer available",
  }));

  expect(metadata).toContain("provider_message=The requested model endpoint is no longer available");
  expect(metadata).toContain("response_keys=type,title,status,detail");
});
  it("includes relative import dependencies in large-project context", () => {
    const files = [
      "// FILE: src/App.tsx\nimport Shell from './components/Shell';\nexport default Shell;",
      "// FILE: src/components/Shell.tsx\nimport { format } from '../lib/format';\nexport default function Shell() { return format(); }",
      "// FILE: src/lib/format.ts\nexport function format() { return 'ok'; }",
      "// FILE: src/pages/Unrelated.tsx\nexport default function Unrelated() { return null; }",
      "// FILE: src/pages/Another.tsx\nexport default function Another() { return null; }",
      "// FILE: src/data/one.ts\nexport const one = 1;",
      "// FILE: src/data/two.ts\nexport const two = 2;",
      "// FILE: src/data/three.ts\nexport const three = 3;",
      "// FILE: src/data/four.ts\nexport const four = 4;",
    ].join("\n\n");
    const context = relevantProjectSource(files, "understand the app shell");
    expect(context).toContain("src/components/Shell.tsx");
    expect(context).toContain("src/lib/format.ts");
    expect(context).not.toContain("src/pages/Unrelated.tsx");
  });
});
