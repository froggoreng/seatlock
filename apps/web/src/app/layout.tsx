import type { Metadata } from "next";
import Link from "next/link";
import { AuthProvider } from "@/components/AuthProvider";
import { Navbar } from "@/components/Navbar";
import { API_URL } from "@/lib/api";
import "./globals.css";

export const metadata: Metadata = {
  title: "SeatLock — Live Event Tickets & Guaranteed Seat Holds",
  description:
    "Discover concerts, conferences, and live shows with real-time seat selection, exclusive 5-minute checkout holds, and zero double-booking guarantees.",
};

const FOUC_SCRIPT = `try{var s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){document.querySelector('meta[name="color-scheme"]').content=s;}}catch(e){}`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: FOUC_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="flex min-h-screen flex-col antialiased">
        <AuthProvider>
          <Navbar />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
            {children}
          </main>
          <footer
            className="mt-12 py-6"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <div
              className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 text-xs sm:px-6 lg:px-8"
              style={{ color: "var(--text-muted)" }}
            >
              <span>
                © {new Date().getFullYear()} SeatLock • Guaranteed zero
                double-booking ticketing platform
              </span>
              <div className="flex items-center gap-5">
                <Link href="/lab" className="hover:underline">
                  Stress Test Lab
                </Link>
                <Link href="/admin" className="hover:underline">
                  Organizer Console
                </Link>
                <a
                  href={`${API_URL}/docs`}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                >
                  API Reference
                </a>
              </div>
            </div>
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
