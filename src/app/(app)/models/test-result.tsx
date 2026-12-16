import { cn } from "@/lib/utils";

export interface TestResult {
  ok: boolean;
  message: string;
}

/** Result of one real test request, shown under the thing that was tested. */
export function TestResultLine({ result }: { result: TestResult | null }) {
  return (
    <p role="status" className={cn("text-xs", result?.ok ? "text-primary" : "text-destructive", !result && "sr-only")}>
      {result ? (result.ok ? result.message : `Test failed: ${result.message} It is still saved.`) : ""}
    </p>
  );
}
