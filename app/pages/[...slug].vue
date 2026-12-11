<script setup lang="ts">
import { ContentRedirectError } from '@b10cks/client'

const route = useRoute()
const slug = Array.isArray(route.params.slug)
  ? route.params.slug.join('/')
  : route.params.slug || 'home'

const version = useB10cksVersion()

const { useContent } = useB10cksApi()
// `forRoute` answers what the CMS says about this slug before we see it: a
// redirect navigates to its target, and a missing entry on a client-side
// navigation loads the path from the server, which knows the other redirects.
const { data: content, error } = await useContent(slug, { vid: version.value }, { forRoute: true })

/**
 * Every error thrown from here is `fatal` in the browser: on a client-side
 * navigation a non-fatal one is swallowed and the visitor is left with a blank
 * page under the new URL.
 *
 * A 404 on a client-side navigation (a folder, an empty entry) is loaded from
 * the server instead, because only the server knows the CMS redirects
 * (server/middleware/redirects.ts): the visitor gets the redirect if there is
 * one, else the error page with a real 404 status.
 *
 * On the server `fatal` changes nothing about the response, it only makes
 * nitro log the error with its stack trace. A 4xx is an expected answer
 * (scanner probes, stale links), so only a 5xx is logged.
 */
async function fail(error: { statusCode: number; statusMessage: string }): Promise<never> {
  if (import.meta.client && error.statusCode === 404 && !useNuxtApp().isHydrating) {
    window.location.replace(route.fullPath)
    // Holds the navigation until the browser has left the page.
    await new Promise(() => {})
  }
  throw createError({ ...error, fatal: import.meta.client || error.statusCode >= 500 })
}

if (error.value) {
  // In the browser the redirect has already navigated away: hold this page.
  // On the server the response is the redirect whatever renders after it.
  if (import.meta.client && error.value.cause instanceof ContentRedirectError) {
    await new Promise(() => {})
  }
  const status = isNuxtError(error.value) ? error.value.statusCode : undefined
  if (status === 404) {
    await fail({ statusCode: 404, statusMessage: 'Not Found' })
  }
  // Only a confirmed miss is a 404: an outage must not get pages deindexed. The
  // fixed message keeps the details of the failed request out of the response.
  console.error(`[cms] Loading "${slug}" failed with status ${status}`)
  await fail({ statusCode: 503, statusMessage: 'Content Unavailable' })
}

// A folder only groups entries, it has no page of its own.
if (!content.value || content.value.block === 'folder') {
  await fail({ statusCode: 404, statusMessage: 'Not Found' })
}

usePageCacheControl(content.value)

// Live-updates while editing in the b10cks editor; outside preview mode it
// simply tracks the fetched entry.
const block = usePreviewContent(() => toRootBlock(content.value) ?? { id: '', block: '' })

provide('content', content)

// The language this route asks for. Single-language while i18n is off; when
// you turn it on, use the active locale here and pass it to useContent as
// `language_iso`.
const language = useRuntimeConfig().public.defaultLanguage
const { isTranslated } = usePageAlternates(content, language)

// A fragment rendered as a page is thin content. It gets noindex rather than a
// 404 (the preview needs the route) or a robots.txt Disallow (a crawler that
// may not fetch the URL never sees the noindex and can still index it bare).
// An untranslated fallback is default-language content under another
// language's URL: reachable, but kept out of the index (and the sitemap).
// The high priority wins over the editor's robots value from the page block.
const isFragment = isFragmentSlug(slug)
useSeoMeta(
  {
    robots: () =>
      isFragment ? 'noindex, nofollow' : isTranslated.value ? undefined : 'noindex, follow',
  },
  { tagPriority: 'high' }
)
</script>

<template>
  <div>
    <B10cksComponent
      v-if="content"
      :block="block"
      :content="content"
    />
  </div>
</template>
