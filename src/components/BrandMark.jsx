import { useId } from 'react';

// VScript Brand Mark: Matte Obsidian rounded tile (#09090B) with a smooth bold ribbon V
// (#FAFAFA left stem flowing smoothly at the bottom curve into #F0789E right stem) + 4-point Refined Rose sparkle.

export default function BrandMark({ size = 26, className = '' }) {
  const gradId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="10.5" y1="16" x2="18.5" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FAFAFA" />
          <stop offset="0.46" stopColor="#FAFAFA" />
          <stop offset="0.72" stopColor="#F0789E" />
          <stop offset="1" stopColor="#F0789E" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="#09090B" />
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="7.25" stroke="#FAFAFA" strokeOpacity="0.12" strokeWidth="1.5" />
      <path
        fill={`url(#${gradId})`}
        d="M6.3 7.5h3.5c.68 0 1.29.41 1.55 1.04l3.15 8.16 2.52-5.16c.28-.58.87-.94 1.51-.94h3.28c1.18 0 1.95 1.24 1.43 2.3l-5.86 11.82c-.61 1.23-1.84 1.98-3.22 1.98-1.42 0-2.69-.82-3.26-2.12L4.84 9.75C4.37 8.68 5.15 7.5 6.3 7.5Z"
      />
      <path
        fill="#F0789E"
        d="M25.2 3.2c0 2.35 1.25 3.6 3.6 3.6-2.35 0-3.6 1.25-3.6 3.6 0-2.35-1.25-3.6-3.6-3.6 2.35 0 3.6-1.25 3.6-3.6Z"
      />
    </svg>
  );
}
