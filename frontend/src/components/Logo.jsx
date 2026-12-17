function Logo({ size = 32, className }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={className}
    >
      <rect width="64" height="64" rx="14" fill="#2563eb" />
      <g fill="#fff">
        <circle cx="23" cy="29" r="9" />
        <circle cx="33" cy="24" r="11" />
        <circle cx="43" cy="30" r="8" />
        <rect x="15" y="28" width="34" height="13" rx="6" />
      </g>
      <path
        d="M32 46V25m-8 8 8-8 8 8"
        fill="none"
        stroke="#2563eb"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default Logo
