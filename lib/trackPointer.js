// Follow one pointer from a pointerdown until it's released, wherever it goes.
// Listens on the window, so it doesn't matter what's under the pointer or how the
// pressed element moves.
//
// `onEnd(event)` gets the pointerup, or null if the drag was cancelled. Returns a
// function that cancels it.
export default function trackPointer(pointerId, { onMove, onEnd }) {
  const only = (fn) => (e) => {
    if (e.pointerId === pointerId) fn(e)
  }
  const finish = (e) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    onEnd(e)
  }
  const move = only(onMove)
  const up = only(finish)
  const cancel = only(() => finish(null))
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  return () => finish(null)
}
