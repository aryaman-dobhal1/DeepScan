import { forwardRef } from 'react'

/** A rubber stamp pressed onto the print. Uneven ink comes from an SVG noise mask in CSS. */
const Stamp = forwardRef(function Stamp({ color, children }, ref) {
  return (
    <span ref={ref} className="stamp" style={{ '--ink': color }} role="img" aria-label={`Stamped: ${children}`}>
      <span>{children}</span>
    </span>
  )
})
export default Stamp
