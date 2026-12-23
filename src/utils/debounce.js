/**
 * Wait until `fn` has not been called for `delay` ms, then run it once.
 * @param {(...args: unknown[]) => void} fn
 * @param {number} delay
 */
export function debounce(fn, delay) {
  let timerId = 0;

  function debounced(...args) {
    window.clearTimeout(timerId);
    timerId = window.setTimeout(() => {
      fn(...args);
    }, delay);
  }

  debounced.cancel = function cancel() {
    window.clearTimeout(timerId);
  };

  return debounced;
}
