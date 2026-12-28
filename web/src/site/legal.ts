// The pages about the site, each at an address of its own (the server serves the page for them, signed in or not: tracker/server.py `LEGAL_PATHS`).
export const LEGAL_PAGES = ["about", "privacy", "terms", "credits"] as const;
export type LegalPage = (typeof LEGAL_PAGES)[number];

export const legalPageFor = (pathname: string): LegalPage | null => LEGAL_PAGES.find((page) => pathname.replace(/\/+$/, "") === `/${page}`) ?? null;

export const LEGAL_TITLES: Record<LegalPage, string> = { about: "About", privacy: "Privacy", terms: "Terms", credits: "Credits" };

/** When the words on these pages last changed. Change it with them. */
export const LEGAL_UPDATED = "28 December 2026";
