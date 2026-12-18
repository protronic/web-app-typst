// `marked` deliberately permits raw HTML. Tinymist is local, but its Markdown
// must still not become a way to inject active content or remote resources into
// OpenCloud. Keep the small formatting vocabulary emitted for Typst docs and
// drop everything else. In particular, no image, iframe, script or style element
// survives, and links are limited to navigable web/mail addresses.
const ALLOWED_ELEMENTS = new Set([
  'A',
  'BLOCKQUOTE',
  'BR',
  'CODE',
  'DEL',
  'EM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HR',
  'LI',
  'OL',
  'P',
  'PRE',
  'STRONG',
  'TABLE',
  'TBODY',
  'TD',
  'TH',
  'THEAD',
  'TR',
  'UL',
]);

const DROP_WITH_CONTENTS = new Set([
  'AUDIO',
  'CANVAS',
  'EMBED',
  'IFRAME',
  'IMG',
  'INPUT',
  'LINK',
  'MATH',
  'META',
  'OBJECT',
  'SCRIPT',
  'SOURCE',
  'STYLE',
  'SVG',
  'VIDEO',
]);

function safeLink(value: string): string | undefined {
  try {
    const url = new URL(value, location.href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:' && url.protocol !== 'mailto:') return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

export function sanitizeDocumentationHTML(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  // Static list: unwrapping an element must not make the walker skip its children.
  const elements = [...template.content.querySelectorAll('*')];
  for (const element of elements) {
    if (!element.parentNode) continue;
    if (DROP_WITH_CONTENTS.has(element.tagName)) {
      element.remove();
      continue;
    }
    if (!ALLOWED_ELEMENTS.has(element.tagName) && element.tagName !== 'SPAN') {
      element.replaceWith(...element.childNodes);
      continue;
    }
    for (const attribute of [...element.attributes]) {
      if (element.tagName === 'A' && attribute.name === 'href') continue;
      if ((element.tagName === 'TD' || element.tagName === 'TH') && /^(?:colspan|rowspan)$/.test(attribute.name)) {
        if (/^\d+$/.test(attribute.value)) continue;
      }
      element.removeAttribute(attribute.name);
    }
    if (element.tagName === 'A') {
      const href = safeLink(element.getAttribute('href') ?? '');
      if (href) {
        element.setAttribute('href', href);
        element.setAttribute('target', '_blank');
        element.setAttribute('rel', 'noopener noreferrer nofollow');
      } else {
        element.replaceWith(...element.childNodes);
      }
    }
  }
  return template.innerHTML;
}
