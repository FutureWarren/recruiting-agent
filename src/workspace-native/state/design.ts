/** The approved desktop design. No preview parameters or demo APIs are involved. */
export function applyOrbitDesign(root: HTMLElement = document.documentElement): void {
  root.dataset.refinement = 'on'
  root.dataset.workspace = 'on'
  root.dataset.material = 'on'
}
