export type PageTemplate = "home" | "page" | "listing" | "detail" | "product-grid" | "product-detail" | "not-found";
export type PageSection = "hero" | "features" | "content" | "product-grid" | "product-detail" | "article-list" | "article-detail" | "contact-form" | "pricing" | "gallery" | "faq";

export interface PlannedWebsitePage {
  id: string;
  name: string;
  path: string;
  template: PageTemplate;
  purpose: string;
  source: "explicit" | "inferred" | "existing";
  sections: PageSection[];
  requirementIds: string[];
  componentName?: string;
  filePath?: string;
}

type PageDefinition = { id: string; name: string; path: string; pattern: RegExp; template?: PageTemplate };

const EXPLICIT_PAGES: PageDefinition[] = [
  { id: "about", name: "About", path: "/about", pattern: /\babout(?:\s+us)?\s+page\b|\babout us\b|\babout\s+and\s+contact\s+page\b/i },
  { id: "services", name: "Services", path: "/services", pattern: /\bservices?(?:\s+page)?\b/i },
  { id: "products", name: "Products", path: "/products", pattern: /\b(?:products?|catalog(?:ue)?|shop|store)\s+page\b|\bproduct listing\b/i, template: "product-grid" },
  { id: "product-detail", name: "Product Details", path: "/products/:slug", pattern: /\bproduct\s+details?(?:\s+page)?\b|\bindividual product(?:\s+page)?\b/i, template: "product-detail" },
  { id: "cart", name: "Cart", path: "/cart", pattern: /\bcart(?:\s+page)?\b/i },
  { id: "checkout", name: "Checkout", path: "/checkout", pattern: /\bcheckout(?:\s+page)?\b/i },
  { id: "blog", name: "Articles", path: "/articles", pattern: /\b(?:blog|news|articles?)\s+page\b|\b(?:blog|news)\s+listing\b/i, template: "listing" },
  { id: "article-detail", name: "Article Details", path: "/articles/:slug", pattern: /\b(?:article|blog post|news story)\s+details?(?:\s+page)?\b|\bsingle\s+(?:article|post)\s+page\b/i, template: "detail" },
  { id: "projects", name: "Projects", path: "/projects", pattern: /\bprojects?\s+page\b|\bwork page\b/i, template: "listing" },
  { id: "pricing", name: "Pricing", path: "/pricing", pattern: /\bpricing(?:\s+page)?\b|\bplans page\b/i },
  { id: "faq", name: "FAQ", path: "/faq", pattern: /\b(?:faq|frequently asked questions)(?:\s+page)?\b/i },
  { id: "login", name: "Sign In", path: "/login", pattern: /\b(?:login|log in|sign in)(?:\s+page)?\b/i },
  { id: "register", name: "Create Account", path: "/register", pattern: /\b(?:register|registration|sign up)(?:\s+page)?\b/i },
  { id: "dashboard", name: "Dashboard", path: "/dashboard", pattern: /\b(?:user |admin |student |teacher )?dashboard(?:\s+page)?\b/i },
  { id: "programs", name: "Programs", path: "/programs", pattern: /\b(?:school )?programs?(?:\s+page)?\b/i },
  { id: "admissions", name: "Admissions", path: "/admissions", pattern: /\badmissions?(?:\s+page)?\b/i },
  { id: "menu", name: "Menu", path: "/menu", pattern: /\bmenu(?:\s+page)?\b/i },
  { id: "contact", name: "Contact", path: "/contact", pattern: /\bcontact(?:\s+us)?\s+page\b|\bcontact us\b|\babout\s+and\s+contact\s+page\b/i },
];

/** Normalize common Roman Hindi and spelling variants while keeping meaning words intact. */
export function normalizeWebsitePrompt(prompt: string): string {
  return prompt
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(?:duk[āa]n|dukan|dukaan)\b/g, "shop")
    .replace(/\bvidyalaya\b/g, "school")
    .replace(/\b(?:restorant|restraunt|restaurante)\b/g, "restaurant")
    .replace(/\b(?:sait|websiet|websight)\b/g, "website")
    .replace(/\b(single|one)\s+page\b/g, "$1-page")
    .replace(/\b(?:bnao|banao|bna|bana|banado|banaye|banaen)\s*(?:do|dijiye|de)?\b/g, "build")
    .replace(/\b(?:chahiye|chaheye)\b/g, "please build")
    .replace(/\b(?:add|jod|jodo|jodna|lagao|laga)\s*(?:kro|karo|krdo|kar do|do)?\b/g, "add")
    .replace(/\b(?:aur|or)\b/g, "and")
    .replace(/\bbhi\b/g, "also")
    .replace(/\b(school|restaurant|shop|blog|portfolio|agency)\s+(?:ki|ka|ke)\s+website\b/g, "$1 website")
    .replace(/\b(?:my|meri|mere)\s+(shop|restaurant|school)\s+(?:for|ke liye)\s+(?:a\s+)?website\b/g, "$1 website")
    .replace(/\s+/g, " ")
    .trim();
}

function pascalFromId(id: string): string {
  return id.split(/[^a-z0-9]+/i).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join("") || "Main";
}

function pageFile(id: string): string { return `src/pages/${pascalFromId(id)}Page.tsx`; }

function isWebsite(prompt: string, category: string): boolean {
  return /\b(website|web site|webpage|web page|landing page|portfolio|blog|news site|online (?:book)?store|bookstore|e[- ]commerce|restaurant site|school site|business site|agency site|marketing site)\b/i.test(prompt)
    || /content website|website|storefront|ecommerce/i.test(category);
}

function inferredPages(prompt: string): PageDefinition[] {
  const pages: PageDefinition[] = [];
  const add = (id: string) => {
    const page = EXPLICIT_PAGES.find((item) => item.id === id);
    if (page && !pages.some((item) => item.id === id)) pages.push(page);
  };
  if (/\b(bookstore|e[- ]commerce|ecommerce|online (?:book)?store|online shop|shop website|store website)\b/.test(prompt)) {
    add("products"); add("product-detail");
  } else if (/\b(blog|news website|news site)\b/.test(prompt)) {
    add("blog"); add("article-detail");
  } else if (/\bschool website\b/.test(prompt)) {
    add("about"); add("programs"); add("admissions"); add("contact");
  } else if (/\b(business website|agency website|restaurant website)\b/.test(prompt)) {
    add("about");
    if (/\brestaurant\b/.test(prompt)) add("menu"); else add("services");
    add("contact");
  } else if (/\bsaas marketing website\b/.test(prompt)) {
    add("services"); add("pricing");
  }
  if (/\b(cart|shopping cart)\b/.test(prompt)) add("cart");
  if (/\bcheckout\b/.test(prompt)) add("checkout");
  return pages;
}

function sectionsForPage(pageId: string, prompt: string): PageSection[] {
  const sections: PageSection[] = [];
  if (pageId === "home") sections.push("hero");
  if (pageId === "products") sections.push("product-grid");
  if (pageId === "product-detail") sections.push("product-detail");
  if (pageId === "blog") sections.push("article-list");
  if (pageId === "article-detail") sections.push("article-detail");
  if (pageId === "contact" || /\b(contact form|contact workflow)\b/.test(prompt)) sections.push("contact-form");
  if (pageId === "pricing" || /\b(pricing|plans|subscription tiers)\b/.test(prompt)) sections.push("pricing");
  if (/\b(gallery|portfolio|photos|image gallery)\b/.test(prompt) && (pageId === "home" || pageId === "projects")) sections.push("gallery");
  if (/\b(faq|frequently asked questions)\b/.test(prompt) && (pageId === "home" || pageId === "faq")) sections.push("faq");
  if (pageId === "services" || pageId === "programs") sections.push("features");
  if (!sections.length) sections.push("content");
  return sections;
}

function pageFromDefinition(page: PageDefinition, source: PlannedWebsitePage["source"], prompt: string, requirements: string[]): PlannedWebsitePage {
  const template = page.template ?? (page.id === "home" ? "home" : "page");
  const purpose = page.id === "product-detail"
    ? "Show the selected product's distinct details and relevant purchase action."
    : page.id === "article-detail"
      ? "Show the selected article with its own content and navigation back to the listing."
      : page.id === "not-found"
        ? "Explain that the requested route does not exist and link back to a valid page."
        : `Show the requested ${page.name.toLowerCase()} content and interactions.`;
  const requirementIds = requirements.flatMap((requirement, index) => {
    const relevant = page.id === "home"
      ? index === 0 || /home|hero|brand|primary|main/i.test(requirement)
      : new RegExp(`${page.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|${page.id.replace(/-/g, "[ -]?")}`, "i").test(requirement);
    return relevant ? [`REQ-${index + 1}`] : [];
  });
  return {
    id: page.id, name: page.name, path: page.path, template, purpose, source,
    sections: sectionsForPage(page.id, prompt), requirementIds,
    componentName: `${pascalFromId(page.id)}Page`, filePath: pageFile(page.id),
  };
}

/** Derive a bounded route/template plan from a website prompt without inventing unrelated pages. */
export function planWebsitePages(prompt: string, requirements: string[], category: string): PlannedWebsitePage[] {
  const text = normalizeWebsitePrompt(prompt);
  if (!isWebsite(text, category)) return [];
  const singlePage = /\b(single-page|one-page|landing page only)\b/.test(text);
  const selected = new Map<string, { page: PageDefinition; source: "explicit" | "inferred" }>();
  if (!singlePage) {
    for (const page of EXPLICIT_PAGES) if (page.pattern.test(text)) selected.set(page.id, { page, source: "explicit" });
    for (const page of inferredPages(text)) if (!selected.has(page.id)) selected.set(page.id, { page, source: "inferred" });
  }
  const hasHome = /\b(home(?:page)?|landing page|homepage)\b/i.test(text);
  const home: PageDefinition = { id: "home", name: "Home", path: "/", pattern: /$^/, template: "home" };
  const ordered = [...selected.values()].sort((a, b) => EXPLICIT_PAGES.indexOf(a.page) - EXPLICIT_PAGES.indexOf(b.page));
  const pages: PlannedWebsitePage[] = [
    pageFromDefinition(home, hasHome ? "explicit" : "inferred", text, requirements),
    ...ordered.map(({ page, source }) => pageFromDefinition(page, source, text, requirements)),
  ].slice(0, 8);
  if (pages.length > 1) {
    pages.push({ ...pageFromDefinition({ id: "not-found", name: "Not Found", path: "*", pattern: /$^/, template: "not-found" }, "inferred", text, requirements), requirementIds: [] });
  }
  return pages;
}

function parseFileMarkers(source: string): Map<string, string> {
  const markers = [...source.matchAll(/^\s*\/\/\s*FILE:\s*([^\n]+)\s*$/gm)].slice(0, 200);
  const files = new Map<string, string>();
  for (let index = 0; index < markers.length; index++) {
    const marker = markers[index];
    const start = marker.index! + marker[0].length;
    const end = markers[index + 1]?.index ?? source.length;
    files.set(marker[1].trim(), source.slice(start, end));
  }
  return files;
}

function resolveImportedFile(fromPath: string, specifier: string, files: Map<string, string>): string | undefined {
  let target = specifier.startsWith("@/") ? `src/${specifier.slice(2)}` : `${fromPath.slice(0, fromPath.lastIndexOf("/") + 1)}${specifier}`;
  const parts: string[] = [];
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop(); else parts.push(part);
  }
  target = parts.join("/").replace(/\.(tsx?|jsx?)$/, "");
  return [target, ...[".tsx", ".ts", ".jsx", ".js"].map((extension) => target + extension)]
    .find((path) => files.has(path));
}

function existingRoutePages(existingCode: string, prompt: string): PlannedWebsitePage[] {
  const files = parseFileMarkers(existingCode);
  const appPath = ["src/App.tsx", "src/App.jsx", "src/routes.tsx", "src/routes.jsx", "src/router.tsx"].find((path) => files.has(path));
  if (!appPath) return [];
  const app = files.get(appPath) ?? "";
  const imports = new Map<string, string>();
  for (const match of app.matchAll(/import\s+(?:type\s+)?([\w$]+)\s+from\s*["']([^"']+)["']/g)) {
    const resolved = resolveImportedFile(appPath, match[2], files);
    if (resolved) imports.set(match[1], resolved);
  }
  const definitions = new Map(EXPLICIT_PAGES.map((page) => [page.path, page]));
  const pages: PlannedWebsitePage[] = [];
  for (const routeMatch of app.matchAll(/<Route\b([^>]*)>/gs)) {
    const attrs = routeMatch[1];
    const routePath = attrs.match(/\bpath\s*=\s*["']([^"']+)["']/)?.[1];
    if (routePath === undefined || pages.some((page) => page.path === routePath)) continue;
    const componentName = attrs.match(/\belement\s*=\s*\{\s*<([\w$]+)/)?.[1]
      ?? attrs.match(/\bcomponent\s*=\s*\{\s*([\w$]+)/)?.[1];
    const filePath = componentName ? imports.get(componentName) : undefined;
    const definition = definitions.get(routePath) ?? {
      id: routePath === "*" ? "not-found" : routePath.split("/").filter(Boolean).join("-").replace(/:[^/]+/g, "detail") || "home",
      name: routePath === "*" ? "Not Found" : routePath.split("/").filter(Boolean).map(pascalFromId).join(" ") || "Home",
      path: routePath, pattern: /$^/,
      template: routePath === "*" ? "not-found" as const : /:/.test(routePath) ? "detail" as const : routePath === "/" ? "home" as const : "page" as const,
    } satisfies PageDefinition;
    pages.push({
      ...pageFromDefinition(definition, "existing", prompt, []),
      ...(componentName ? { componentName } : {}),
      ...(filePath ? { filePath } : {}),
    });
  }
  return pages;
}

/** Preserve an existing route table and add only page routes named by the latest request. */
export function planExistingWebsitePages(prompt: string, requirements: string[], existingCode: string): PlannedWebsitePage[] {
  const normalized = normalizeWebsitePrompt(prompt);
  const existing = existingRoutePages(existingCode, normalized);
  if (!existing.length) return [];
  const byPath = new Map(existing.map((page) => [page.path, page]));
  for (const definition of EXPLICIT_PAGES) {
    if (!definition.pattern.test(normalized) || byPath.has(definition.path)) continue;
    const keyword = definition.id.replace(/-/g, "\\s+");
    const negated = new RegExp(`\\b(?:do not|don't|dont|never|without|skip|remove|avoid)\\s+(?:add|create|build|include)?\\s*(?:the\\s+)?(?:${keyword}|${definition.name.toLowerCase().replace(/ /g, "\\s+")})\\b`, "i").test(normalized);
    if (negated) continue;
    const explicitlyNamedPage = /\b(page|route|screen)\b/i.test(normalized)
      && new RegExp(`${definition.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|${definition.id.replace(/-/g, "[ -]?")}`, "i").test(normalized);
    if (!explicitlyNamedPage) continue;
    byPath.set(definition.path, pageFromDefinition(definition, "explicit", normalized, requirements));
  }
  return [...byPath.values()].slice(0, 24);
}

export function websitePageFilePath(page: PlannedWebsitePage): string {
  return page.filePath ?? pageFile(page.id);
}
