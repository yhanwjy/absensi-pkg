export function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="#0F172A" />
      <path
        d="M12 28V12h7.2c3.2 0 5.3 1.7 5.3 4.6 0 2.9-2.1 4.6-5.3 4.6H15.5V28H12Z"
        fill="#F8FAFC"
      />
      <circle cx="26.5" cy="24.5" r="3.5" fill="#3B82F6" />
    </svg>
  );
}
