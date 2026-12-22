/**
 * Client module: a picture that does not load gives way to the tile after it (avatar-markup). For
 * what a client module is, see tools/shared/web/client/storage.ts.
 *
 * Declares:
 * - `initImageFallback(doc)`: from now on, an `img[data-fallback]` that fails to load is swapped for
 *   its next sibling, and so is each one that had already failed. The image gets `hidden` and the
 *   sibling loses it: an attribute, not an inline style, so a copy of the markup keeps what shows.
 *
 * Helpers carry the `imageFallback` prefix.
 */
export const IMAGE_FALLBACK_JS = `
function imageFallbackSwap(img) {
  var tile = img.nextElementSibling;
  img.hidden = true;
  if (tile) tile.hidden = false;
}

function initImageFallback(doc) {
  // error does not bubble, so one listener in the capture phase hears every image.
  doc.addEventListener('error', function (event) {
    var target = event.target;
    if (target instanceof HTMLImageElement && target.dataset.fallback !== undefined) imageFallbackSwap(target);
  }, true);
  // An image that failed before this script ran fires no more events: complete, with no width.
  var images = doc.querySelectorAll('img[data-fallback]');
  for (var i = 0; i < images.length; i++) {
    if (images[i].complete && images[i].naturalWidth === 0) imageFallbackSwap(images[i]);
  }
}
`;
