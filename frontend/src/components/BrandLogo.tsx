import React from 'react';

interface BrandLogoProps {
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ className = 'w-8 h-8' }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-label="Least Count Logo"
    >
      <defs>
        <linearGradient id="lcLogoBg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#065f46" />
        </linearGradient>
        <linearGradient id="lcLogoGold" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        fill="url(#lcLogoBg)"
        stroke="#34d399"
        strokeWidth="2.5"
      />
      {/* Back Tilted Card */}
      <rect
        x="13"
        y="15"
        width="24"
        height="34"
        rx="4"
        transform="rotate(-12 25 32)"
        fill="#0f172a"
        stroke="#38bdf8"
        strokeWidth="2"
      />
      {/* Front Tilted Card */}
      <rect
        x="24"
        y="13"
        width="26"
        height="36"
        rx="4"
        transform="rotate(8 37 31)"
        fill="#ffffff"
        stroke="url(#lcLogoGold)"
        strokeWidth="2.2"
      />
      {/* Spade Pip inside Front Card */}
      <path
        d="M37 22 C33 27 29 30 29 34 C29 36.5 31 38 33.5 38 C34.8 38 35.8 37.3 36.3 36.5 L35.2 40.5 H38.8 L37.7 36.5 C38.2 37.3 39.2 38 40.5 38 C43 38 45 36.5 45 34 C45 30 41 27 37 22 Z"
        transform="rotate(8 37 31)"
        fill="#0f172a"
      />
      {/* Gold Star / Low Count Accent */}
      <circle cx="49" cy="15" r="5" fill="url(#lcLogoGold)" />
    </svg>
  );
};
