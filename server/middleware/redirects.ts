import { withRequestQuery } from '@b10cks/client'
import type { H3Event } from 'h3'

/**
 * CMS redirects, applied on the server so the first hit gets a real, cacheable
 * 301 instead of a client-side navigation after the page has already rendered.
 *
 * The list comes from `resolveB10cksRedirect`, which keeps it per server
 * instance for `b10cks.redirects.maxAge` and never puts it into a page payload.
 * The module's own middleware answers the same list without locales; this one
 * runs first and adds what it lacks: sources stored without a locale, targets
 * in the request's locale, and one hop through a chain.
 *
 * The app must not fetch the list: `useRedirects` in a route middleware or
 * component puts every redirect of the space into each page's payload.
 * `app/middleware/redirects.global.ts` holds the static redirect map.
 */

/**
 * Follows a redirect to the end of its chain, so a visitor takes one hop
 * (`a → b → c` becomes `a → c`). A chain that runs into a cycle is no redirect.
 */
async function resolveChain(path: string, event: H3Event) {
  const redirect = await resolveB10cksRedirect(path, event)
  if (!redirect) return

  const seen = new Set([path])
  let target = redirect.target
  let next = await resolveB10cksRedirect(target, event)
  while (next) {
    if (seen.has(target)) return
    seen.add(target)
    target = next.target
    next = await resolveB10cksRedirect(target, event)
  }

  return { ...redirect, target }
}

export default defineEventHandler(async (event) => {
  const url = getRequestURL(event)
  const path = url.pathname

  // Assets, API and Nuxt internals are never redirect sources. A dot in the
  // last segment is the cheap test for "this is a file, not a page".
  if (
    path.startsWith('/api/') ||
    path.startsWith('/_nuxt/') ||
    path.startsWith('/__nuxt') ||
    path.includes('.')
  ) {
    return
  }

  // Preview must never redirect: an editor opening a draft of a page that also
  // has a redirect would be bounced away from the page they are editing.
  if (url.searchParams.has('b10cks_vid')) {
    return
  }

  const settings = localeSettings(useRuntimeConfig(event).public)
  const redirect = await findRedirect((source) => resolveChain(source, event), path, settings)
  if (redirect) {
    // The query string travels along (campaign parameters, `?drawer=`).
    return sendRedirect(
      event,
      withRequestQuery(redirect.target, url.search),
      redirect.status_code || 301
    )
  }
})
