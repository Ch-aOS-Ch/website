/**
 * Remark plugin: rewrites MkDocs-style relative links to `.md` files into Starlight URLs.
 *
 * The docs are written for MkDocs, where `[x](../souls/roles.md#declaring-secrets)` is
 * relative to the source file. Starlight serves each page at `<base>/<slug>/` (lowercase,
 * trailing slash), so that same link would resolve against the page URL and 404. This
 * resolves the target against the source file, turns it into its slug and prefixes `base`,
 * keeping the `#anchor`. External links, absolute paths and non-`.md` links are untouched.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../content/docs',
);

const MD_LINK = /^([^#?]+\.mdx?)(#.*)?$/i;

// Same shape as the ids Starlight's docsLoader generates: each segment lowercased,
// spaces to dashes, punctuation other than `-` and `_` dropped; `index` is its folder.
function toSlug(relPath) {
  const segments = relPath
    .replace(/\.mdx?$/i, '')
    .split(/[\\/]/)
    .map((s) => s.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, ''));
  if (segments.at(-1) === 'index') segments.pop();
  return segments.filter(Boolean).join('/');
}

export function rewriteMdLink(url, sourceFile, base = '/') {
  if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('/') || url.startsWith('#')) {
    return url;
  }
  const match = url.match(MD_LINK);
  if (!match) return url;

  const target = path.resolve(path.dirname(sourceFile), decodeURI(match[1]));
  const rel = path.relative(DOCS_ROOT, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return url;

  const prefix = base === '/' ? '' : base.replace(/\/$/, '');
  const slug = toSlug(rel);
  return `${prefix}/${slug ? `${slug}/` : ''}${match[2] ?? ''}`;
}

export default function remarkMdLinks({ base = '/' } = {}) {
  return function transformer(tree, file) {
    const source = file.path ?? file.history?.[0];
    if (!source) return;

    const walk = (node) => {
      if ((node.type === 'link' || node.type === 'definition') && typeof node.url === 'string') {
        node.url = rewriteMdLink(node.url, source, base);
      }
      for (const child of node.children ?? []) walk(child);
    };
    walk(tree);
  };
}
