/**
 * Safe DOM element creation utilities.
 * Never assigns `innerHTML` or `insertAdjacentHTML`; all text uses `textContent`.
 */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: {
    className?: string;
    text?: string;
    attrs?: Record<string, string>;
    children?: Array<HTMLElement | Text>;
  }
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options?.className) {
    node.className = options.className;
  }
  if (options?.text !== undefined) {
    node.textContent = options.text;
  }
  if (options?.attrs) {
    for (const [k, v] of Object.entries(options.attrs)) {
      if (k.toLowerCase().startsWith('on')) {
        continue;
      }
      node.setAttribute(k, v);
    }
  }
  if (options?.children) {
    for (const child of options.children) {
      node.appendChild(child);
    }
  }
  return node;
}

export function clearChildren(parent: HTMLElement): void {
  while (parent.firstChild) {
    parent.removeChild(parent.firstChild);
  }
}
