import Link from "next/link";
import Image from "next/image";
import {
  AiChatDrawer,
  AiChatProvider,
} from "@/components/aiChatDrawer/ai-chat-drawer";
import { ThemeToggle } from "@/components/theme-toggle";
import { StockSearch } from "@/components/stock-search";

function BrandIcon({ className }: { className: string }) {
  return (
    <Image
      src="/favicon.ico"
      alt=""
      aria-hidden="true"
      width={20}
      height={20}
      unoptimized
      className={className}
    />
  );
}

// const footerLinks = {
//   product: {
//     title: "产品",
//     links: [
//       { label: "股票行情", href: "/market" },
//       { label: "财报分析", href: "/analysis" },
//       { label: "自选股", href: "/watchlist" },
//       { label: "行业资讯", href: "/news" },
//     ],
//   },
//   support: {
//     title: "支持",
//     links: [
//       { label: "使用帮助", href: "/help" },
//       { label: "常见问题", href: "/faq" },
//       { label: "联系我们", href: "/contact" },
//       { label: "意见反馈", href: "/feedback" },
//     ],
//   },
//   company: {
//     title: "关于",
//     links: [
//       { label: "关于我们", href: "/about" },
//       { label: "服务条款", href: "/terms" },
//       { label: "隐私政策", href: "/privacy" },
//       { label: "免责声明", href: "/disclaimer" },
//     ],
//   },
// };

function Navbar() {
  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur-xl supports-[backdrop-filter]:bg-background/75">
      <div className="container mx-auto px-3 sm:px-4 md:px-6">
        <div className="flex min-h-16 flex-col justify-center gap-3 py-3 md:grid md:grid-cols-[minmax(max-content,1fr)_minmax(18rem,32rem)_minmax(max-content,1fr)] md:items-center md:gap-6 md:py-0">
          <div className="flex min-w-0 items-center justify-between gap-3 md:justify-start">
            <div className="flex min-w-0 items-center gap-3">
              <Link href="/" className="flex shrink-0 items-center gap-2.5">
                <BrandIcon className="h-8 w-8 " />
                <span className="truncate text-lg font-semibold">厚雪</span>
              </Link>

              <nav className="flex shrink-0 items-center gap-1">
                <Link
                  href="/"
                  className="rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  首页
                </Link>
                <AiChatDrawer />
              </nav>
            </div>

            <div className="flex min-w-[4.75rem] shrink-0 items-center justify-end md:hidden">
              <ThemeToggle />
            </div>
          </div>

          <div className="w-full min-w-0 md:mx-auto md:max-w-lg">
            <StockSearch
              inputGroupClassName="h-10 rounded-lg bg-background/80 [&_[data-slot=input-group-control]]:text-base md:h-9 md:[&_[data-slot=input-group-control]]:text-sm"
              showFeedback={false}
            />
          </div>

          <div className="hidden min-w-[4.75rem] items-center justify-end md:flex">
            <ThemeToggle />
          </div>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t bg-background">
      <div className="container mx-auto px-4 py-12 md:px-6">
        <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <Link href="/" className="flex items-center gap-2">
              <BrandIcon className="h-8 w-8 " />
              <span className="text-lg font-semibold">厚雪</span>
            </Link>
            <p className="mt-4 max-w-xs text-sm text-muted-foreground">
              专业的股票财报分析工具，帮助投资者做出更明智的决策
            </p>
          </div>

          {/* <div>
            <h3 className="font-semibold">{footerLinks.product.title}</h3>
            <ul className="mt-4 space-y-3">
              {footerLinks.product.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-semibold">{footerLinks.support.title}</h3>
            <ul className="mt-4 space-y-3">
              {footerLinks.support.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-semibold">{footerLinks.company.title}</h3>
            <ul className="mt-4 space-y-3">
              {footerLinks.company.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div> */}
        </div>

        <div className="mt-12 border-t pt-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <p className="text-sm text-muted-foreground">
              © {new Date().getFullYear()} 厚雪. 保留所有权利.
            </p>
            <p className="max-w-2xl text-xs text-muted-foreground">
              免责声明：本网站提供的信息仅供参考，不构成投资建议。投资有风险，入市需谨慎。
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <AiChatProvider>
      <div className="flex min-h-screen flex-col">
        <Navbar />
        <main className="flex-1">{children}</main>
        <Footer />
      </div>
    </AiChatProvider>
  );
}
