/** Follows the pointer from a pointerdown until the user releases it. */
export function dragPointer(onMove: (event: PointerEvent) => void, onEnd?: (event: PointerEvent) => void): void {
  const end = (event: PointerEvent) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    // A cancelled pointer has no usable position.
    if (event.type === 'pointerup') onEnd?.(event)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}
