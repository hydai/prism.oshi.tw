/**
 * The focus ring of a control that spans a clipping card edge to edge: inside it, since the card
 * clips what falls outside (the global `--focus-ring` is an outer shadow). A group header of Nova
 * VODs, a row of the review queue or of the ready list, and the Findings panel's rows wear it.
 *
 * In forced-colors mode (Windows High Contrast) a box-shadow is dropped and only an outline is
 * painted. In that mode `outline-hidden` supplies a 2px transparent outline that the browser
 * draws in a system colour. `-outline-offset-2` must come after its default offset to pull
 * the outline inside the control (pinned in the kit suite). Keeping the constant in a `.ts`
 * module lets components share it without violating React Doctor's `only-export-components` rule.
 */
export const INSET_FOCUS =
  'focus-visible:shadow-[inset_0_0_0_2px_var(--accent-fg)] focus-visible:outline-hidden focus-visible:-outline-offset-2';
