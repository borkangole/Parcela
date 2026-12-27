// The agent's phone app: a slim header, the page, and the tabs at the bottom. "easy-ui" makes
// every agent page bigger and darker for older eyes (globals.css, "Easy to read"). Sign out is on
// the Account tab only, so nobody signs out by tapping the header and then forgets the password.
import { ParcelaLogo } from "@/components/brand/logo";
import { AgentTabs } from "./agent-tabs";

export default function AgentLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="easy-ui min-h-dvh bg-background">
      <header className="sticky top-0 z-20 flex h-14 items-center border-b border-border/70 bg-background/90 px-5 backdrop-blur">
        <ParcelaLogo className="text-[0.8125rem] text-ink" markClassName="size-7" />
      </header>
      {/* Bottom padding keeps the last card clear of the tab bar. */}
      <main className="mx-auto w-full max-w-xl px-5 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))]">{children}</main>
      <AgentTabs />
    </div>
  );
}
