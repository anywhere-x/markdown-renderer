/**
 * Measure the document's laid-out box and visible overflow. scrollHeight includes
 * hidden popovers and cannot account for nested clipping, so it is unsuitable for
 * sizing an iframe. This function is self-contained for serialization into the
 * opaque-origin HTML sandbox.
 */
export function measureHtmlHeight(doc: Document): number {
  const body = doc.body;
  const view = doc.defaultView;
  if (!body || !view) return 0;
  const bodyStyle = view.getComputedStyle(body);
  const bodyRect = body.getBoundingClientRect();
  const offsetY = view.scrollY;
  const paddingBottom = parseFloat(bodyStyle.paddingBottom) || 0;
  const marginBottom = parseFloat(bodyStyle.marginBottom) || 0;
  let bottom = bodyRect.bottom;
  let overflowBottom = bodyRect.top;

  function visit(element: Element, left: number, top: number, right: number, end: number): void {
    const style = view!.getComputedStyle(element);
    if (style.display === 'none') return;
    // visibility can be overridden by children. Opacity does not change layout
    // or its occupied space and is intentionally not part of height measurement.
    const rect = element.getBoundingClientRect();
    if (element !== body && style.visibility === 'visible'
      && rect.width > 0 && rect.height > 0
      && rect.right > left && rect.left < right && rect.bottom > top && rect.top < end) {
      const margin = style.position === 'absolute' || style.position === 'fixed'
        ? 0 : Math.max(0, parseFloat(style.marginBottom) || 0);
      overflowBottom = Math.max(overflowBottom, Math.min(rect.bottom + margin, end));
    }

    if (style.contentVisibility === 'hidden') return;
    // Every scroll/clip container is a boundary. Descendants outside its padding
    // box must not inflate the outer iframe, including absolutely positioned ones.
    const box = element as HTMLElement;
    if (style.overflowX !== 'visible') {
      const scale = box.offsetWidth ? rect.width / box.offsetWidth : 1;
      left = Math.max(left, rect.left + (box.clientLeft || 0) * scale);
      right = Math.min(right, rect.left + ((box.clientLeft || 0) + box.clientWidth) * scale);
    }
    if (style.overflowY !== 'visible') {
      const scale = box.offsetHeight ? rect.height / box.offsetHeight : 1;
      top = Math.max(top, rect.top + (box.clientTop || 0) * scale);
      end = Math.min(end, rect.top + ((box.clientTop || 0) + box.clientHeight) * scale);
    }
    if (left >= right || top >= end) return;
    for (const child of element.children) visit(child, left, top, right, end);
  }

  visit(body, -Infinity, -Infinity, Infinity, Infinity);
  const visibleBottom = bodyStyle.overflowY === 'visible'
    ? overflowBottom + paddingBottom : Math.min(overflowBottom, bodyRect.bottom);
  bottom = Math.max(bottom, visibleBottom);
  return Math.max(0, Math.ceil(bottom + offsetY + marginBottom));
}
