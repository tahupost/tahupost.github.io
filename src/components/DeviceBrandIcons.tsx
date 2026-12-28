import React from 'react';
import { Globe, Monitor, Smartphone, Tablet } from 'lucide-react';
import { BrowserBrand, DeviceCategory, OsBrand } from '../utils/deviceInfo';

interface OsIconProps {
  brand: OsBrand;
  deviceCategory?: DeviceCategory;
  className?: string;
}

export const OsBrandIcon: React.FC<OsIconProps> = ({
  brand,
  deviceCategory = 'desktop',
  className = 'w-4 h-4',
}) => {
  switch (brand) {
    case 'android':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${className} text-emerald-500 dark:text-emerald-400`}
        >
          <path
            d="M17.53 11.2c-.23-.01-.45.08-.61.24-.16.16-.25.38-.24.61a.84.84 0 0 0 .85.84.84.84 0 0 0 .84-.84.85.85 0 0 0-.84-.85Z"
            fill="currentColor"
          />
          <path
            d="M6.47 11.2a.85.85 0 0 0-.84.85c0 .46.38.84.84.84a.84.84 0 0 0 .85-.84.85.85 0 0 0-.85-.85Z"
            fill="currentColor"
          />
          <path
            d="M16.75 7.45 18.4 4.6a.45.45 0 0 0-.16-.61.45.45 0 0 0-.62.16l-1.69 2.93A10.6 10.6 0 0 0 12 6.32c-1.41 0-2.75.27-3.93.76L6.38 4.15a.45.45 0 0 0-.62-.16.45.45 0 0 0-.16.61l1.65 2.85C4.27 9.05 2.26 12.02 2 15.5h20c-.26-3.48-2.27-6.45-5.25-8.05ZM8.5 13a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm7 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"
            fill="currentColor"
          />
          <rect x="3" y="16.7" width="18" height="2.3" rx="1.15" fill="currentColor" opacity="0.85" />
        </svg>
      );

    case 'ios':
    case 'ipados':
    case 'macos':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={`${className} text-slate-800 dark:text-slate-100`}
        >
          <path d="M16.365 12.65c-.02-2.08 1.7-3.09 1.78-3.14-.97-1.42-2.48-1.61-3.01-1.63-1.27-.13-2.5.75-3.15.75-.66 0-1.66-.73-2.73-.71-1.4.02-2.7.82-3.42 2.08-1.47 2.55-.38 6.32 1.05 8.38.7 1.01 1.53 2.14 2.62 2.1 1.06-.04 1.46-.68 2.74-.68 1.28 0 1.64.68 2.75.66 1.14-.02 1.86-1.03 2.55-2.05.81-1.18 1.14-2.32 1.16-2.38-.03-.01-2.22-.85-2.24-3.38ZM14.31 6.53c.58-.71.97-1.69.86-2.67-.84.03-1.86.56-2.46 1.26-.53.62-1 1.62-.88 2.58.94.07 1.9-.47 2.48-1.17Z" />
        </svg>
      );

    case 'windows':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={`${className} text-sky-500 dark:text-sky-400`}
        >
          <path d="M3 5.55 10.75 4.5v7.05H3V5.55Zm8.75-1.18L21 3v8.55h-9.25V4.37ZM3 12.45h7.75v7.05L3 18.45v-6Zm8.75 0H21V21l-9.25-1.37v-7.18Z" />
        </svg>
      );

    case 'chromeos':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M12 2.5a9.5 9.5 0 0 1 8.33 4.92H12a4.58 4.58 0 0 0-3.98 2.3L5.16 4.78A9.47 9.47 0 0 1 12 2.5Z"
            fill="#EA4335"
          />
          <path
            d="M5.16 4.78 8.02 9.72a4.58 4.58 0 0 0 3.98 6.86l-2.85 4.92A9.5 9.5 0 0 1 5.16 4.78Z"
            fill="#34A853"
          />
          <path
            d="M20.33 7.42A9.5 9.5 0 0 1 9.15 21.5L12 16.58a4.58 4.58 0 0 0 3.97-6.86L14.62 7.42h5.71Z"
            fill="#FBBC05"
          />
          <circle cx="12" cy="12" r="4.3" fill="#FFFFFF" />
          <circle cx="12" cy="12" r="3.2" fill="#4285F4" />
        </svg>
      );

    case 'linux':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${className} text-amber-600 dark:text-amber-400`}
        >
          <rect x="3" y="4" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="2" />
          <path d="M7.5 9.5 10.5 12l-3 2.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M12.5 14.5h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    default:
      if (deviceCategory === 'mobile') {
        return <Smartphone className={`${className} text-slate-500 dark:text-slate-400`} />;
      }
      if (deviceCategory === 'tablet') {
        return <Tablet className={`${className} text-slate-500 dark:text-slate-400`} />;
      }
      return <Monitor className={`${className} text-slate-500 dark:text-slate-400`} />;
  }
};

interface BrowserIconProps {
  brand: BrowserBrand;
  className?: string;
}

export const BrowserBrandIcon: React.FC<BrowserIconProps> = ({
  brand,
  className = 'w-4 h-4',
}) => {
  switch (brand) {
    case 'chrome':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M12 2.5a9.5 9.5 0 0 1 8.33 4.92H12a4.58 4.58 0 0 0-3.98 2.3L5.16 4.78A9.47 9.47 0 0 1 12 2.5Z"
            fill="#EA4335"
          />
          <path
            d="M5.16 4.78 8.02 9.72a4.58 4.58 0 0 0 3.98 6.86l-2.85 4.92A9.5 9.5 0 0 1 5.16 4.78Z"
            fill="#34A853"
          />
          <path
            d="M20.33 7.42A9.5 9.5 0 0 1 9.15 21.5L12 16.58a4.58 4.58 0 0 0 3.97-6.86L14.62 7.42h5.71Z"
            fill="#FBBC05"
          />
          <circle cx="12" cy="12" r="4.3" fill="#FFFFFF" />
          <circle cx="12" cy="12" r="3.2" fill="#4285F4" />
        </svg>
      );

    case 'edge':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M20.4 13.5c.07-.49.1-.99.1-1.5a8.5 8.5 0 0 0-15.4-5c1.5-1.1 3.7-1.6 5.9-1.1 2.7.6 4.4 2.7 4.4 4.9 0 1.3-.7 2.3-1.8 2.7-.4.15-.45.65-.08.88 1.9 1.15 4.8.67 6.88-.88Z"
            fill="#0EA5E9"
          />
          <path
            d="M3.5 12a8.5 8.5 0 0 0 13.7 6.7c-2.8.8-5.9.1-7.6-2-1.5-1.9-1.5-4.7.2-6.5.9-1 2.2-1.5 3.6-1.4-2.8-2.2-7.1-1.6-9.1 1.2-.5.6-.8 1.3-.8 2Z"
            fill="#14B8A6"
          />
          <path
            d="M8.8 14.9c.7 2.4 3.4 4 6.5 3.7 1.7-.15 3.2-.85 4.2-1.95a8.5 8.5 0 0 1-14.1-1.4c.75.45 2.2.65 3.4-.35Z"
            fill="#0284C7"
          />
        </svg>
      );

    case 'safari':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="9.5" fill="#0EA5E9" />
          <circle cx="12" cy="12" r="8" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1" />
          <path d="M16.8 7.2 13.6 13.6 7.2 16.8 10.4 10.4 16.8 7.2Z" fill="#FFFFFF" />
          <path d="M16.8 7.2 13.6 13.6 10.4 10.4 16.8 7.2Z" fill="#EF4444" />
          <circle cx="12" cy="12" r="1.1" fill="#0F172A" />
        </svg>
      );

    case 'firefox':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="12.2" cy="12.6" r="6.8" fill="#6366F1" />
          <path
            d="M19.8 8.3c-.6-1.5-1.8-2.9-3.4-3.7.7 1.1.9 2.3.5 3.4-.9-1.2-2.2-2-3.9-2.2 1.2.9 1.8 2.1 1.6 3.5-.3 1.7-1.6 3-3.2 3.1-1.7.1-3.1-1-3.3-2.6-.1-.9.2-1.8.8-2.5-.8.2-1.6.7-2.2 1.3.1-1.4.7-2.8 1.8-3.8C5.4 6 3.2 9 3.2 12.6c0 4.8 3.9 8.7 8.8 8.7 4.9 0 8.8-3.9 8.8-8.8 0-1.5-.4-2.9-1-4.2Z"
            fill="#F97316"
          />
          <path
            d="M17.5 16.8c-1.4 1.6-3.4 2.5-5.6 2.5-3.9 0-7.1-3-7.4-6.9.7 2.5 3 4.3 5.8 4.3 2.5 0 4.6-1.4 5.6-3.5.7 1.1 1.3 2.3 1.6 3.6Z"
            fill="#FACC15"
          />
        </svg>
      );

    case 'opera':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.5c5.25 0 9.5 4.25 9.5 9.5s-4.25 9.5-9.5 9.5S2.5 17.25 2.5 12 6.75 2.5 12 2.5Zm0 3.3c-2.2 0-3.7 2.65-3.7 6.2s1.5 6.2 3.7 6.2 3.7-2.65 3.7-6.2-1.5-6.2-3.7-6.2Z"
            fill="#FF1B2D"
          />
        </svg>
      );

    case 'samsung':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="7.5" fill="#6366F1" />
          <ellipse
            cx="12"
            cy="12"
            rx="10.2"
            ry="3.6"
            transform="rotate(-24 12 12)"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
        </svg>
      );

    case 'brave':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M12 2.5 5 5.3l-1.2 4.6L5.5 16l6.5 5.5 6.5-5.5 1.7-6.1L19 5.3 12 2.5Z"
            fill="#FB542B"
          />
          <path
            d="M12 6.2 8.2 8.1l.9 3.6 2.9 1.9 2.9-1.9.9-3.6L12 6.2Zm0 8.5-2.6-1.4 2.6 4.1 2.6-4.1-2.6 1.4Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'vivaldi':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="#EF3939" />
          <path
            d="M7.5 8.2 12 16.5l4.5-8.3"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'uc':
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="9.5" fill="#F97316" />
          <path
            d="M7.8 9.2v3.6a4.2 4.2 0 0 0 8.4 0V9.2"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      );

    default:
      return <Globe className={`${className} text-slate-500 dark:text-slate-400`} />;
  }
};

export const DeviceCategoryIcon: React.FC<{
  category: DeviceCategory;
  className?: string;
}> = ({ category, className = 'w-3 h-3' }) => {
  if (category === 'mobile') return <Smartphone className={className} />;
  if (category === 'tablet') return <Tablet className={className} />;
  return <Monitor className={className} />;
};
