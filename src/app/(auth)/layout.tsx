export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main id="main" tabIndex={-1} className="min-h-dvh bg-bg focus:outline-none">{children}</main>;
}
