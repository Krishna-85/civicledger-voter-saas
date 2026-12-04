import { Suspense } from "react";
import VoterDatabase from "@/features/voters/VoterDatabase";
import { Skeleton } from "@/components/ui/primitives";

export default function VotersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-none" />}>
      <VoterDatabase />
    </Suspense>
  );
}
