export type PageTemplate = "home" | "page" | "listing" | "detail" | "product-grid" | "product-detail" | "not-found";
export type PageSection = "hero" | "features" | "content" | "product-grid" | "article-list" | "contact-form" | "pricing" | "gallery" | "faq";

export interface PlannedWebsitePage {
  id: string;
  name: string;
  path: string;
  template: PageTemplate;
  purpose: string;
  source: "explicit" | "inferred";
  sections: PageSection[];
  requirementIds: string[];
}

const EXPLICIT_PAGES: Array<{ id: string; name: string; path: string; pattern: RegExp; template?: PageTemplate }> = [
  { id: "about", name: "About", path: "/about", pattern: /\babout(?: us)? page\b|\babout us\b/i },
  { id: "services", name: "Services", path: "/services", pattern: /\bservices?(?: page)?\b/i },
  { id: "products", name: "Products", path: "/products", pattern: /\b(products?|catalog(?:ue)?|shop|store) page\b|\bproduct listing\b/i, template: "product-grid" },
  { id: "product-detail", name: "Product Details", path: "/products/:slug", pattern: /\bproduct details?(?: page)?\b|\bindividual product(?: page)?\b/i, template: "product-detail" },
  { id: "cart", name: "Cart", path: "/cart", pattern: /\bcart(?: page)?\b/i },
  { id: "checkout", name: "Checkout", path: "/checkout", pattern: /\bcheckout(?: page)?\b/i },
  { id: "blog", name: "Articles", path: "/articles", pattern: /\b(blog|news|articles?) page\b|\b(blog|news) listing\b/i, template: "listing" },
  { id: "article-detail", name: "Article Details", path: "/articles/:slug", pattern: /\b(article|blog post|news story) details?(?: page)?\b|\bsingle (?:article|post) page\b/i, template: "detail" },
  { id: "projects", name: "Projects", path: "/projects", pattern: /\bprojects? page\b|\bwork page\b/i, template: "listing" },
  { id: "pricing", name: "Pricing", path: "/pricing", pattern: /\bpricing(?: page)?\b|\bplans page\b/i },
  { id: "faq", name: "FAQ", path: "/faq", pattern: /\b(?:faq|frequently asked questions)(?: page)?\b/i },
  { id: "login", name: "Sign In", path: "/login", pattern: /\b(?:login|log in|sign in)(?: page)?\b/i },
  { id: "register", name: "Create Account", path: "/register", pattern: /\b(?:register|registration|sign up)(?: page)?\b/i },
  { id: "dashboard", name: "Dashboard", path: "/dashboard", pattern: /\b(?:user |admin |student |teacher )?dashboard(?: page)?\b/i },
  { id: "programs", name: "Programs", path: "/programs", pattern: /\b(?:school )?programs?(?: page)?\b/i },
  { id: "admissions", name: "Admissions", path: "/admissions", pattern: /\badmissions?(?: page)?\b/i },
  { id: "menu", name: "Menu", path: "/menu", pattern: /\bmenu(?: page)?\b/i },
  { id: "contact", name: "Contact", path: "/contact", pattern: /\bcontact(?: us)? page\b|\bcontact us\b/i },
];

function isWebsite(prompt: string, category: string): boolean {
  return /\b(website|web site|webpage|web page|landing page|portfolio|blog|news site|online (?:book)?store|bookstore|e[- ]commerce|restaurant site|school site|business site|agency site|marketing site)\b/i.test(prompt)
    || /content website|website|storefront|ecommerce/i.test(category);
}

function inferredPages(prompt: string): typeof EXPLICIT_PAGES {
  const text = prompt.toLowerCase();
  const pages: typeof EXPLICIT_PAGES = [];
  const add = (id: string) => {
    const page = EXPLICIT_PAGES.find((item) => item.id === id);
    if (page && !pages.some((item) => item.id === id)) pages.push(page);
  };
  if (/\b(bookstore|e[- ]commerce|ecommerce|online (?:book)?store|online shop|shop website|store website)\b/.test(text)) {
    add("products");
    add("product-detail");
  } else if (/\b(blog|news website|news site)\b/.test(text)) {
    add("blog");
    add("article-detail");
  } else if (/\bschool website\b/.test(text)) {
    add("about");
    add("programs");
    add("admissions");
    add("contact");
  } else if (/\b(business website|agency website|restaurant website)\b/.test(text)) {
    add("about");
    if (!/\brestaurant\b/.test(text)) add("services");
    if (/\brestaurant\b/.test(text)) add("menu");
    add("contact");
  } else if (/\bsaas marketing website\b/.test(text)) {
    add("services");
    add("pricing");
  }
  if (/\b(cart|shopping cart)\b/.test(text)) add("cart");
  if (/\bcheckout\b/.test(text)) add("checkout");
  return pages;
}

function sectionsForPage(pageId: string, prompt: string): PageSection[] {
  const text = prompt.toLowerCase();
  const sections: PageSection[] = [];
  if (pageId === "home") sections.push("hero");
  if (pageId === "products" || pageId === "product-detail") sections.push("product-grid");
  if (pageId === "blog" || pageId === "article-detail") sections.push("article-list");
  if (pageId === "contact" || /\b(contact form|contact workflow)\b/.test(text)) sections.push("contact-form");
  if (pageId === "pricing" || /\b(pricing|plans|subscription tiers)\b/.test(text)) sections.push("pricing");
  if (/\b(gallery|portfolio|photos|image gallery)\b/.test(text) && (pageId === "home" || pageId === "projects")) sections.push("gallery");
  if (/\b(faq|frequently asked questions)\b/.test(text) && (pageId === "home" || pageId === "faq")) sections.push("faq");
  if (pageId === "services" || pageId === "programs") sections.push("features");
  if (!sections.length) sections.push("content");
  return sections;
}

/** Derive a small route/template plan from a website prompt without adding unrelated pages. */
export function planWebsitePages(prompt: string, requirements: string[], category: string): PlannedWebsitePage[] {
  if (!isWebsite(prompt, category)) return [];
  const normalized = prompt.toLowerCase();
  const singlePage = /\b(single[- ]page|one[- ]page|landing page only)\b/.test(normalized);
  const selected = new Map<string, { page: typeof EXPLICIT_PAGES[number]; source: "explicit" | "inferred" }>();
  if (!singlePage) {
    for (const page of EXPLICIT_PAGES) {
      if (page.pattern.test(prompt)) selected.set(page.id, { page, source: "explicit" });
    }
  }
  if (!singlePage) {
    for (const page of inferredPages(prompt)) {
      if (!selected.has(page.id)) selected.set(page.id, { page, source: "inferred" });
    }
  }

  const hasHome = /\b(home(?:page)?|landing page|homepage)\b/i.test(prompt);
  const home = { id: "home", name: "Home", path: "/", template: "home" as const, purpose: "Present the website's primary purpose and the most important requested action.", source: hasHome ? "explicit" as const : "inferred" as const };
  const orderedSelection = [...selected.values()].sort((a, b) => EXPLICIT_PAGES.indexOf(a.page) - EXPLICIT_PAGES.indexOf(b.page));
  const selectedPages = [home, ...orderedSelection.map(({ page, source }) => ({
    id: page.id,
    name: page.name,
    path: page.path,
    template: page.template ?? "page" as const,
    purpose: page.id === "product-detail" ? "Show the selected product's details and relevant purchase action." : page.id === "article-detail" ? "Show the selected article with its own content and navigation back to the listing." : `Show the requested ${page.name.toLowerCase()} content and interactions.`,
    source,
  }))].slice(0, 8);

  const reqIdsFor = (pageId: string, pageName: string) => requirements.flatMap((requirement, index) => {
    const relevant = pageId === "home"
      ? index === 0 || /home|hero|brand|primary|main/i.test(requirement)
      : new RegExp(`${pageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|${pageId.replace(/-/g, "[ -]?")}`, "i").test(requirement);
    return relevant ? [`REQ-${index + 1}`] : [];
  });

  const pages: PlannedWebsitePage[] = selectedPages.map((page) => ({
    ...page,
    sections: sectionsForPage(page.id, prompt),
    requirementIds: reqIdsFor(page.id, page.name),
  }));
  if (pages.length > 1) {
    pages.push({ id: "not-found", name: "Not Found", path: "*", template: "not-found", purpose: "Explain that the requested route does not exist and provide a route back to a real page.", source: "inferred", sections: ["content"], requirementIds: [] });
  }
  return pages;
}
