/**
 * Central brand configuration. One place to change the product name, parent
 * attribution and logos, so nothing is hardcoded across the screens.
 *
 * Overridable at build time via Vite env (VITE_PRODUCT_NAME, etc.) so the same
 * codebase can be white-labelled without edits.
 */
export const brand = {
  /** Product name, compact (no space) and as shown on the logo. */
  name: import.meta.env.VITE_PRODUCT_NAME ?? 'HeyMe',
  nameSpaced: import.meta.env.VITE_PRODUCT_NAME_SPACED ?? 'Hey Me',

  /** Parent company + how the product is attributed. */
  parent: import.meta.env.VITE_PARENT_NAME ?? 'ITADAKI',
  // NOTE: confirm the exact parent wording — "ITADAKI 17" (matches itadaki17.tech)
  // vs "ITADAKI 7" vs plain "ITADAKI". Set via VITE_ATTRIBUTION to lock it.
  attribution: import.meta.env.VITE_ATTRIBUTION ?? 'An ITADAKI product',

  website: import.meta.env.VITE_PARENT_URL ?? 'https://www.itadaki17.tech',

  /** Public source repository (MIT-licensed). */
  repo: import.meta.env.VITE_REPO_URL ?? 'https://github.com/Vann781/heyme',

  /** Logo lockup (icon + wordmark). Lives in /public/brand. */
  logo: '/brand/heyme-logo.png',
  /** Parent-company logo (ITADAKI 17 wordmark). */
  parentLogo: import.meta.env.VITE_PARENT_LOGO ?? '/brand/itadaki-logo.png',

  tagline: import.meta.env.VITE_TAGLINE ?? 'You were there. Find your moments.',
};
