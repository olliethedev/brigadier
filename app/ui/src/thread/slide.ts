/**
 * What a turn adds to the thread slides into place instead of jumping there [D130]: transform and opacity only, through
 * the Web Animations API (no inline styles), each slide added onto one still under way; nothing under Reduce Motion.
 */

const SLIDE_MS = 180;
const EASE = "cubic-bezier(0.2, 0, 0, 1)";

export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * `target` drawn `by` px off where it now is, sliding into place; more than `most` (a view) just jumps. Its parent clips
 * it only while it slides, so a slide never adds to what scrolls, and a row Virtua hasn't measured yet isn't cut off.
 */
export function slide(target: Element | null | undefined, by: number, most: number) {
  if (!target || Math.abs(by) < 1 || Math.abs(by) > most || reduced()) return;
  const clip = target.parentElement;
  clip?.toggleAttribute("data-sliding", true);
  const done = () => target.getAnimations().length || clip?.removeAttribute("data-sliding");
  target.animate([{ transform: `translateY(${by}px)` }, { transform: "translateY(0)" }], { duration: SLIDE_MS, easing: EASE, composite: "add" }).finished.then(done, done);
}

/** How far a slide under way draws `scroller`'s rows (its clip's first child) off their place. */
export function slid(scroller: Element) {
  const clip = scroller.firstElementChild;
  const rows = clip?.firstElementChild;
  return clip && rows ? rows.getBoundingClientRect().top - clip.getBoundingClientRect().top : 0;
}

/** The rows of these ids in `scroller`'s view fade in. */
export function fadeIn(scroller: Element, ids: readonly string[]) {
  if (reduced()) return;
  const bottom = scroller.getBoundingClientRect().bottom;
  for (const id of ids) {
    const row = scroller.querySelector(`[data-item="${CSS.escape(id)}"]`);
    if (row && row.getBoundingClientRect().top < bottom) row.animate([{ opacity: 0 }, {}], { duration: SLIDE_MS, easing: "ease-out" });
  }
}
