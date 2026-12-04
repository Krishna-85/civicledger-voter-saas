import Link from "next/link";
import { WifiOff } from "lucide-react";
import { Button, Card } from "@/components/ui/primitives";

export default function OfflineFallbackPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] p-6">
      <Card className="max-w-md p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-none bg-amber-50 text-amber-600">
          <WifiOff className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">
          Offline Workspace Mode
        </h1>
        <p className="text-sm text-slate-600">
          Network connectivity is unavailable. Cached workspace pages and local
          IndexedDB voter data remain accessible offline.
        </p>
        <div className="pt-2">
          <Link href="/app">
            <Button>Open Cached Workspace</Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
