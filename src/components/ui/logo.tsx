import { cn } from "@/lib/utils";

export function LifeOsLogo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="10" className="fill-indigo-600" />
      <circle cx="20" cy="20" r="10.5" stroke="white" strokeOpacity="0.35" strokeWidth="1.5" />
      <path
        d="M14 12.5V26.5H26.5"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="26.5" cy="14" r="2.75" fill="#34D399" />
    </svg>
  );
}
