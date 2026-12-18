export default function NeoLogo({ className = 'w-8 h-8', animated = false }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${animated ? 'animate-logo-fly ' : ''}${className}`}
      aria-label="Neo Files Logo"
    >
      {/* Outer Kinetic File Wing — adapts via currentColor (foreground) */}
      <path
        d="M8 28L56 10L42 54L30 38L8 28Z"
        className="text-foreground"
        fill="currentColor"
      />
      {/* Inner Folded Accent Wing — adapts via theme primary */}
      <path
        d="M56 10L30 38L24 50L22 33L56 10Z"
        className="text-indigo-600 dark:text-indigo-400"
        fill="currentColor"
      />
      {/* Precision Cut Highlight */}
      <path
        d="M30 38L42 54L24 50L30 38Z"
        className="text-sky-600 dark:text-sky-400"
        fill="currentColor"
      />
    </svg>
  )
}
