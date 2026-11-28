// The agent's phone app: a slim header, the page, and two tabs at the bottom.
import { ParcelaLogo } from "@/components/brand/logo";
import { SignOutButton } from "@/components/sign-out-button";
import { AgentTabs } from "./agent-tabs";

export default function AgentLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border/70 bg-background/90 px-5 backdrop-blur">
        <ParcelaLogo className="text-[0.75rem] text-ink" markClassName="size-7" />
        <SignOutButton />
      </header>
      {/* Bottom padding keeps the last card clear of the tab bar. */}
      <main className="mx-auto w-full max-w-xl px-5 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))]">{children}</main>
      <AgentTabs />
    </div>
  );
}
