import { describe, expect, it } from "vitest";
import { createImplementationPlan } from "./implementationPlan";
import { normalizeWebsitePrompt, planWebsitePages } from "./pageArchitecture";

describe("website page planning", () => {
  it.each([
    ["school ki website bna do", ["/", "/about", "/programs", "/admissions", "/contact", "*"]],
    ["ek restaurant ki website chahiye", ["/", "/about", "/menu", "/contact", "*"]],
    ["meri dukaan ke liye website bnao", ["/", "/products", "/products/:slug", "*"]],
    ["isme about aur contact page bhi add kro", ["/", "/about", "/contact", "*"]],
    ["blog ki website bnao jisme article detail bhi ho", ["/", "/articles", "/articles/:slug", "*"]],
    ["single page portfolio bna do", ["/"]],
    ["ek restraunt sait banao", ["/", "/about", "/menu", "/contact", "*"]],
    ["school website create karo", ["/", "/about", "/programs", "/admissions", "/contact", "*"]],
    ["Make a one page portfolio website", ["/"]],
  ])("plans only relevant routes for: %s", (prompt, paths) => {
    const plan = planWebsitePages(prompt, [prompt], "content website");
    expect(plan.map((page) => page.path)).toEqual(paths);
    expect(plan.map((page) => page.path)).not.toContain("/login");
    expect(plan.map((page) => page.path)).not.toContain("/checkout");
  });

  it("normalizes common informal Hindi and spelling variants before planning", () => {
    expect(normalizeWebsitePrompt("meri dukaan ke liye website bnao")).toContain("shop website");
    expect(normalizeWebsitePrompt("restraunt sait banao")).toContain("restaurant website");
    expect(normalizeWebsitePrompt("about aur contact page bhi add kro")).toContain("about and contact page also add");
  });

  it("keeps a single-page portfolio small and page-specific", () => {
    const { implementationPlan } = createImplementationPlan({ prompt: "single page portfolio bna do" });
    expect(implementationPlan.specification.pages.map((page) => page.path)).toEqual(["/"]);
    expect(implementationPlan.fileBlueprint.map((file) => file.path)).toEqual(["src/App.tsx", "src/styles.css"]);
  });

  it("plans distinct page files for multipage sites, including the home and not-found routes", () => {
    const { implementationPlan } = createImplementationPlan({ prompt: "Build a bookstore website with products and product details." });
    expect(implementationPlan.fileBlueprint.map((file) => file.path)).toEqual(expect.arrayContaining([
      "src/pages/HomePage.tsx",
      "src/pages/ProductsPage.tsx",
      "src/pages/ProductDetailPage.tsx",
      "src/pages/NotFoundPage.tsx",
      "src/components/SiteHeader.tsx",
      "src/components/SiteFooter.tsx",
    ]));
    expect(implementationPlan.specification.pages.find((page) => page.path === "/products")?.sections).toContain("product-grid");
    expect(implementationPlan.specification.pages.find((page) => page.path === "/products/:slug")?.sections).toContain("product-detail");
    expect(implementationPlan.specification.pages.find((page) => page.path === "/products/:slug")?.componentName).toBe("ProductDetailPage");
  });
});
