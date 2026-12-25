// Paths in a rendered timeline are resolved by the local project adapter.
// Never fall back to Electron paths or to remote / cloud asset references.
export function resolveMediaSrc(src?: string | null) {
  if (!src || typeof window === 'undefined') return undefined;
  try {
    const root = new URL('./media/', window.location.href);
    const media = new URL(src, window.location.href);
    return media.origin === root.origin && (media.pathname.startsWith(root.pathname) ||
      (media.pathname.startsWith(new URL('./assets/',window.location.href).pathname) &&
       /^[a-f0-9]{64}$/.test(media.pathname.slice(new URL('./assets/',window.location.href).pathname.length)))) ? src : undefined;
  } catch {
    return undefined;
  }
}
