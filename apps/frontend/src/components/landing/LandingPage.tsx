import Link from "next/link";
import { Scale, ShieldCheck, Wallet, Coins } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandMark";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { EscrowTicket } from "./EscrowTicket";

// Editable links: keep the routes the page points at in one place.
const LINKS = {
  browse: "/dashboard/event",
  sell: "/dashboard/listings/new",
  login: "/login",
  register: "/register",
  disputes: "/dashboard/disputes",
};

const SALE_STEPS: Array<{ title: string; body: string }> = [
  {
    title: "The seller lists the ticket",
    body: "Event, section, row, seat and an asking price. Nothing moves until someone buys.",
  },
  {
    title: "The buyer pays into escrow",
    body: "The money goes into a Stellar escrow contract, not to the seller.",
  },
  {
    title: "The seller transfers the ticket",
    body: "Through the official ticketing app or by handing it over, the way the ticket allows.",
  },
  {
    title: "The buyer confirms, the seller is paid",
    body: "Once the buyer has the ticket, the escrow releases the payment to the seller.",
  },
];

const SAFEGUARDS: Array<{ icon: typeof ShieldCheck; title: string; body: string }> = [
  {
    icon: ShieldCheck,
    title: "Money waits in a contract, not an account",
    body: "Payments are held by a Stellar escrow contract through Trustless Work. Each escrow has its own contract ID you can look up on-chain.",
  },
  {
    icon: Wallet,
    title: "You keep your own keys",
    body: "Sign in with Freighter, Albedo or LOBSTR. TrueStub never holds or sees your private keys.",
  },
  {
    icon: Scale,
    title: "Disputes go to a resolver",
    body: "If a ticket never arrives or isn't what was listed, the buyer opens a dispute and a resolver decides where the money goes.",
  },
  {
    icon: Coins,
    title: "Refunds come back in the same asset",
    body: "Pay in USDC or XLM and a refund returns in the asset you paid with.",
  },
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2"
      >
        Skip to content
      </a>

      <header className="bg-ink-950 text-ink-50">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
          <BrandLogo className="text-ink-50 [--primary:226_70%_66%] [--primary-foreground:224_44%_10%]" />
          <nav aria-label="Main" className="flex items-center gap-1 sm:gap-2">
            <Link
              href={LINKS.browse}
              className="hidden rounded-md px-3 py-2 text-sm font-medium text-ink-200 hover:text-white sm:inline-block"
            >
              Browse tickets
            </Link>
            <Link
              href="#how-it-works"
              className="hidden rounded-md px-3 py-2 text-sm font-medium text-ink-200 hover:text-white md:inline-block"
            >
              How it works
            </Link>
            <Link
              href={LINKS.login}
              className="whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-ink-200 hover:text-white"
            >
              Log in
            </Link>
            <Link
              href={LINKS.register}
              className="whitespace-nowrap rounded-md bg-ink-50 px-3 py-2 text-sm font-semibold text-ink-950 hover:bg-white"
            >
              Create account
            </Link>
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="bg-ink-950 text-ink-50">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-10 sm:px-6 md:grid-cols-[1.15fr_1fr] md:pb-28 md:pt-16">
            <div>
              <h1 className="font-display max-w-xl text-[3.25rem] text-white sm:text-[4.5rem] lg:text-[5.5rem]">
                Resale tickets, paid for only when they&rsquo;re really yours.
              </h1>
              <p className="mt-6 max-w-md text-lg leading-relaxed text-ink-200">
                When you buy on TrueStub, your money sits in escrow on Stellar. The seller is
                paid after the ticket reaches you, not before.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link
                  href={LINKS.browse}
                  className="rounded-md bg-stub-500 px-5 py-3 text-base font-semibold text-white hover:bg-stub-400"
                >
                  Browse tickets
                </Link>
                <Link
                  href={LINKS.sell}
                  className="rounded-md border border-ink-600 px-5 py-3 text-base font-semibold text-ink-50 hover:border-ink-300"
                >
                  Sell a ticket
                </Link>
              </div>
            </div>

            <div className="flex justify-center md:justify-end">
              <EscrowTicket className="md:-rotate-3" />
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-8">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-24">
            <h2 className="font-display text-5xl sm:text-6xl">How a sale works</h2>
            <p className="mt-4 max-w-lg text-lg text-muted-foreground">
              Four steps, and the money only moves at the last one.
            </p>
            <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
              {SALE_STEPS.map((step, index) => (
                <li key={step.title} className="border-t-2 border-foreground pt-5">
                  <span className="font-display block text-5xl tabular-nums text-primary">
                    {index + 1}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                  <p className="mt-2 leading-relaxed text-muted-foreground">{step.body}</p>
                </li>
              ))}
            </ol>
            <p className="mt-12 max-w-2xl border-l-4 border-disputed pl-5 text-base leading-relaxed">
              Ticket never showed up? Open a dispute before you confirm and the payment stays
              locked until a resolver looks at it.{" "}
              <Link href={LINKS.disputes} className="font-semibold text-primary underline underline-offset-4">
                Read about disputes
              </Link>
            </p>
          </div>
        </section>

        <section className="border-y border-border bg-card">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 md:grid-cols-[1fr_1.6fr] md:py-24">
            <div>
              <h2 className="font-display text-5xl sm:text-6xl">What keeps the money safe</h2>
              <p className="mt-4 text-lg text-muted-foreground">
                Plain facts about where your payment is while you wait.
              </p>
            </div>
            <dl className="divide-y divide-border">
              {SAFEGUARDS.map(({ icon: Icon, title, body }) => (
                <div key={title} className="flex gap-5 py-6 first:pt-0 last:pb-0">
                  <Icon className="mt-1 h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <dt className="text-lg font-semibold">{title}</dt>
                    <dd className="mt-1.5 leading-relaxed text-muted-foreground">{body}</dd>
                  </div>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section>
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-4 py-20 sm:px-6 md:flex-row md:items-end">
            <h2 className="font-display max-w-2xl text-5xl sm:text-6xl">
              Got a spare ticket? List it in a couple of minutes.
            </h2>
            <div className="flex flex-wrap gap-3">
              <Link
                href={LINKS.sell}
                className="rounded-md bg-primary px-5 py-3 text-base font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Sell a ticket
              </Link>
              <Link
                href={LINKS.browse}
                className="rounded-md border border-border px-5 py-3 text-base font-semibold hover:border-foreground"
              >
                Browse tickets
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <BrandLogo className="[&_span]:text-xl" />
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href={LINKS.browse} className="hover:text-foreground">Browse tickets</Link>
            <Link href={LINKS.sell} className="hover:text-foreground">Sell a ticket</Link>
            <Link href={LINKS.login} className="hover:text-foreground">Log in</Link>
            <Link href={LINKS.register} className="hover:text-foreground">Create account</Link>
          </nav>
          <div className="flex items-center gap-4">
            <p>Escrow on the Stellar network.</p>
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  );
}
