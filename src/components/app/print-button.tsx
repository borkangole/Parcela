"use client";

// Opens the browser's print dialog, where "Save as PDF" makes a file to send.
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintButton({ children = "Print or save as PDF" }: { children?: React.ReactNode }) {
  return (
    <Button className="h-9" onClick={() => window.print()}>
      <Printer />
      {children}
    </Button>
  );
}
