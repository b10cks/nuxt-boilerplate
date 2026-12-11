import type { RouteLocationRaw } from '#vue-router'
import type { B10cksLink } from '~/b10cks/types'

const PREVIEW_PARAMS = ['b10cks_rv', 'b10cks_vid']

export default function useB10cksLink() {
  const route = useRoute()
  const error = useError()
  const localize = useLocalizeHref()

  // The server renders no visitor's query into a link: the HTML is shared at the
  // CDN. Read the result in a computed or the template, so it updates on mount.
  const isMounted = ref(false)
  onMounted(() => {
    isMounted.value = true
  })
  const pageQuery = () =>
    isMounted.value
      ? route.query
      : Object.fromEntries(
          PREVIEW_PARAMS.filter((param) => param in route.query).map((param) => [
            param,
            route.query[param],
          ])
        )

  return (
    link: B10cksLink | undefined,
    params?: string
  ):
    | {
        to: string | RouteLocationRaw
        target?: string
      }
    | undefined => {
    if (!link) {
      return
    }

    if (link.type === 'email') {
      return link.email ? { to: `mailto:${link.email}` } : undefined
    }

    const target = ('target' in link && link.target) || '_self'
    const url = ('url' in link && link.url?.trim()) || ''
    const anchor = 'anchor' in link && link.anchor ? `#${link.anchor}` : ''

    // An editor can leave an empty link object behind.
    if (!url && !anchor) {
      return
    }

    // Drawer links never navigate: they only set `?drawer=<slug>` on the current
    // location. The existing query is spread so preview params (b10cks_vid,
    // b10cks_rv) survive; `drawer` is overwritten, so a drawer-to-drawer link
    // swaps instead of stacking. A drawer link may carry parameters of its own
    // for the drawer's content, `/_drawers/contact?type=b2b` or the link's
    // params.
    const linkParams = params ?? ('params' in link ? link.params : undefined)
    const drawerPattern = '_drawers/'
    if (url.includes(drawerPattern)) {
      const [drawer, drawerSearch] = (url.split(drawerPattern).pop() ?? '')
        .replace(/#.*/, '')
        .split('?')
      const drawerQuery = {
        ...Object.fromEntries(new URLSearchParams(drawerSearch)),
        ...Object.fromEntries(new URLSearchParams(linkParams)),
        drawer,
      }
      // The error page has no route of its own: a query change clears the error
      // and loads the failed page again, so its drawers open on the home page.
      if (error.value) {
        return { to: { path: localize('/'), query: drawerQuery } }
      }

      return { to: { path: route.path, query: { ...pageQuery(), ...drawerQuery } } }
    }

    const [, path = '', search = '', hash = ''] =
      localize(url).match(/^([^?#]*)(?:\?([^#]*))?(#.*)?$/) ?? []
    const fragment = anchor || hash
    const ownParams = new URLSearchParams(search)
    const searchParams = new URLSearchParams(linkParams)

    // Every link carries the preview params, so the editor keeps showing the
    // previewed revision and version instead of falling back to published. A jump
    // within the current page keeps the whole query in the browser, except
    // `drawer`: a jump from inside an open drawer closes it.
    const isSamePageJump = fragment && (!path || path === internalPath(route.path))
    const inheritedParams = isSamePageJump
      ? Object.keys(pageQuery()).filter((param) => param !== 'drawer')
      : PREVIEW_PARAMS

    for (const param of inheritedParams) {
      if (ownParams.has(param) || searchParams.has(param)) continue
      for (const value of [route.query[param]].flat()) {
        if (value) searchParams.append(param, value)
      }
    }

    const query = [search, searchParams.toString()].filter(Boolean).join('&')

    return {
      to: `${path || route.path}${query && `?${query}`}${fragment}`,
      target,
    }
  }
}
