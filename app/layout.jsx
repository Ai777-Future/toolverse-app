import "./globals.css";
import Link from "next/link";
import { Bricolage_Grotesque } from "next/font/google";
import SearchBar from "@/components/SearchBar";
import ThemeToggle from "@/components/ThemeToggle";
import { tools, categories } from "@/lib/tools";

const font = Bricolage_Grotesque({ subsets: ["latin"], display: "swap" });

export const metadata = {
  title: { default: "PageKit - Free online PDF tools", template: "%s | PageKit" },
  description: "Merge, split, rotate and edit PDF files online. Free, fast and private.",
};

const themeScript = `try{var t=localStorage.getItem("theme");if(!t)t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

const groups = categories
  .map((c) => ({ c, list: tools.filter((t) => t.cat === c && t.ready) }))
  .filter((g) => g.list.length);

const Logo = () => (
  <Link href="/" className="logo" aria-label="PageKit home">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/pagekit-logo.png" alt="" width={36} height={36} className="mark-img" />
    <span className="wordmark">Page<b>Kit</b></span>
  </Link>
);

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={font.className} suppressHydrationWarning>
        <header className="bar">
          <div className="bar-in">
            <Logo />
            <SearchBar />
            <nav>
              <Link href="/merge-pdf">Merge PDF</Link>
              <Link href="/split-pdf">Split PDF</Link>
              <div className="has-mega">
                <button>All PDF tools</button>
                <div className="mega">
                  {groups.map((g) => (
                    <div key={g.c}>
                      <h4>{g.c}</h4>
                      {g.list.map((t) => <Link key={t.slug} href={`/${t.slug}`}>{t.name}</Link>)}
                    </div>
                  ))}
                </div>
              </div>
            </nav>
            <ThemeToggle />
          </div>
        </header>
        <main>{children}</main>
        <footer>
          <div className="foot-in">
            <div className="brand">
              <Logo />
              <p>Free online PDF tools that run in your browser. No sign-up, no uploads.</p>
            </div>
            {categories.map((c) => (
              <div key={c}>
                <h4>{c}</h4>
                {tools.filter((t) => t.cat === c).map((t) =>
                  t.ready ? <Link key={t.slug} href={`/${t.slug}`}>{t.name}</Link>
                          : <span key={t.slug} className="dim">{t.name}</span>
                )}
              </div>
            ))}
          </div>
          <div className="copy">
            <span>&copy; {new Date().getFullYear()} PageKit. All rights reserved. All files stay on your device.</span>
            <span className="dev">Designed &amp; Developed by <strong>Sandeep Singh</strong></span>
            <span className="part">PageKit is a part of <strong>ToolVerse</strong></span>
          </div>
        </footer>
      </body>
    </html>
  );
}
